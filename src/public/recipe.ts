import { requestCompletion } from '@/api/client';
import { readBookMemory } from '@/autoTag/bookMemory';
import { applyPositionedCharRefs, planChangeOps, resolveCharAnchors } from '@/autoTag/charAnchors';
import { prepareTargetText, type PreparedTargetText, type TargetSegment } from '@/autoTag/clean';
import { parseComicPlan } from '@/autoTag/comicProtocol';
import { autoTagProfile, buildAutoTagMessages } from '@/autoTag/prompt';
import { parseImagePlan, type ImageInsertion, type ImagePlan } from '@/autoTag/protocol';
import { BUILTIN_NAI_ARTISTS } from '@/backends/nai';
import { naiKeyPoolSize } from '@/backends/naiKeyPool';
import { normalizeOrientation, type Orientation } from '@/backends/size';
import { deleteImageFileOnly, saveExternalImage } from '@/floor/storage';
import { backendStatus, decideSeed, generateImage } from '@/generate';
import type { GenerationMeta } from '@/generationMeta';
import { mapLimit } from '@/pool';
import { getContext, isAiStoryMessage } from '@/st/context';
import { serializeImageTag, stripImageTags } from '@/st/imageTagRegex';
import {
  BBI_CHAR_EXTRA_KEY,
  applyCharTagOps,
  charTagLib,
  charTagsBeforeFloor,
  lockedCharTagNames,
  makeCharTagFloorDelta,
  readCharTagFloorDelta,
  recomputeCharTags,
  upsertCharTag,
  type CharTagAutoOp,
} from '@/state/charTags';
import { getTagGenChannel, newChannel, settings, type ApiChannel } from '@/state/settings';
import { BUILTIN_PROMPT_PRESETS } from '@/autoTag/promptPresets';
import { PLUGIN_VERSION } from '@/version';
import { toPublicError, publicError } from './api';
import {
  PUBLIC_API_VERSION,
  type GenerateOptions,
  type PublicArtistPreset,
  type PublicCustomChannel,
  type PublicPromptPreset,
  type PublicPromptPresetImport,
  type PublicRecipePage,
  type PublicRecipePlan,
  type PublicRecipeRequest,
  type PublicRecipeResult,
} from './types';
import type { PromptPreset } from '@/autoTag/promptPresets';

/**
 * 画卷：把「预设写 tag」与「画师串出图」串成一次按需调用。
 *
 * 与 runner 的分工：
 * - runner 是「跟楼出图」，要把 tag 写回正文、写 extra、维护角色库与去重状态；
 * - 这里是「独立创作」，只读正文与角色库，产出图与 tag 原文，**不碰聊天记录**。
 *
 * 因此本模块刻意不调用 runForFloor / applyMessageText / mutateStore。所有提示词
 * 组装、解析、出图、落盘仍然复用既有实现，避免出现第二套会漂的逻辑。
 */

const MAX_FLOORS = 8;
// 不再把单次页数卡在 8/12；只保留防手滑的上限。
const MAX_PAGES = 200;
const MAX_NOTE = 4000;

function safeProgress(
  onProgress: GenerateOptions['onProgress'],
): (progress: Parameters<NonNullable<GenerateOptions['onProgress']>>[0]) => void {
  if (typeof onProgress !== 'function') return () => {};
  return progress => {
    try {
      onProgress(progress);
    } catch (error) {
      console.warn('[柏宝绘] 画卷 onProgress 回调异常', error);
    }
  };
}

