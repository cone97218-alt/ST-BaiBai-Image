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

function bubblePart(kind: NonNullable<ComicTextV1['kind']>, lines: string[]): string {
  if (!lines.length) return '';
  const bubble = kind === 'thought' ? 'thought bubble' : 'speech bubble';
  return `${bubble}, Text: ${lines.join('\n')}`;
}

/**
 * v1 → NAI 的 base_caption / char_captions。
 *
 * 台词按 speaker 追加到对应角色的 caption 末尾：NAI 只有把文字放进角色槽，
 * 才会在角色旁边画成气泡；放进 base_caption 只会变成画面上一行独立文字，
 * 连 `Text (C1):` 这种标签也会被当成字画出来。
 *
 * 找不到 speaker 的台词（纯旁白、拟音、说话人缺失）退回对应格子的 base 行，
 * 只写 `Text: 原句`，不加类型标签。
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
  for (const character of (Array.isArray(page.characters) ? page.characters : []).slice(0, 6)) {
    const positive = String(character?.positive ?? '').trim();
    if (!positive) continue;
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
    byId.set(String(character.id ?? '').trim(), compiled);
  }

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
      lines.push(`page text: ${pagePlain.map(text => `Text: ${text}`).join('; ')}`);
    }
  }

  const panels = Array.isArray(page.panels) ? page.panels : [];
  panels.forEach((panel, index) => {
    const description = String(panel?.description ?? '').trim();
    const fallback: string[] = [];

    if (textMode === 'draw') {
      for (const item of Array.isArray(panel.texts) ? panel.texts : []) {
        const text = textOf(item);
        if (!text) continue;
        const kind = kindOf(item);
        const speaker = speakerOf(item);
        if (speaker && byId.has(speaker) && (kind === 'speech' || kind === 'thought')) {
          push(kind === 'thought' ? thought : speech, speaker, text);
        } else {
          fallback.push(`Text: ${text}`);
        }
      }
    }

    if (!description && !fallback.length) return;
    let line = description ? `panel ${index + 1}: ${description}` : `panel ${index + 1}:`;
    if (fallback.length) line += `, ${fallback.join('; ')}`;
    lines.push(line);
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
