import type { ChatMsg } from '@/api/client';
import { readBookMemory } from './bookMemory';
import { cleanHistoryText } from './clean';
import {
  buildCharCardSystem,
  buildPersonaSystem,
  buildWorldInfoSystem,
  fetchCharCard,
  fetchUserPersona,
  fetchWorldInfo,
} from './context';
import { recentFloors, roleLabel } from './prompt';
import type { TextPromptPreset } from './textPresets';
import { settings } from '@/state/settings';
import type { STContext } from '@/st/context';

/**
 * 把「文字预设」编译成一次补全请求的消息列表。
 *
 * 与图片预设的 buildAutoTagMessages 共用同一套上下文来源（角色卡 / 人设 / 世界书 /
 * 最近楼层 / 柏宝书记忆），但目标不同：这里产出的是可朗读的短篇文稿，不需要 P 编号、
 * 不需要图片 tag 协议、不需要角色外貌库。
 *
 * 条目仍走 PromptEntry：text / marker / variant 三种都支持，顺序、开关照旧。
 */

export interface TextPromptRequest {
  /** 用户这次的临时需求。 */
  brief: string;
  /** 随机种子，写进任务块，方便同一篇复现。 */
  seed: number;
  /** 上下文锚点楼；缺省当前最后一条。 */
  anchorFloor?: number;
  /** 携带最近多少楼；缺省 3。 */
  contextMessages?: number;
}

export interface TextPromptBuildResult {
  messages: ChatMsg[];
  anchorFloor: number;
  sourceText: string;
}

const MAX_BRIEF = 4000;

function clampFloor(context: STContext, value: unknown): number {
  const last = Math.max(0, (context.chat?.length ?? 1) - 1);
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) return last;
  return Math.min(last, n);
}

function clampContextMessages(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 3;
  return Math.min(20, Math.max(1, Math.floor(n)));
}

export async function buildTextMessages(
  context: STContext,
  preset: TextPromptPreset,
  request: TextPromptRequest,
): Promise<TextPromptBuildResult> {
  const anchorFloor = clampFloor(context, request.anchorFloor);
  const contextMessages = clampContextMessages(request.contextMessages);
  const scanFloors = recentFloors(context, anchorFloor, contextMessages);
  const sourceText = String(context.chat?.[anchorFloor]?.mes ?? '');
  const brief = String(request.brief ?? '').trim().slice(0, MAX_BRIEF);
  const seed = Number.isFinite(request.seed) ? Math.floor(request.seed) : 0;

  const [worldInfo, charCard, persona] = await Promise.all([
    fetchWorldInfo(context.chat, scanFloors, context.name1, context.name2),
    Promise.resolve(fetchCharCard(context)),
    Promise.resolve(fetchUserPersona(context)),
  ]);

  let memory: ReturnType<typeof readBookMemory> = null;
  try {
    memory = readBookMemory(anchorFloor, sourceText, context.name1);
  } catch (error) {
    console.warn('[柏宝绘] 文字预设读取柏宝书记忆失败（已忽略）', error);
  }

  const previous = scanFloors
    .filter(floor => floor !== anchorFloor)
    .map(
      floor =>
        `--- 上下文｜${roleLabel(context, floor)} ---\n${cleanHistoryText(
          context.chat[floor]?.mes ?? '',
          settings.excludes.customStripTags,
        )}`,
    )
    .join('\n\n');

  const requestBlock = [
    '--- 目标正文｜本次需求 ---',
    brief || '没有额外要求：按预设的体裁和语气，自行选一个具体的场景写。',
    `随机种子：${seed}（同一个种子更容易得到相近的场景与人物关系；换个种子就换一套）`,
    '只输出契约要求的内容，不要解释、不要自我评价、不要重复这段任务说明。',
  ].join('\n');

  const raw: ChatMsg[] = [];
  for (const entry of preset.entries) {
    if (!entry.enabled) continue;

    if (entry.kind === 'text') {
      const content = String(entry.content ?? '')
        .replaceAll('{{seed}}', String(seed))
        .replaceAll('{{request}}', brief)
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (content) raw.push({ role: entry.role, content });
      continue;
    }

    if (entry.kind === 'variant') {
      const selected =
        entry.variants?.find(variant => variant.id === entry.activeVariantId) ??
        entry.variants?.[0];
      const content = String(selected?.content ?? '').trim();
      if (content) raw.push({ role: entry.role, content });
      continue;
    }

    // marker
    let content = '';
    switch (entry.markerKey) {
      case 'charCard':
        if (charCard) content = buildCharCardSystem(charCard);
        break;
      case 'persona':
        if (persona) content = buildPersonaSystem(persona);
        break;
      case 'worldInfo':
        if (worldInfo) content = buildWorldInfoSystem(worldInfo);
        break;
      case 'history':
        if (previous) content = `--- 最近剧情（只作语感与人物关系参考，不要照抄） ---\n${previous}`;
        break;
      case 'library':
        if (memory?.text) content = `--- 柏宝书角色参考 ---\n${memory.text}`;
        break;
      case 'target':
        // 目标正文 = 这次新建页输入的临时需求 + 随机种子，不是最近剧情。
        content = requestBlock;
        break;
      case 'request':
        // 0.6.0 的旧名字；归一化时已迁到 target，这里只做兜底。
        content = requestBlock;
        break;
    }
    content = content.trim();
    if (content) raw.push({ role: entry.role, content });
  }

  // 合并相邻的 user 消息：保持整体作为单个 user 轮次发出，减少模型把任务当成多轮对话。
  const messages: ChatMsg[] = [];
  for (const chunk of raw) {
    const last = messages[messages.length - 1];
    if (chunk.role === 'user' && last?.role === 'user') {
      last.content = `${last.content}\n\n${chunk.content}`;
    } else {
      messages.push({ ...chunk });
    }
  }

  if (!messages.length) {
    throw new Error('文字预设在当前聊天里没有可发送的内容（检查条目是否都被关掉了）');
  }

  return { messages, anchorFloor, sourceText };
}
