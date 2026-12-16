import { requestCompletion, requestViaMainApi } from '@/api/client';
import { buildTextMessages } from '@/autoTag/textPrompt';
import {
  BUILTIN_TEXT_PRESETS,
  cloneTextPromptPreset,
  isBuiltinTextPreset,
  normalizeTextPromptPresets,
  resolveActiveTextPreset,
  type TextPromptPreset,
} from '@/autoTag/textPresets';
import { getTagGenChannel, newChannel, settings, type ApiChannel } from '@/state/settings';
import type { PromptEntry } from '@/autoTag/promptPresets';
import { getContext } from '@/st/context';
import { PLUGIN_VERSION } from '@/version';
import { publicError, toPublicError } from './api';
import {
  PUBLIC_API_VERSION,
  type PublicCustomChannel,
  type PublicGenerateTextRequest,
  type PublicGenerateTextResult,
  type PublicTextPromptEntry,
  type PublicTextPromptPreset,
  type PublicTextPromptPresetDetail,
} from './types';

/**
 * 文字预设（留声稿）的公开接口。
 *
 * 与 recipe.ts 的分工：
 * - recipe 负责「正文 → 图片 tag → 图」；
 * - 这里负责「模板 → 可朗读文稿」，之后由调用方交给 TTS。
 *
 * 两者都复用柏宝绘已有的渠道、重试、上下文与请求历史，不另造一套。
 */

export function listTextPresets(): PublicTextPromptPreset[] {
  const seen = new Set<string>();
  const list: TextPromptPreset[] = [];
  for (const preset of [...(settings.textGen?.presets ?? []), ...BUILTIN_TEXT_PRESETS]) {
    if (!preset || seen.has(preset.id)) continue;
    seen.add(preset.id);
    list.push(preset);
  }
  const active = resolveActiveTextPreset(settings.textGen?.presets ?? [], settings.textGen?.activePresetId);
  return list.map(preset => ({
    id: preset.id,
    name: preset.name,
    builtin: preset.builtin === true || isBuiltinTextPreset(preset.id),
    output: preset.output === 'text' ? 'text' : 'json',
    active: preset.id === active.id,
  }));
}

function findTextPreset(id: string): TextPromptPreset | null {
  return (
    [...(settings.textGen?.presets ?? []), ...BUILTIN_TEXT_PRESETS].find(
      preset => preset.id === id,
    ) ?? null
  );
}

function ensureTextStore(): void {
  if (!settings.textGen) settings.textGen = { presets: [], activePresetId: '' };
  if (!Array.isArray(settings.textGen.presets)) settings.textGen.presets = [];
}

function clonePublicEntry(entry: PromptEntry): PublicTextPromptEntry {
  // 跨插件边界一律深拷贝：调用方改返回值不能影响柏宝绘的设置。
  return JSON.parse(JSON.stringify(entry)) as PublicTextPromptEntry;
}

function toDetail(preset: TextPromptPreset, activeId?: string): PublicTextPromptPresetDetail {
  return {
    id: preset.id,
    name: preset.name,
    builtin: preset.builtin === true || isBuiltinTextPreset(preset.id),
    output: preset.output === 'text' ? 'text' : 'json',
    active: preset.id === activeId,
    entries: preset.entries.map(clonePublicEntry),
  };
}

export function getTextPreset(id: string): PublicTextPromptPresetDetail | null {
  const preset = findTextPreset(String(id || '').trim());
  if (!preset) return null;
  const active = resolveActiveTextPreset(settings.textGen?.presets ?? [], settings.textGen?.activePresetId);
  return toDetail(preset, active.id);
}

export function saveTextPreset(
  preset: PublicTextPromptPresetDetail,
  options: { activate?: boolean } = {},
): PublicTextPromptPresetDetail {
  if (!preset || typeof preset !== 'object' || !Array.isArray(preset.entries)) {
    throw publicError('invalid_args', 'saveTextPreset 需要带 entries 的预设对象');
  }
  const id = String(preset.id || '').trim();
  if (!id) throw publicError('invalid_args', '预设 id 不能为空');

  const normalized = normalizeTextPromptPresets([{ ...preset, id }], id).presets[0];
  if (!normalized) throw publicError('invalid_args', '这套文字预设没有有效条目');

  // 只有官方 id 才算内置；自定义预设即使传了 builtin:true 也不能变成不可删除。
  normalized.builtin = isBuiltinTextPreset(id);

  ensureTextStore();
  const index = settings.textGen.presets.findIndex(item => item.id === id);
  if (index >= 0) settings.textGen.presets[index] = normalized;
  else settings.textGen.presets.push(normalized);

  if (options.activate !== false) settings.textGen.activePresetId = id;
  return toDetail(normalized, settings.textGen.activePresetId);
}

