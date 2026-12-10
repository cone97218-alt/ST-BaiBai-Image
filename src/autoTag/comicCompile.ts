import type { ComicPageV1, ComicTextV1 } from '@/autoTag/comicProtocol';

/** 文字怎么处理：draw = 交给 NAI 画进图；overlay = 阅读器叠字；none = 不要对白。 */
export type ComicTextMode = 'draw' | 'overlay' | 'none';

export interface CompiledComicCharacter {
  positive: string;
  negative: string;
  center: { x: number; y: number };
}

export interface CompiledComicPage {
  /** 拼好的 base_caption：整页 + 逐格描述；已分配角色的台词不再放这里。 */
  base: string;
  /** 一人一条，最多 6 条；台词按 speaker 追加到对应角色的 caption。 */
  characters: CompiledComicCharacter[];
}

function textOf(value: string | ComicTextV1): string {
  return typeof value === 'string' ? value.trim() : String(value?.text ?? '').trim();
}

function kindOf(value: string | ComicTextV1): NonNullable<ComicTextV1['kind']> {
  if (typeof value === 'string') return 'speech';
  return value.kind ?? 'speech';
}

function speakerOf(value: string | ComicTextV1): string {
  return typeof value === 'string' ? '' : String(value.speaker ?? '').trim();
}

function normalizeName(value: string): string {
  return value
    .trim()
    .replace(/^@/, '')
    .replace(/[（(].*?[）)]/g, '')
    .replace(/[\s:：]/g, '')
    .toLowerCase();
}

function bubblePart(kind: NonNullable<ComicTextV1['kind']>, lines: string[]): string {
  if (!lines.length) return '';
  const bubble = kind === 'thought' ? 'thought bubble' : 'speech bubble';
  return `${bubble}, Text: ${lines.join('\n')}`;
}

/**
 * v1 → NAI 的 base_caption / char_captions。
 *
 * 台词按 speaker 追加到对应角色的 caption 末尾：NAI 只有把文字放进角色槽，
 * 才会在角色旁边画成气泡；放进 base_caption 只会变成画面上一行独立文字。
 *
 * speaker 解析顺序：
 * 1. 精确匹配 id / name / ref（忽略大小写、@、括号备注）；
 * 2. 这一格只有一个 cast 时，直接归给这个角色（模型漏写 speaker 的常见情况）；
 * 3. 仍然对不上，才是旁白/拟音/说不清归属，退回 base。
 */
export function compileComicV1(
  page: ComicPageV1,
  options: { textMode?: ComicTextMode } = {},
): CompiledComicPage {
  const textMode = options.textMode ?? 'draw';
  const lines: string[] = [];
  const base = String(page.page?.base ?? '').trim();
  if (base) lines.push(base);

  const characters: CompiledComicCharacter[] = [];
  const byId = new Map<string, CompiledComicCharacter>();
  const aliases = new Map<string, string>();

  for (const character of (Array.isArray(page.characters) ? page.characters : []).slice(0, 6)) {
    const positive = String(character?.positive ?? '').trim();
    if (!positive) continue;
    const id = String(character?.id ?? '').trim();
    const name = String(character?.name ?? '').trim();
    const ref = String(character?.ref ?? '').trim();
    const key = id || name || ref;
    if (!key) continue;
    const center =
      character.center &&
      Number.isFinite(character.center.x) &&
      Number.isFinite(character.center.y)
        ? { x: character.center.x, y: character.center.y }
        : { x: 0.5, y: 0.5 };
    const compiled: CompiledComicCharacter = {
      positive,
      negative: String(character.negative ?? '').trim(),
      center,
    };
    characters.push(compiled);
    byId.set(key, compiled);
    for (const alias of [id, name, ref]) {
      const normalized = normalizeName(alias);
      if (normalized && !aliases.has(normalized)) aliases.set(normalized, key);
    }
  }

  const resolveSpeaker = (raw: string, cast: string[]): string => {
    const normalized = normalizeName(raw);
    if (normalized && aliases.has(normalized)) return aliases.get(normalized)!;
    const castIds = cast
      .map(value => normalizeName(value))
      .filter(Boolean)
      .map(value => aliases.get(value) ?? '')
      .filter(Boolean);
    const uniqueCast = [...new Set(castIds)];
    // 这一格只有一个人，模型漏写 speaker 时直接归给他，避免退成画面上的裸文字。
    if (uniqueCast.length === 1) return uniqueCast[0];
    return '';
  };

  const speech = new Map<string, string[]>();
  const thought = new Map<string, string[]>();
  const push = (map: Map<string, string[]>, id: string, text: string) => {
    const list = map.get(id);
    if (list) list.push(text);
    else map.set(id, [text]);
  };

  if (textMode === 'draw') {
    const pageTexts = Array.isArray(page.page?.texts) ? page.page.texts : [];
    const pagePlain = pageTexts.map(textOf).filter(Boolean);
    if (pagePlain.length) {
      // 不写 `page text:` / `Text:` 这种标签：NAI 会把标签本身当字画进图。
      lines.push(pagePlain.join('\n'));
    }
  }

  const panels = Array.isArray(page.panels) ? page.panels : [];
  panels.forEach((panel) => {
    const description = String(panel?.description ?? '').trim();
    const fallback: string[] = [];
    const cast = Array.isArray(panel?.cast) ? panel.cast.map(value => String(value ?? '')) : [];

    if (textMode === 'draw') {
      for (const item of Array.isArray(panel.texts) ? panel.texts : []) {
        const text = textOf(item);
        if (!text) continue;
        const kind = kindOf(item);
        if (kind !== 'speech' && kind !== 'thought') {
          fallback.push(text);
          continue;
        }
        const speaker = resolveSpeaker(speakerOf(item), cast);
        if (speaker && byId.has(speaker)) {
          push(kind === 'thought' ? thought : speech, speaker, text);
        } else {
          fallback.push(text);
        }
      }
    }

    if (!description && !fallback.length) return;
    // 不写 `panel 1:`：NAI 会把 panel 编号当台词写进画面。
    lines.push([description, ...fallback].filter(Boolean).join('\n'));
  });

  for (const [id, compiled] of byId) {
    const parts = [
      bubblePart('speech', speech.get(id) ?? []),
      bubblePart('thought', thought.get(id) ?? []),
    ].filter(Boolean);
    if (parts.length) compiled.positive = `${compiled.positive}, ${parts.join(', ')}`;
  }

  return { base: lines.join('\n'), characters };
}
