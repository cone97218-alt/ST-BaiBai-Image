import {
  clonePromptEntries,
  normalizePromptEntry,
  type PromptEntry,
} from './promptPresets';

/**
 * 「文字预设」：与图片提示词预设共用同一套 PromptEntry 数据模型，
 * 但输出的是可朗读的短篇文稿，不是图片 tag。
 *
 * 为什么单独一份列表：
 * - 图片预设要绑 backend / mode（NAI / ComfyUI、单图 / 漫画），文字预设不需要；
 * - 两者的内置默认、激活项、公共接口都不同，混在一个列表里只会让每处判断都多一层。
 *
 * 条目类型完全复用 promptPresets.ts：text / marker / variant 都能用。
 * 文字预设可用的插槽见 TEXT_MARKER_KEYS。
 */

export interface TextPromptPreset {
  id: string;
  name: string;
  /** 官方内置：可改内容、可克隆，但不可删除。 */
  builtin?: boolean;
  /** 期望输出：json = 结构化文稿；text = 纯文本。 */
  output: 'json' | 'text';
  entries: PromptEntry[];
}

/** 文字预设可用的插槽：角色卡 / 用户描述 / 世界书 / 历史上下文 / 最近正文 / 本级要求。 */
export const TEXT_MARKER_KEYS = [
  'charCard',
  'persona',
  'worldInfo',
  'library',
  'history',
  'target',
] as const;
export type TextMarkerKey = (typeof TEXT_MARKER_KEYS)[number];

function textEntry(id: string, name: string, role: PromptEntry['role'], content: string): PromptEntry {
  return { id, name, enabled: true, role, kind: 'text', content };
}

function markerEntry(id: string, name: string, markerKey: TextMarkerKey): PromptEntry {
  return { id, name, enabled: true, role: 'system', kind: 'marker', markerKey };
}

/** 所有文字预设共享的输出契约。单独放一份，改格式只改这里。 */
const TEXT_CONTRACT = `【输出格式｜必须严格遵守】
只输出一个 JSON 对象，不要 markdown 代码块，不要解释，不要在 JSON 前后写任何字。
结构：
{
  "title": "标题（不超过 12 字）",
  "summary": "一句话梗概（不超过 40 字）",
  "layout": "right-third | left-third | center-back | top-down",
  "speakers": [
    { "name": "显示名", "voiceRole": "小手机角色 App 里的名字" }
  ],
  "lines": [
    { "speaker": "显示名", "text": "这一句的朗读文本", "emotion": "平静", "pauseAfter": 500 }
  ]
}

规则：
1. lines 写 8–20 句，每句 10–40 字；太长就拆成几句，不要写成一整段。
2. 旁白的 speaker 固定写「旁白」；对白用 speakers 里的名字，不要临时造新名字。
3. 只写能读出来的内容：不要写括号动作、镜头说明、表情符号、markdown、标题符号。
4. emotion 用这些词之一：平静 / 温柔 / 低语 / 紧张 / 害怕 / 悲伤 / 愤怒 / 惊讶 / 兴奋 / 疲惫。
5. pauseAfter 是这句读完后停顿的毫秒数，写 300–1200 的整数。
6. voiceRole 默认与 name 相同；如果用户要旁白用系统朗读，voiceRole 写「旁白」。
7. layout 决定背景图里人物站在哪：right-third = 右三分之一，left-third = 左三分之一，center-back = 中央背影，top-down = 俯视桌面。整篇只选一个。
8. 不要写剧情梗概、人物小传、创作说明；这些不是要读的正文。
9. 双语：如果角色用非中文说话，text 写该角色的原文（给 TTS 朗读），translation 写中文对照；旁白用中文，translation 可省略。整篇都是中文时，所有 translation 都可以省略。
10. translation 只做对照，不参与朗读；不要把两种语言都塞进 text。`;

const SPEAKER_RULE = `【说话人与声音】
- 旁白只负责环境、动作、心理，不替角色说台词。
- 每个角色只用自己的名字说话；不要出现「某某说：」这种转述，台词直接写进 text。
- 如果用户没指定角色，就用当前角色卡里的人物；不要新增无关角色。`;

function buildTextPreset(
  id: string,
  name: string,
  rule: string,
  output: 'json' | 'text' = 'json',
): TextPromptPreset {
  return {
    id,
    name,
    builtin: true,
    output,
    entries: [
      textEntry('rule', '写作规则', 'system', rule),
      textEntry('speaker', '说话人规则', 'system', SPEAKER_RULE),
      textEntry('contract', '输出契约', 'system', TEXT_CONTRACT),
      markerEntry('charCard', '角色卡设定', 'charCard'),
      markerEntry('persona', '用户角色描述', 'persona'),
      markerEntry('worldInfo', '世界书', 'worldInfo'),
      markerEntry('library', '历史上下文', 'library'),
      markerEntry('history', '最近正文', 'history'),
      markerEntry('target', '本级要求', 'target'),
    ].map(entry => ({ ...entry, builtin: true })),
  };
}