function abortError(): Error {
  const error = new Error('已取消');
  error.name = 'AbortError';
  return error;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

export function listPromptPresets(): PublicPromptPreset[] {
  const seen = new Set<string>();
  const list: PromptPreset[] = [];
  for (const preset of [...(settings.autoTag.presets ?? []), ...BUILTIN_PROMPT_PRESETS]) {
    if (!preset || seen.has(preset.id)) continue;
    seen.add(preset.id);
    list.push(preset);
  }
  return list.map(preset => ({
    id: preset.id,
    name: preset.name,
    backend: preset.backend,
    mode: preset.mode,
  }));
}

export function createPromptPreset(input: PublicPromptPresetImport): PublicPromptPreset {
  if (!input || typeof input !== 'object' || !Array.isArray(input.entries)) {
    throw publicError('invalid_args', 'createPromptPreset 需要带 entries 的预设对象');
  }
  const id = String(input.id || '').trim();
  const name = String(input.name || '').trim();
  if (!id || !name) {
    throw publicError('invalid_args', '预设 id 与 name 不能为空');
  }
  const backend = input.backend === 'comfyui' ? 'comfyui' : 'nai';
  const mode = input.mode === 'comic' ? 'comic' : 'single';
  const entries: PromptPreset['entries'] = input.entries
    .filter((e) => e && typeof e === 'object' && e.name)
    .map((e, idx) => ({
      id: String(e.id || `entry_${idx + 1}`).trim(),
      name: String(e.name).trim(),
      enabled: e.enabled !== false,
      role: e.role === 'user' || e.role === 'assistant' ? e.role : 'system',
      kind: e.kind === 'marker' ? 'marker' : 'text',
      builtin: false,
      ...(e.kind === 'marker'
        ? { markerKey: e.markerKey || 'target' }
        : { content: String(e.content || '') }),
    }));
  if (!entries.length) {
    throw publicError('invalid_args', '预设至少需要一条有效条目');
  }
  const next: PromptPreset = { id, name, backend, mode, builtin: false, entries };
  if (!Array.isArray(settings.autoTag.presets)) settings.autoTag.presets = [];
  const existingIdx = settings.autoTag.presets.findIndex((p) => p.id === id);
  if (existingIdx >= 0) settings.autoTag.presets[existingIdx] = next;
  else settings.autoTag.presets.push(next);
  return { id: next.id, name: next.name, backend: next.backend, mode: next.mode };
}

export function listArtists(): PublicArtistPreset[] {
  const seen = new Set<string>();
  const out: PublicArtistPreset[] = [];
  for (const artist of [...settings.nai.artistPresets, ...BUILTIN_NAI_ARTISTS]) {
    if (!artist || seen.has(artist.id)) continue;
    seen.add(artist.id);
    out.push({
      id: artist.id,
      name: artist.name,
      prompt: artist.prompt,
      ...(artist.previewPath ? { previewPath: artist.previewPath } : {}),
    });
  }
  return out;
}

function findPreset(id: string): PromptPreset | null {
  return (
    [...(settings.autoTag.presets ?? []), ...BUILTIN_PROMPT_PRESETS].find(
      preset => preset.id === id,
    ) ?? null
  );
}

function sanitizeGroup(raw: unknown): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  const cleaned = text
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .slice(0, 60)
    .trim();
  return cleaned || '画卷';
}

function floorLabel(floors: number[]): string {
  if (floors.length === 1) return `第 ${floors[0] + 1} 楼`;
  const first = floors[0] + 1;
  const last = floors[floors.length - 1] + 1;
  return `第 ${first}-${last} 楼`;
}

function buildTarget(
  floors: number[],
): { prepared: PreparedTargetText; label: string; first: number; sourceText: string } {
  const context = getContext();
  if (!context) throw publicError('invalid_args', 'SillyTavern 还没就绪');

  const segments: TargetSegment[] = [];
  const parts: string[] = [];
  let lineOffset = 0;
  let first = -1;
  let sourceText = '';

  for (const floor of floors) {
    const message = context.chat?.[floor];
    if (!isAiStoryMessage(message)) {
      throw publicError('invalid_args', `第 ${floor + 1} 楼不是可绘制的 AI 剧情楼`);
    }
    const source = stripImageTags(message.mes);
    const prepared = prepareTargetText(source, settings.excludes.customStripTags);
    if (!prepared.segments.length) continue;
    if (first < 0) {
      first = floor;
      sourceText = message.mes;
    }
    parts.push(`【第 ${floor + 1} 楼】\n${prepared.promptText}`);
    for (const segment of prepared.segments) {
      segments.push({
        ...segment,
        id: `P${segments.length + 1}`,
        sourceLine: lineOffset + segment.sourceLine,
      });
    }
    lineOffset += String(message.mes ?? '').split(/\r\n|\n|\r/).length + 2;
  }

  if (first < 0 || !parts.length) {
    throw publicError('invalid_args', '目标楼层清洗后没有可绘制的叙事内容');
  }
  return {
    prepared: { promptText: parts.join('\n\n'), segments },
    label: `第 ${floors[0] + 1}${floors.length > 1 ? `-${floors[floors.length - 1] + 1}` : ''} 楼`,
    first,
    sourceText,
  };
}

