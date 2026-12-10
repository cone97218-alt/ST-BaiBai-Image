import type { ComicPageV1, ComicTextV1 } from '@/autoTag/comicProtocol';

/** 文字怎么处理：draw = 交给 NAI 画进图；overlay = 阅读器叠字；none = 不要对白。 */
export type ComicTextMode = 'draw' | 'overlay' | 'none';

export interface CompiledComicCharacter {
  positive: string;
  negative: string;
  center: { x: number; y: number };
}

export interface CompiledComicPage {
  /** 拼好的 base_caption：整页 + 逐格描述。 */
  base: string;
  /** 一人一条，最多 6 条。 */
  characters: CompiledComicCharacter[];
}

function textOf(value: string | ComicTextV1): string {
  return typeof value === 'string' ? value.trim() : String(value?.text ?? '').trim();
}

/**
 * 把一条台词翻成纯文字：类型前缀 + 说话人 + 原句。
 *
 * 不再生成 `speech bubble` / `on the right` / `vertical text` 这类子句：
 * NAI 看到气泡指令会先把气泡位置空出来，中文又写不出来，那块就成了空白。
 * 台词本身仍从 v1 的 texts 读取；这里只是把它翻成纯文字前缀，不改预设的 texts 写法。
 */
function textClause(value: string | ComicTextV1): string {
  const text = textOf(value);
  if (!text) return '';
  const kind = typeof value === 'string' ? 'speech' : (value.kind ?? 'speech');
  const label =
    kind === 'thought'
      ? 'Thought'
      : kind === 'narration'
        ? 'Narration'
        : kind === 'sfx'
          ? 'SFX'
          : 'Text';
  const speaker =
    typeof value === 'string' ? '' : String(value.speaker ?? '').trim();
  return `${label}${speaker ? ` (${speaker})` : ''}: ${text}`;
}

/**
 * v1 → NAI 的 base_caption / char_captions。
 *
 * 关键口径：
 * - 逐格描述进 base，角色提示只放角色；
 * - 不拼 box / 方位 / 横竖 / 气泡类型，只保留原句；
 * - texts 只在 draw 模式拼进对应格；overlay/none 不发给 NAI。
 */
export function compileComicV1(
  page: ComicPageV1,
  options: { textMode?: ComicTextMode } = {},
): CompiledComicPage {
  const textMode = options.textMode ?? 'draw';
  const lines: string[] = [];
  const base = String(page.page?.base ?? '').trim();
  if (base) lines.push(base);

  const pageTexts = Array.isArray(page.page?.texts) ? page.page.texts.filter(item => textOf(item)) : [];
  if (textMode === 'draw' && pageTexts.length) {
    lines.push(`page text: ${pageTexts.map(textClause).join('; ')}`);
  }

  const panels = Array.isArray(page.panels) ? page.panels : [];
  panels.forEach((panel, index) => {
    const description = String(panel?.description ?? '').trim();
    if (!description) return;
    let line = `panel ${index + 1}: ${description}`;
    if (textMode === 'draw') {
      const clauses = (Array.isArray(panel.texts) ? panel.texts : [])
        .filter(item => textOf(item))
        .map(textClause);
      if (clauses.length) line += `, ${clauses.join('; ')}`;
    }
    lines.push(line);
  });

  const characters: CompiledComicCharacter[] = [];
  for (const character of (Array.isArray(page.characters) ? page.characters : []).slice(0, 6)) {
    const positive = String(character?.positive ?? '').trim();
    if (!positive) continue;
    const center =
      character.center &&
      Number.isFinite(character.center.x) &&
      Number.isFinite(character.center.y)
        ? { x: character.center.x, y: character.center.y }
        : { x: 0.5, y: 0.5 };
    characters.push({
      positive,
      negative: String(character.negative ?? '').trim(),
      center,
    });
  }

  return { base: lines.join('\n'), characters };
}