/** 内置文字预设：四种最常用的「想听一段」场景。 */
export const BUILTIN_TEXT_PRESETS: TextPromptPreset[] = [
  buildTextPreset(
    'builtin_text_radio',
    '深夜电台',
    `你是深夜电台的编剧兼主播，语气温柔、克制、带一点疲惫。
写一段 6–10 分钟的电台独白或来电对话：先给一个具体的深夜场景（时间、天气、地点、一件小事），再让人物开口。
不要煽情金句，不要总结人生道理；让情绪藏在动作和停顿里。
如果用户指定了角色，就让这个角色作为来电者或主播出现。`,
  ),
  buildTextPreset(
    'builtin_text_bedtime',
    '睡前故事',
    `你是哄睡的讲述者，语速慢、句子短、声音低。
写一个 8–15 分钟的睡前故事：场景安静、冲突轻、结尾落在安全感和困意上。
多用可感知的细节（被子的重量、雨声、远处的车灯），少用抽象形容词。
不要突然的惊吓、不要悬疑反转；可以有一点点小冒险，但必须温柔收尾。`,
  ),
  buildTextPreset(
    'builtin_text_dialogue',
    '双人对话',
    `你是双人广播剧的编剧。写一段 6–12 分钟的双人对话，场景限定在一个具体地点（便利店、末班车、楼道、厨房）。
两个人各有自己的说话节奏：一个多说短句，一个多说长句；不要写成两个人用同一种语气。
对话要有来有回，允许沉默、答非所问、重复对方的话；不要每句都推进剧情。
旁白只在开头、转场和结尾出现，每次不超过两句。`,
  ),
  buildTextPreset(
    'builtin_text_monologue',
    '第一人称独白',
    `你是第一人称独白的作者。写一段 6–10 分钟的独白，说话人就是「我」，正在做一件具体的小事（洗碗、等车、收拾行李、给植物浇水）。
独白里可以有回忆，但不要完整讲一个过去的故事；让回忆像碎片一样插进现在的动作里。
不要解释自己为什么难过；让读者从「我」注意到的东西里自己看出来。
旁白不使用；所有句子都由「我」说。`,
  ),
];

let textPresetSeq = 0;

export function newTextPromptPreset(name = '新建文字预设'): TextPromptPreset {
  textPresetSeq += 1;
  return {
    id: `text_preset_${Date.now()}_${textPresetSeq}`,
    name,
    output: 'json',
    entries: clonePromptEntries(BUILTIN_TEXT_PRESETS[0].entries),
  };
}

export function cloneTextPromptPreset(source: TextPromptPreset, newName?: string): TextPromptPreset {
  textPresetSeq += 1;
  return {
    id: `text_preset_${Date.now()}_${textPresetSeq}`,
    name: newName ?? `${source.name} 副本`,
    output: source.output,
    entries: clonePromptEntries(source.entries),
  };
}

export function isBuiltinTextPreset(id: string): boolean {
  return BUILTIN_TEXT_PRESETS.some(preset => preset.id === id);
}

/** 找当前生效的文字预设：激活项优先，其次用户自定义第一条，最后内置第一条。 */
export function resolveActiveTextPreset(
  presets: TextPromptPreset[],
  activePresetId?: string,
): TextPromptPreset {
  const all = [...presets, ...BUILTIN_TEXT_PRESETS];
  const active = activePresetId ? all.find(preset => preset.id === activePresetId) : undefined;
  if (active) return active;
  return presets[0] ?? BUILTIN_TEXT_PRESETS[0];
}

/** 设置回灌：只接受结构完整的条目，脏数据直接丢弃，不阻断启动。 */
export function normalizeTextPromptPresets(
  raw: unknown,
  activeId: unknown,
): { presets: TextPromptPreset[]; activePresetId: string } {
  const presets: TextPromptPreset[] = [];
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i += 1) {
      const item = raw[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const o = item as Record<string, unknown>;
      const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `text_preset_${Date.now()}_${i}`;
      const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : `文字预设 ${i + 1}`;
      const entries: PromptEntry[] = [];
      if (!Array.isArray(o.entries)) continue;
      for (let j = 0; j < o.entries.length; j += 1) {
        const entry = normalizePromptEntry(o.entries[j], j);
        if (!entry) continue;
        // 旧版文字预设把这次需求叫 request；0.6.1 起统一叫 target（目标正文）。
        if (entry.kind === 'marker' && entry.markerKey === 'request') entry.markerKey = 'target';
        entries.push(entry);
      }
      presets.push({
        id,
        name,
        builtin: o.builtin === true || isBuiltinTextPreset(id),
        output: o.output === 'text' ? 'text' : 'json',
        entries,
      });
    }
  }
  const activePresetId = typeof activeId === 'string' ? activeId.trim() : '';
  return { presets, activePresetId };
}
