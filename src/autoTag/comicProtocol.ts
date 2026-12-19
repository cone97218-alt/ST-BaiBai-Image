import type { TargetSegment } from '@/autoTag/clean';
import { parseChanges, type ImageCharacterPrompt, type ImageInsertion, type ImagePlan } from '@/autoTag/protocol';
import { normalizeOrientation, type Orientation } from '@/backends/size';

export interface ComicPageBase {
  base: string;
  non_character?: string;
  position?: string;
  Text?: string;
  text?: string;
}

export interface ComicPanelCharacter {
  character_id: string;
  name?: string;
  positive: string;
  negative?: string;
  Text?: string;
  text?: string;
  center?: { x: number; y: number };
}

export interface ComicPanel {
  id: string;
  description?: string;
  non_character?: string;
  Text?: string;
  text?: string;
  characters: ComicPanelCharacter[];
}

export interface ComicPageData {
  format: 'nai5-comic';
  page: ComicPageBase;
  panels: ComicPanel[];
}

function extractJsonArrayAfterKey(raw: string, key: string): string | null {
  const keyRe = new RegExp(`"${key}"\\s*:\\s*\\[`, 'g');
  const match = keyRe.exec(raw);
  if (!match) return null;
  const start = match.index + match[0].length - 1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return raw.slice(start, i + 1);
    }
  }
  return null;
}
function cleanMarkdownFences(text: string): string {
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return match ? match[1].trim() : text.trim();
}

function collectComicObjects(val: unknown, out: ComicPageData[]): void {
  if (isComicPageData(val)) {
    out.push(val);
    return;
  }
  if (Array.isArray(val)) {
    for (const item of val) collectComicObjects(item, out);
    return;
  }
  if (val && typeof val === 'object') {
    const pages = (val as { pages?: unknown }).pages;
    if (Array.isArray(pages)) {
      for (const item of pages) collectComicObjects(item, out);
    }
  }
}

function parseJsonWithRepair(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    const noTrailingCommas = raw.replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(noTrailingCommas);
  }
}

/** 扫描文本中顶层平衡 `{...}` JSON 对象，兼容多个对象连写、缺闭合标签等情况 */
function extractBalancedJsonObjects(text: string): string[] {
  const out: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          out.push(text.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }
  return out;
}

function parseComicFragment(fragment: string): ComicPageData[] {
  const cleaned = cleanMarkdownFences(fragment);
  if (!cleaned) return [];
  const out: ComicPageData[] = [];
  try {
    collectComicObjects(parseJsonWithRepair(cleaned), out);
    if (out.length > 0) return out;
  } catch {
    // 可能是多个 JSON 对象连写在一个块内，继续用平衡括号扫描
  }
  for (const objStr of extractBalancedJsonObjects(cleaned)) {
    if (!objStr.includes('nai5-comic')) continue;
    try {
      collectComicObjects(parseJsonWithRepair(objStr), out);
    } catch {
      // 忽略损坏片段，继续捞下一个
    }
  }
  return out;
}

/** 从一段文本中按优先级提取合法的 nai5-comic JSON 对象 */
function extractComicFromText(text: string): ComicPageData[] {
  const candidates: ComicPageData[] = [];

  // 1. 优先匹配 <image>...</image> 标签内部内容（支持单对象、数组、多对象连写及尾逗号容错）
  const imageTagRe = /<image>([\s\S]*?)<\/image>/gi;
  for (const m of text.matchAll(imageTagRe)) {
    candidates.push(...parseComicFragment(m[1]));
  }

  // 2. 去掉已处理过的 <image>...</image>，继续捞漏掉的 markdown 代码块或裸 JSON
  // （例如模型只在部分页写了 </image>、另一部分写在 ```json 或漏了闭合标签）
  let remainder = text.replace(imageTagRe, '\n');
  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  for (const m of remainder.matchAll(fenceRe)) {
    candidates.push(...parseComicFragment(m[1]));
  }
  remainder = remainder.replace(fenceRe, '\n');

  for (const objStr of extractBalancedJsonObjects(remainder)) {
    if (!objStr.includes('nai5-comic')) continue;
    try {
      collectComicObjects(parseJsonWithRepair(objStr), candidates);
    } catch {
      // ignore
    }
  }

  return candidates;
}

/** 从文本中找出所有合法的 nai5-comic JSON 对象：优先正文，找不到时再从 <think>/<thinking> 里兜底捞出 */
function extractComicJsonCandidates(raw: string): ComicPageData[] {
  const withoutThinking = raw.replace(/<think(?:ing)?\b[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
  const primary = extractComicFromText(withoutThinking);
  if (primary.length > 0) return primary;
  return withoutThinking !== raw.trim() ? extractComicFromText(raw) : [];
}

function safeString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value
      .map(v => (typeof v === 'string' ? v.trim() : typeof v === 'object' && v ? JSON.stringify(v) : String(v ?? '')))
      .filter(Boolean)
      .join(', ');
  }
  if (value && typeof value === 'object') {
    return Object.values(value)
      .map(v => (typeof v === 'string' ? v.trim() : ''))
      .filter(Boolean)
      .join(', ');
  }
  return '';
}

function isComicPageData(val: unknown): val is ComicPageData {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const o = val as Record<string, unknown>;
  if (o.format !== 'nai5-comic') return false;
  if (!o.page || typeof o.page !== 'object') return false;
  const page = o.page as Record<string, unknown>;
  const base = safeString(page.base);
  if (!base) return false;
  return Array.isArray(o.panels);
}

/**
 * 将多页漫画映射到正文的段落位置。
 * 若模型指定了有效 P 编号则优先遵从；未指定时均匀分布于可选段落，最后一页保证落于末段。
 */