/** 直接吃一段现成文字：留声稿、外部脚本生成的故事，不走楼层。 */
function buildTargetFromText(
  text: string,
  anchorFloor: number,
): { prepared: PreparedTargetText; label: string; first: number; sourceText: string } {
  const source = stripImageTags(text);
  const prepared = prepareTargetText(source, settings.excludes.customStripTags);
  if (!prepared.segments.length) {
    throw publicError('invalid_args', '这段文字清洗后没有可绘制的叙事内容');
  }
  return {
    prepared,
    label: '留声文稿',
    first: anchorFloor,
    sourceText: source,
  };
}

function resolveCustomChannel(raw?: PublicCustomChannel): ApiChannel | null {
  if (!raw || typeof raw !== 'object') return null;
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  const model = typeof raw.model === 'string' ? raw.model.trim() : '';
  if (!url || !model) return null;
  const base = getTagGenChannel() ?? newChannel();
  return {
    ...base,
    id: 'stapi_override',
    name: (typeof raw.name === 'string' && raw.name.trim()) || 'ST-API',
    url,
    key: typeof raw.key === 'string' ? raw.key.trim() : '',
    model,
  };
}

interface ParsedPlan {
  plan: ImagePlan;
}
async function writePlan(
  messages: Parameters<typeof requestCompletion>[1],
  signal: AbortSignal | undefined,
  source: string,
  parse: (raw: string) => ImagePlan,
  overrideChannel?: ApiChannel | null,
): Promise<ImagePlan> {
  const channel = overrideChannel ?? getTagGenChannel();
  const retries = Math.max(0, Math.floor(Number(settings.autoTag.retryCount) || 0));
  let lastError = '';

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    throwIfAborted(signal);
    try {
      const box: ParsedPlan = { plan: { images: [], changes: [] } };
      const validate = (raw: string) => {
        box.plan = parse(raw);
      };
      if (!channel) {
        throw new Error('未检测到可用的 ST-API 渠道，请先在 ST-API 中添加渠道');
      }
      await requestCompletion(channel, messages, {
        signal,
        source: retries > 0 ? `${source} · 第 ${attempt + 1} 次` : source,
        validate,
      });
      return box.plan;
    } catch (error) {
      throwIfAborted(signal);
      lastError = error instanceof Error ? error.message : String(error);
      console.warn(`[柏宝绘] 画卷写 tag 失败（第 ${attempt + 1}/${retries + 1} 次）`, error);
    }
  }
  throw publicError(
    'backend_error',
    `${lastError || 'AI 没有返回可解析的结果'}${retries > 0 ? `（已重试 ${retries} 次）` : ''}`,
  );
}

/** 公开计划 → 内部插画计划；只保留渲染用得上的字段。 */
function planFromPublic(plan: PublicRecipePlan): ImagePlan {
  const pages = Array.isArray(plan?.pages) ? plan.pages : [];
  return {
    images: pages
      .map((page): ImageInsertion => ({
        position: String(page?.position || ''),
        sourceLine: 0,
        tag: String(page?.tag || '').trim(),
        nl: typeof page?.nl === 'string' ? page.nl : '',
        negative: typeof page?.negative === 'string' ? page.negative : '',
        characters: Array.isArray(page?.characters)
          ? page.characters
              .map((character) => ({
                name: String(character?.name || ''),
                tag: String(character?.tag || ''),
                nl: String(character?.nl || ''),
              }))
              .filter((character) => character.name || character.tag)
          : [],
        comic: page?.comic as ImageInsertion['comic'],
        size: normalizeOrientation(page?.size),
      }))
      .filter((page) => page.tag),
    changes: [],
  };
}