export function createTextPreset(name = '', baseId = ''): PublicTextPromptPresetDetail {
  const base =
    findTextPreset(baseId) ??
    BUILTIN_TEXT_PRESETS.find(preset => preset.id === baseId) ??
    BUILTIN_TEXT_PRESETS[0];
  const preset = cloneTextPromptPreset(base, name.trim() || '新的文字预设');
  preset.builtin = false;

  ensureTextStore();
  settings.textGen.presets.push(preset);
  settings.textGen.activePresetId = preset.id;
  return toDetail(preset, preset.id);
}

export function deleteTextPreset(id: string): boolean {
  const key = String(id || '').trim();
  if (!key || isBuiltinTextPreset(key)) return false;
  ensureTextStore();
  const index = settings.textGen.presets.findIndex(item => item.id === key);
  if (index < 0) return false;
  settings.textGen.presets.splice(index, 1);
  if (settings.textGen.activePresetId === key) settings.textGen.activePresetId = '';
  return true;
}

export function resetTextPreset(id: string): PublicTextPromptPresetDetail | null {
  const key = String(id || '').trim();
  const source = BUILTIN_TEXT_PRESETS.find(preset => preset.id === key);
  if (!source) return null;

  ensureTextStore();
  const index = settings.textGen.presets.findIndex(item => item.id === key);
  const restored = cloneTextPromptPreset(source, source.name);
  restored.id = source.id;
  restored.builtin = true;
  if (index >= 0) settings.textGen.presets[index] = restored;
  else settings.textGen.presets.push(restored);
  return toDetail(restored, settings.textGen.activePresetId);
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

export async function generateText(
  request: PublicGenerateTextRequest,
  options: { signal?: AbortSignal } = {},
): Promise<PublicGenerateTextResult> {
  if (!request || typeof request !== 'object') {
    throw publicError('invalid_args', 'generateText 需要一个参数对象');
  }
  const presetId = String(request.presetId ?? '').trim();
  if (!presetId) throw publicError('invalid_args', 'presetId 不能为空');
  const preset = findTextPreset(presetId);
  if (!preset) throw publicError('invalid_args', '找不到指定的文字预设');
  const brief = String(request.brief ?? '').trim();
  if (!brief) throw publicError('invalid_args', 'brief 不能为空');

  const context = getContext();
  if (!context) throw publicError('invalid_args', 'SillyTavern 还没就绪');

  const channel: 'sub' | 'main' = request.channel === 'main' ? 'main' : 'sub';

  // 先验渠道再拼上下文：没配副 API 时不该先扫一遍世界书/角色卡才发现用不了。
  const customSub = channel === 'sub' ? resolveCustomChannel(request.customChannel) : null;
  const sub = channel === 'sub' ? (customSub ?? getTagGenChannel()) : null;
  if (channel === 'sub') {
    if (!sub) {
      throw publicError(
        'not_configured',
        '还没有指派副 API 渠道：请到柏宝绘设置 → 副 API 里配置一条并指派给「生成 tag」，或在相册设置里选用 ST-API 配置',
      );
    }
    if (!sub.url?.trim() || !sub.model?.trim()) {
      throw publicError('not_configured', `副 API 渠道「${sub.name || '未命名'}」还缺地址或模型`);
    }
  }

  try {
    const built = await buildTextMessages(context, preset, {
      brief,
      seed: Number.isFinite(request.seed) ? Number(request.seed) : 0,
      lineCount: Number.isFinite(request.lineCount) ? Number(request.lineCount) : 0,
      anchorFloor: request.context?.anchorFloor,
      contextMessages: request.context?.recentFloors,
    });

    if (channel === 'main') {
      const text = await requestViaMainApi(built.messages, {
        signal: options.signal,
        source: '留声文稿（酒馆主 API）',
      });
      return {
        apiVersion: PUBLIC_API_VERSION,
        pluginVersion: PLUGIN_VERSION,
        text,
        channel,
        model: '',
        presetId: preset.id,
      };
    }

    const text = await requestCompletion(sub!, built.messages, {
      signal: options.signal,
      source: customSub ? `留声文稿（ST-API · ${sub!.name}）` : '留声文稿（柏宝绘副 API）',
    });
    return {
      apiVersion: PUBLIC_API_VERSION,
      pluginVersion: PLUGIN_VERSION,
      text,
      channel,
      model: sub!.model,
      presetId: preset.id,
    };
  } catch (error) {
    if ((error as { code?: string })?.code) throw error;
    throw toPublicError(error);
  }
}
