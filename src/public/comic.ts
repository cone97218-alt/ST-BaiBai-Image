/**
 * 公开接口：漫画楼层读取。
 *
 * 为什么需要这一层：漫画的分镜数据存在楼层正文的 `<bbi_image>…<comic>{JSON}</comic>…</bbi_image>`
 * 里，第三方（画卷、相册、自己的脚本）想用就得自己解析 tag 壳、处理多 swipe、再和 `extra.bbiImage`
 * 的落盘路径对齐。这些知识全在本插件内部，外泄一次就会各自漂一套，所以统一从这里出。
 *
 * 两条约束：
 * - **只读**：不改消息、不触发请求、不落库；返回深拷贝，改返回值不影响插件状态。
 * - **零解析成本**：解析一次 tag 壳顺手切台词，不额外扫描磁盘（图片路径取 `extra.bbiImage` 里已有记录）。
 */

import type { ComicPageData } from '@/autoTag/comicProtocol';
import { getContext, isStoryMessage, type STContext } from '@/st/context';
import { parseImageTagContent, parseImageTags } from '@/st/imageTagRegex';
import { PLUGIN_VERSION } from '@/version';
import {
  PUBLIC_API_VERSION,
  type PublicComicFloor,
  type PublicComicFloorList,
  type PublicComicPage,
} from './types';

/** 落盘槽位（`message.extra.bbiImage[swipe][角色名][]` 里的一条，只取这里用到的字段）。 */
interface ImageSlot {
  path?: unknown;
  prompt?: unknown;
  seed?: unknown;
  slotSeq?: unknown;
  status?: unknown;
}

/** 把一段文本按协议切成「画面」+「台词」：台词集中在末尾的 `Text:` 之后。 */
function splitTextBlock(text: string): { visual: string; texts: string[] } {
  const source = String(text ?? '');
  const marker = /(?:^|\n)[ \t]*Text[ \t]*[:：]/i.exec(source);
  if (!marker) return { visual: source.trim(), texts: [] };
  const visual = source.slice(0, marker.index).trim();
  const body = source.slice(marker.index + marker[0].length);
  const texts = body
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  return { visual, texts };
}

/** 一条 tag 原文 → 一页对外结构；不是漫画页返回 null。 */
function toPublicPage(raw: string, slot: ImageSlot | undefined): PublicComicPage | null {
  let content: ReturnType<typeof parseImageTagContent>;
  try {
    content = parseImageTagContent(raw);
  } catch {
    return null;
  }
  const comic = content.comic as ComicPageData | undefined;
  if (!comic || comic.format !== 'nai5-comic') return null;

  const pageBase = splitTextBlock(comic.page?.base ?? '');
  const pageNonChar = splitTextBlock(comic.page?.non_character ?? '');
  const panels = Array.isArray(comic.panels) ? comic.panels : [];

  return {
    base: pageBase.visual,
    nonCharacter: pageNonChar.visual,
    position: typeof comic.page?.position === 'string' ? comic.page.position : '',
    panels: panels.map(panel => {
      const panelTexts: string[] = [];
      const description = splitTextBlock(panel.description ?? '');
      panelTexts.push(...description.texts);
      const panelNonChar = splitTextBlock(panel.non_character ?? '');
      panelTexts.push(...panelNonChar.texts);
      const characters = (Array.isArray(panel.characters) ? panel.characters : []).map(character => {
        const split = splitTextBlock(character.positive ?? '');
        panelTexts.push(...split.texts);
        return {
          id: String(character.character_id ?? ''),
          positive: split.visual,
          negative: String(character.negative ?? ''),
        };
      });
      return {
        id: String(panel.id ?? ''),
        description: description.visual,
        nonCharacter: panelNonChar.visual,
        characters,
        texts: panelTexts,
      };
    }),
    // 整页旁白/说明框的台词
    pageTexts: [...pageBase.texts, ...pageNonChar.texts],
    raw: JSON.parse(JSON.stringify(comic)) as unknown,
    size: content.size,
    imagePath: typeof slot?.path === 'string' && slot.path ? slot.path : null,
    seed: typeof slot?.seed === 'number' && Number.isFinite(slot.seed) ? slot.seed : null,
  };
}