/** 内部计划 → 可 JSON 存储的公开计划。 */
function planToPublic(pages: ImageInsertion[]): PublicRecipePlan {
  return {
    pages: pages.map((page) => ({
      tag: page.tag,
      nl: page.nl,
      negative: page.negative,
      characters: page.characters.map((character) => ({ ...character })),
      comic: page.comic,
      size: page.size,
      position: page.position,
    })),
  };
}

/** 公开接口的自定义尺寸：必须成对给正整数；合法性再交给各后端校验。 */
function requestedSize(width: unknown, height: unknown): { width: number; height: number } | null {
  if (width == null && height == null) return null;
  const w = Number(width);
  const h = Number(height);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) {
    throw publicError('invalid_args', 'width 和 height 必须同时给正整数');
  }
  return { width: w, height: h };
}

export async function generateFromRecipe(
  request: PublicRecipeRequest,
  options: GenerateOptions = {},
): Promise<PublicRecipeResult> {
  if (!request || typeof request !== 'object') {
    throw publicError('invalid_args', 'generateFromRecipe 需要一个参数对象');
  }
  const rawText = typeof request.text === 'string' ? request.text.trim() : '';
  const hasText = rawText.length > 0;
  if (!hasText && (!Array.isArray(request.floors) || !request.floors.length)) {
    throw publicError('invalid_args', 'floors 至少要有 1 楼，或改用 text 直接给一段文字');
  }
  const floors = hasText
    ? []
    : [...new Set(request.floors ?? [])]
        .filter(floor => Number.isInteger(floor) && floor >= 0)
        .sort((a, b) => a - b)
        .slice(0, MAX_FLOORS);
  if (!hasText && !floors.length) throw publicError('invalid_args', 'floors 必须是楼层号');

  const preset = findPreset(String(request.presetId ?? ''));
  if (!preset) throw publicError('invalid_args', '找不到指定的提示词预设');
  if (preset.backend !== settings.defaultBackend) {
    throw publicError(
      'invalid_args',
      `预设「${preset.name}」属于 ${preset.backend}，当前出图后端是 ${settings.defaultBackend}`,
    );
  }

  const status = backendStatus();
  if (!status.configured) throw publicError('not_configured', status.reason || '柏宝绘出图后端未配置');

  if (preset.mode === 'comic' && settings.defaultBackend !== 'nai') {
    throw publicError('invalid_args', '漫画分镜预设只能在 NAI 后端使用');
  }

  const report = safeProgress(options.onProgress);
  const signal = options.signal;
  const context = getContext();
  if (!context) throw publicError('invalid_args', 'SillyTavern 还没就绪');

  const lastFloor = Math.max(0, (context.chat?.length ?? 1) - 1);
  const anchorFloor = Number.isInteger(request.anchorFloor)
    ? Math.max(0, Math.min(lastFloor, Number(request.anchorFloor)))
    : lastFloor;
  const target = hasText ? buildTargetFromText(rawText, anchorFloor) : buildTarget(floors);
  const targetLabel = hasText ? '留声文稿' : floorLabel(floors);

  const isComic = preset.mode === 'comic';
  const explicit = requestedSize(request.width, request.height);
  /** 文字稿出图允许一次出多张（留声要 2–3 张背景），单图预设默认仍是一张。 */
  const multiImage = hasText && !isComic;
  const baseMin = isComic ? settings.autoTag.minImages : 1;
  const baseMax = isComic ? settings.autoTag.maxImages : multiImage ? 3 : 1;
  const minPages = isComic
    ? Math.max(0, Math.floor(Number(request.minPages ?? baseMin) || 0))
    : multiImage
      ? Math.max(1, Math.min(MAX_PAGES, Math.floor(Number(request.minPages ?? 2) || 2)))
      : 1;
  const maxPages = isComic
    ? Math.min(
        MAX_PAGES,
        Math.max(minPages, Math.floor(Number(request.maxPages ?? baseMax) || baseMin)),
      )
    : multiImage
      ? Math.min(MAX_PAGES, Math.max(minPages, Math.floor(Number(request.maxPages ?? 3) || 3)))
      : 1;
  const contextMessages = Math.max(
    1,
    Math.min(
      50,
      Math.floor(
        Number(request.contextMessages ?? (hasText ? 1 : settings.autoTag.contextMessages)) || 1,
      ),
    ),
  );

  const optionsForPrompt = {
    ...settings.autoTag,
    activePresetId: preset.id,
    // 清掉 activePresetMap，避免 resolveActivePromptPreset 优先命中柏宝绘当前选中的预设而忽略画卷绑定的 presetId。
    activePresetMap: undefined,
    comicMode: isComic,
    minImages: minPages,
    maxImages: maxPages,
    contextMessages,
  };
  const anchorMessage = !hasText ? context.chat?.[target.first] : undefined;
  const anchorSwipe = anchorMessage
    ? (typeof (anchorMessage as { swipe_id?: unknown }).swipe_id === 'number'
        ? (anchorMessage as { swipe_id: number }).swipe_id
        : 0)
    : 0;
  const expectedChatId = context.getCurrentChatId?.() ?? '';
  const memory = readBookMemory(target.first, target.sourceText, context.name1);
  const entriesBefore = charTagsBeforeFloor(target.first);
  const lockedNames = lockedCharTagNames();
  const anchors = resolveCharAnchors(entriesBefore, lockedNames);
  const note = typeof request.note === 'string' ? request.note.trim().slice(0, MAX_NOTE) : '';
  const taskNote = [
    `【${hasText ? '留声' : '画卷'}】本次目标：${targetLabel}。这是独立创作，不写回正文、不写入楼层卡片。`,
    note ? `【本作临时设定｜仅本次，不写入角色库】\n${note}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  report({ phase: 'tagging' });
  throwIfAborted(signal);

  const messages = await buildAutoTagMessages(
    context,
    target.first,
    optionsForPrompt,
    memory,
    target.prepared,
    anchors.text,
    taskNote,
    autoTagProfile(),
    `${targetLabel}（${hasText ? '留声' : '画卷'}）`,
  );

  // 最低页数已写进提示词让 AI 尽量凑够；解析侧只要 >= 1 页就直接保留，
  // 避免 AI 辛辛苦苦写了 6/7 页却因少于下限 8 页被整批丢弃重跑浪费 token。
  const hardMin = minPages > 0 ? 1 : 0;
  const parse = (raw: string): ImagePlan =>
    isComic
      ? parseComicPlan(raw, target.prepared.segments, hardMin, maxPages)
      : parseImagePlan(raw, target.prepared.segments, hardMin, maxPages);

  const overrideChannel = resolveCustomChannel(request.customChannel);
  // 给了 plan 就跳过 LLM：续画/失败重来时不再消耗一次分镜生成。
  const resumed = request.plan ? planFromPublic(request.plan) : null;
  const plan =
    resumed ??
    (await writePlan(
      messages,
      signal,
      `画卷（${targetLabel}）`,
      parse,
      overrideChannel,
    ));
  throwIfAborted(signal);

  const insertions: ImageInsertion[] = resumed ? plan.images : plan.images.slice(0, maxPages);
  if (!insertions.length) {
    throw publicError('backend_error', 'AI 没有选出可绘制的画面');
  }

  // 画卷/漫画新建或变更的角色 DNA：
  // - 来自聊天楼层时，绑定到来源楼层 + 当前 swipe（extra[BBI_CHAR_EXTRA_KEY]），既能在角色管理里立刻看到、
  //   也能被下一楼继承；若用户在该楼 swipe 换了新回复，旧 swipe 的建档会自动失效、不会串台；
  // - 来自纯文本（如留声文稿）时，直接写入聊天基线。
  if (!resumed && plan.changes.length) {
    const planOps = planChangeOps(plan);
    const effectiveOps = lockedNames.size
      ? planOps.filter(item => !lockedNames.has(item.op.name))
      : planOps;
    if (effectiveOps.length) {
      const liveMessage = !hasText ? context.chat?.[target.first] : undefined;
      const liveSwipe = liveMessage
        ? (typeof (liveMessage as { swipe_id?: unknown }).swipe_id === 'number'
            ? (liveMessage as { swipe_id: number }).swipe_id
            : 0)
        : 0;
      const sameChat = !expectedChatId || (context.getCurrentChatId?.() ?? '') === expectedChatId;
      const sameAnchor =
        Boolean(liveMessage) &&
        sameChat &&
        (!anchorMessage || liveMessage === anchorMessage || liveMessage.send_date === anchorMessage.send_date) &&
        liveSwipe === anchorSwipe;

      if (!hasText && liveMessage && sameAnchor) {
        const previousDelta = readCharTagFloorDelta(liveMessage);
        const baseOps: CharTagAutoOp[] =
          previousDelta && previousDelta.swipe === liveSwipe ? [...previousDelta.ops] : [];
        const newOps = effectiveOps.map(item => item.op);
        for (const op of newOps) {
          const dupIndex = baseOps.findIndex(existing =>
            existing.kind === op.kind &&
            existing.name === op.name &&
            (existing.kind === 'new' || (op.kind === 'set' && existing.field === op.field)),
          );
          if (dupIndex >= 0) {
            if (op.kind === 'set') baseOps[dupIndex] = op;
          } else {
            baseOps.push(op);
          }
        }
        const delta = makeCharTagFloorDelta(baseOps, liveSwipe);
        const nextExtra = { ...(liveMessage.extra ?? {}) };
        if (delta) nextExtra[BBI_CHAR_EXTRA_KEY] = delta;
        else delete nextExtra[BBI_CHAR_EXTRA_KEY];
        liveMessage.extra = nextExtra;
        recomputeCharTags();
        void context.saveChat?.().catch((error: unknown) => {
          console.warn('[柏宝绘] 画卷角色建档保存失败', error);
        });
      } else if (hasText) {
        const touchedNames = new Set(effectiveOps.map(item => item.op.name));
        const updated = applyCharTagOps(
          charTagLib.entries,
          effectiveOps.map(item => item.op),
          -1,
          lockedNames,
        );
        for (const entry of updated) {
          if (touchedNames.has(entry.name)) {
            upsertCharTag(entry);
          }
        }
      }

      for (const insertion of insertions) {
        const tagRes = applyPositionedCharRefs(
          insertion.tag,
          anchors.entries,
          effectiveOps,
          insertion.sourceLine,
          'tag',
          lockedNames,
        );
        if (tagRes.text) insertion.tag = tagRes.text;
        if (insertion.nl) {
          insertion.nl = applyPositionedCharRefs(
            insertion.nl,
            anchors.entries,
            effectiveOps,
            insertion.sourceLine,
            'nl',
            lockedNames,
          ).text;
        }
        for (const character of insertion.characters) {
          character.tag = applyPositionedCharRefs(
            character.tag,
            anchors.entries,
            effectiveOps,
            insertion.sourceLine,
            'tag',
            lockedNames,
          ).text;
          if (character.nl) {
            character.nl = applyPositionedCharRefs(
              character.nl,
              anchors.entries,
              effectiveOps,
              insertion.sourceLine,
              'nl',
              lockedNames,
            ).text;
          }
        }
      }
    }
  }
  const startIndex = resumed
    ? Math.min(insertions.length, Math.max(0, Math.floor(Number(request.startIndex) || 0)))
    : 0;

  const group = sanitizeGroup(request.group);
  const pages: PublicRecipePage[] = [];
  const savedPaths: string[] = [];
  const total = insertions.length;
  const keepOnFailure = typeof options.onPage === 'function';

  await options.onPlan?.(planToPublic(insertions));

  /**
   * 多 Key 并发画页。
   *
   * 只有「NAI + 开了多接入点并发」才并行：ComfyUI 有自己的服务端队列，一次全发反而
   * 让它的队列更难看清；单 Key 并行只会连续吃 429。
   * 并发数取「可用 key 数」，与 generate 里的闸门上限同一个口径。
   */
  const parallel = settings.defaultBackend === 'nai' && settings.nai.multiKey
    ? Math.max(1, Math.min(naiKeyPoolSize(settings.nai), total - startIndex))
    : 1;
  /** 按页号落位：并行完成顺序是乱的，成品要按正文顺序交付。 */
  const pending: Array<PublicRecipePage | null> = new Array(total).fill(null);
  let emitCursor = startIndex;
  /** 只按页号顺序逐页回调：调用方（画卷）是顺序写目录的，乱序交付会打乱页序。 */
  const flushPages = async (): Promise<void> => {
    while (emitCursor < total) {
      const ready = pending[emitCursor];
      if (!ready) return;
      pending[emitCursor] = null;
      if (options.onPage) await options.onPage(ready, emitCursor, total);
      emitCursor += 1;
    }
  };

  const indexes: number[] = [];
  for (let index = startIndex; index < total; index += 1) indexes.push(index);

  try {
  await mapLimit(indexes, parallel, async index => {
    throwIfAborted(signal);
    const insertion = insertions[index];
    report({ phase: 'generating', page: index + 1, pages: total });
    const seed = decideSeed(
      settings.defaultBackend,
      undefined,
      typeof request.artistId === 'string' ? request.artistId : undefined,
    );
    const size: Orientation = explicit
      ? explicit.width >= explicit.height
        ? 'landscape'
        : 'portrait'
      : request.size
        ? normalizeOrientation(request.size)
        : insertion.size;

    const output = await generateImage(
      {
        prompt: insertion.tag,
        nl: insertion.nl,
        negative: insertion.negative,
        characters: insertion.characters,
        comic: insertion.comic,
        size,
        width: explicit?.width,
        height: explicit?.height,
        seed,
        artistId:
          typeof request.artistId === 'string' ? request.artistId : undefined,
      },
      signal,
      {
        onStart: () => report({ phase: 'generating', page: index + 1, pages: total }),
        onQueue: ahead =>
          report({ phase: 'queued-remote', ahead, page: index + 1, pages: total }),
        onRetry: retry =>
          report(
            retry
              ? {
                  phase: 'retrying',
                  attempt: retry.attempt,
                  max: retry.max,
                  page: index + 1,
                  pages: total,
                }
              : { phase: 'generating', page: index + 1, pages: total },
          ),
      },
    );

    const rawTag = serializeImageTag({
      tag: insertion.tag,
      nl: insertion.nl,
      negative: insertion.negative,
      characters: insertion.characters,
      comic: insertion.comic,
      size: output.size,
    });

    let path: string | null = null;
    if (request.save !== false) {
      report({ phase: 'saving', page: index + 1, pages: total });
      try {
        path = await saveExternalImage(group, rawTag, seed, output.result, output.meta);
        if (path) savedPaths.push(path);
      } catch (error) {
        console.warn('[柏宝绘] 画卷图片落盘失败（图本身已拿到）', error);
      }
    }

    const meta: GenerationMeta = output.meta;
    const page: PublicRecipePage = {
      path,
      prompt: rawTag,
      seed,
      width: meta.width,
      height: meta.height,
      charactersApplied: output.charactersApplied,
      position: insertion.position,
    };
    // 并行时完成顺序是乱的：先按页号落位，再由 flushPages 按顺序逐页回调。
    pages[index] = page;
    pending[index] = page;
    await flushPages();
    // 图已落盘 / 已交付，及时释放 dataURL，别让并行把内存顶爆
    output.result.revoke();
  });
  } catch (error) {
    // 没有 onPage 的调用方仍按老行为清理孤儿图；接了逐页回调的画卷保留已画页。
    if (!keepOnFailure) {
      for (const path of savedPaths) {
        try {
          await deleteImageFileOnly(path);
        } catch {
          /* 清理失败不掩盖原始错误 */
        }
      }
    }
    const failure = toPublicError(error) as Error & { savedPages?: number };
    failure.savedPages = pages.filter(Boolean).length;
    throw failure;
  }

  const ordered = pages.filter((page): page is PublicRecipePage => !!page);
  return {
    apiVersion: PUBLIC_API_VERSION,
    pluginVersion: PLUGIN_VERSION,
    pages: ordered,
    backend: status.backend,
    presetId: preset.id,
    artistId: typeof request.artistId === 'string' ? request.artistId : '',
    plan: planToPublic(insertions),
  };
}

/** 对外错误归一：本模块内部已抛公共错误，其余统一走同一套 code。 */
export function normalizeRecipeError(error: unknown): Error {
  return toPublicError(error);
}
