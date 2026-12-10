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

function drawClause(value: string | ComicTextV1): string {
  if (typeof value === 'string') return `speech bubble with text: ${value.trim()}`;
  const kind =
    value.kind === 'thought'
      ? 'thought bubble'
      : value.kind === 'narration'
        ? 'narration box'
        : value.kind === 'sfx'
          ? 'sound effect text'
          : 'speech bubble';
  const side = value.side ? ` on the ${value.side}` : '';
  const layout =
    value.layout === 'vertical'
      ? ', vertical text'
      : value.layout === 'horizontal'
        ? ', horizontal text'
        : '';
  return `${kind}${side}${layout} with text: ${String(value.text ?? '').trim()}`;
}

/**
 * v1 → NAI 的 base_caption / char_captions。
 *
 * 关键口径：
 * - 逐格描述进 base，角色提示只放角色；
 * - box 默认不拼进 base（它只是阅读器的叠字备注，不限制分镜）；
 * - texts 只在 draw 模式拼进对应格；overlay/none 不发给 NAI。
 */
export function compileComicV1(
  page: ComicPageV1,
  options: { textMode?: ComicTextMode; includeBox?: boolean } = {},
): CompiledComicPage {
  const textMode = options.textMode ?? 'draw';
  const includeBox = options.includeBox === true;
  const lines: string[] = [];
  const base = String(page.page?.base ?? '').trim();
  if (base) lines.push(base);

  const pageTexts = Array.isArray(page.page?.texts) ? page.page.texts.filter(item => textOf(item)) : [];
  if (textMode === 'draw' && pageTexts.length) {
    lines.push(`page text: ${pageTexts.map(drawClause).join('; ')}`);
  }

  const panels = Array.isArray(page.panels) ? page.panels : [];
  panels.forEach((panel, index) => {
    const description = String(panel?.description ?? '').trim();
    if (!description) return;
    const box = includeBox && typeof panel.box === 'string' && panel.box.trim() ? ` (${panel.box.trim()})` : '';
    let line = `panel ${index + 1}${box}: ${description}`;
    if (textMode === 'draw') {
      const clauses = (Array.isArray(panel.texts) ? panel.texts : [])
        .filter(item => textOf(item))
        .map(drawClause);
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