/** 当前 swipe 下所有落盘槽位，按 slotSeq 排序（同一楼的漫画页按生成顺序排）。 */
function slotsForSwipe(message: Record<string, unknown>, swipeId: number): ImageSlot[] {
  const extra = message.extra as Record<string, unknown> | undefined;
  const book = extra?.bbiImage as Record<string, unknown> | undefined;
  if (!book || typeof book !== 'object') return [];
  // 键是字符串化的 swipe_id；没有当前 swipe 的键时退回第 0 个
  const group = (book[String(swipeId)] ?? book['0']) as Record<string, unknown> | undefined;
  if (!group || typeof group !== 'object') return [];
  const slots: ImageSlot[] = [];
  for (const value of Object.values(group)) {
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      if (item && typeof item === 'object') slots.push(item as ImageSlot);
    }
  }
  return slots.sort((left, right) => {
    const a = typeof left.slotSeq === 'number' ? left.slotSeq : 0;
    const b = typeof right.slotSeq === 'number' ? right.slotSeq : 0;
    return a - b;
  });
}

/** 把 tag 原文与槽位对上：优先按 prompt 原文相同，其次按顺序。 */
function pickSlot(raw: string, slots: ImageSlot[], index: number): ImageSlot | undefined {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  const exact = slots.find(
    slot => typeof slot.prompt === 'string' && slot.prompt.replace(/\s+/g, ' ').trim() === normalized,
  );
  return exact ?? slots[index];
}

/**
 * 读单楼漫画页；该楼没有漫画返回 null。
 *
 * **两个来源**，缺一不可：
 * - ① 正文里的 `<bbi_image>…</bbi_image>`（楼层卡片出图时写进去的）；
 * - ② `extra.bbiImage` 落盘槽位里的 `prompt` 原文。
 * 只读①时，"正文被别的东西清掉/改写过、但图还在"的楼层会被整个漏掉——图片记录和正文是两份
 * 独立数据，没理由只认其中一份。②里已经出现过的页（按 prompt 原文去重）不重复计入。
 */
function readFloor(context: STContext, floor: number): PublicComicFloor | null {
  const message = context.chat[floor];
  if (!message || !isStoryMessage(message)) return null;
  const record = message as unknown as Record<string, unknown>;
  const swipeId = typeof record.swipe_id === 'number' ? record.swipe_id : 0;
  const slots = slotsForSwipe(record, swipeId);

  const mes = String(message.mes ?? '');
  const blocks = mes.includes('<bbi_image') ? parseImageTags(mes) : [];
  const pages: PublicComicPage[] = [];
  const consumed = new Set<ImageSlot>();
  for (let index = 0; index < blocks.length; index += 1) {
    const slot = pickSlot(blocks[index], slots, index);
    if (slot) consumed.add(slot);
    const page = toPublicPage(blocks[index], slot);
    if (page) pages.push(page);
  }

  // ② 正文里没有（或被清过）时，退回槽位里那份 prompt 原文
  for (const slot of slots) {
    if (consumed.has(slot)) continue;
    const prompt = typeof slot.prompt === 'string' ? slot.prompt : '';
    if (!prompt.includes('<comic>')) continue;
    const page = toPublicPage(prompt, slot);
    if (page) pages.push(page);
  }

  if (!pages.length) return null;

  return {
    floor,
    name: String(message.name ?? ''),
    isUser: message.is_user === true,
    swipeId,
    pages,
  };
}

/** 列当前聊天里所有画过漫画的楼层（只读、零请求）。 */
export function listComicFloors(): PublicComicFloorList {
  const context = getContext();
  const floors: PublicComicFloor[] = [];
  const chat = context?.chat ?? [];
  if (context) {
    for (let floor = 0; floor < chat.length; floor += 1) {
      const parsed = readFloor(context, floor);
      if (parsed) floors.push(parsed);
    }
  }
  return {
    apiVersion: PUBLIC_API_VERSION,
    pluginVersion: PLUGIN_VERSION,
    chatId: context?.getCurrentChatId?.() ?? null,
    scanned: chat.length,
    floors,
  };
}

/** 读单楼漫画页；该楼没有漫画返回 null。 */
export function getComicFloor(floor: number): PublicComicFloor | null {
  const context = getContext();
  if (!context) return null;
  if (!Number.isInteger(floor) || floor < 0 || floor >= context.chat.length) return null;
  return readFloor(context, floor);
}