function resolvePagePosition(
  pagePosition: unknown,
  pageIndex: number,
  totalPages: number,
  segments: TargetSegment[],
): { position: string; sourceLine: number } {
  const fallback = segments[segments.length - 1] ?? { id: 'P1', sourceLine: 0 };
  let posStr = '';
  if (typeof pagePosition === 'string') {
    posStr = pagePosition.trim().toUpperCase();
  } else if (typeof pagePosition === 'number' && Number.isFinite(pagePosition)) {
    posStr = `P${pagePosition}`;
  }
  if (posStr) {
    const matched = segments.find(s => s.id === posStr);
    if (matched) return { position: matched.id, sourceLine: matched.sourceLine };
  }

  if (segments.length === 0) {
    return { position: 'P1', sourceLine: 0 };
  }

  // 均匀分布：总页数为 totalPages，在 segments 长度中线性插值
  const segIndex = Math.min(
    segments.length - 1,
    Math.floor(((pageIndex + 1) / totalPages) * segments.length) - 1,
  );
  const target = segments[Math.max(0, segIndex)] ?? fallback;
  return { position: target.id, sourceLine: target.sourceLine };
}

/** 若模型把台词写成了独立的 "Text"/"text" JSON 键，把它拼回目标字段末尾的 `Text: ...` */
function appendSeparateTextField(base: string, extraText: unknown): string {
  const extra = safeString(extraText);
  if (!extra) return base;
  if (/(?:^|[\s,，])Text\s*[:：]/i.test(base)) return base;
  return base ? `${base} Text: ${extra}` : `Text: ${extra}`;
}

function normalizeComicPageTexts(pageData: ComicPageData): void {
  if (pageData.page) {
    const pageExtra = pageData.page.Text ?? pageData.page.text;
    if (pageExtra) {
      pageData.page.non_character = appendSeparateTextField(
        safeString(pageData.page.non_character),
        pageExtra,
      );
    }
  }
  if (!Array.isArray(pageData.panels)) return;
  for (const panel of pageData.panels) {
    if (!panel || typeof panel !== 'object') continue;
    const panelExtra = panel.Text ?? panel.text;
    if (panelExtra) {
      panel.non_character = appendSeparateTextField(safeString(panel.non_character), panelExtra);
    }
    if (!Array.isArray(panel.characters)) continue;
    for (const c of panel.characters) {
      if (!c || typeof c !== 'object') continue;
      const charExtra = c.Text ?? c.text;
      if (charExtra) {
        c.positive = appendSeparateTextField(safeString(c.positive), charExtra);
      }
    }
  }
}

/**
 * 从 panels 中提取所有出场人物转换为 ImageCharacterPrompt 列表
 */
function extractCharactersFromPanels(panels: ComicPanel[]): ImageCharacterPrompt[] {
  const characters: ImageCharacterPrompt[] = [];
  if (!Array.isArray(panels)) return characters;
  for (const panel of panels) {
    if (!panel || !Array.isArray(panel.characters)) continue;
    for (const c of panel.characters) {
      if (!c || typeof c !== 'object') continue;
      const name = safeString(c.name) || safeString(c.character_id) || 'Character';
      const tag = appendSeparateTextField(safeString(c.positive), c.Text ?? c.text);
      if (tag) {
        characters.push({
          name,
          tag,
          nl: '',
        });
      }
    }
  }
  return characters;
}

/**
 * 解析 LLM 输出的漫画页面规划与 JSON 数据
 */
export function parseComicPlan(
  raw: string,
  segments: TargetSegment[],
  minImages: number,
  maxImages: number,
): ImagePlan {
  const candidates = extractComicJsonCandidates(raw);
  if (!candidates.length) {
    throw new Error('AI 没有返回可解析的漫画页面数据（需包含 format: "nai5-comic" 的 JSON）');
  }

  const normalizedMax = Math.max(1, Math.floor(Number(maxImages)) || 1);
  const normalizedMin = Math.min(
    normalizedMax,
    Math.max(0, Math.floor(Number(minImages)) || 0),
  );

  const pages = candidates.slice(0, normalizedMax);
  if (pages.length < normalizedMin) {
    throw new Error(
      `AI 返回了 ${pages.length} 页漫画，少于设置的最少页数 ${normalizedMin}`,
    );
  }

  const images: ImageInsertion[] = [];

  for (let i = 0; i < pages.length; i++) {
    const pageData = pages[i];
    normalizeComicPageTexts(pageData);
    const { position, sourceLine } = resolvePagePosition(
      pageData.page.position,
      i,
      pages.length,
      segments,
    );

    const baseTag = safeString(pageData.page.base).replace(/[\r\n]+/g, ' ');
    const nonChar = safeString(pageData.page.non_character).replace(/[\r\n]+/g, ' ');
    const characters = extractCharactersFromPanels(pageData.panels);

    images.push({
      position,
      sourceLine,
      tag: baseTag,
      nl: nonChar,
      negative: '',
      characters,
      size: 'portrait',
      comic: pageData,
    });
  }

  const positions = new Map(segments.map(segment => [segment.id, segment.sourceLine]));
  let changes: ReturnType<typeof parseChanges> = [];
  for (const pageData of candidates) {
    if (Array.isArray((pageData as unknown as { changes?: unknown }).changes)) {
      changes = changes.concat(
        parseChanges((pageData as unknown as { changes: unknown }).changes, positions),
      );
    }
  }
  if (changes.length === 0) {
    try {
      const arrayLiteral = extractJsonArrayAfterKey(raw, 'changes');
      if (arrayLiteral) {
        const parsed = JSON.parse(arrayLiteral) as unknown;
        changes = parseChanges(parsed, positions);
      }
    } catch {
      // ignore
    }
  }

  return {
    images,
    changes,
  };
}
