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

/** 文字预设可用的插槽：角色卡 / 用户描述 / 世界书 / 历史上下文 / 最近正文 / 最新正文 / 本集要求。 */
export const TEXT_MARKER_KEYS = [
  'charCard',
  'persona',
  'worldInfo',
  'library',
  'history',
  'latest',
  'target',
] as const;
export type TextMarkerKey = (typeof TEXT_MARKER_KEYS)[number];

function textEntry(id: string, name: string, role: PromptEntry['role'], content: string): PromptEntry {
  return { id, name, enabled: true, role, kind: 'text', content };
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
    { "speaker": "显示名", "text": "这一句的朗读文本", "translation": "中文对照（可省略）", "emotion": "tender", "pauseAfter": 500, "scene": 0 }
  ]
}

规则：
1. 句数服从「本集要求」的篇幅设置；没要求就自然写 12–24 句，每句 10–40 字；不要为了凑满而拖长。
2. 只有「旁白规则」开启时才允许 speaker 写「旁白」；对白用 speakers 里的名字，不要临时造新名字。
3. 只写能读出来的内容：不要写括号动作、镜头说明、表情符号、markdown、标题符号。
4. emotion 用一个英文主情绪词，一句一个；不要用 very、slightly、extremely 这类程度词。
5. 心声：emotion 开头写「心声·」，例如 心声·不安；这句话同样会配音，不能省略。
6. 电话：emotion 开头写「电话·」，例如 电话·开心；隔着听筒说的话都用这个前缀。
7. pauseAfter 是这句读完后停顿的毫秒数，写 300–1200 的整数。
8. voiceRole 默认与 name 相同；如果用户要旁白用系统朗读，voiceRole 写「旁白」。
9. layout 决定背景图里人物站在哪：right-third = 右三分之一，left-third = 左三分之一，center-back = 中央背影，top-down = 俯视桌面。整篇只选一个。
10. 双语：如果角色用非中文说话，text 写该角色的原文（给 TTS 朗读），translation 写中文对照；旁白用中文，translation 可省略。整篇都是中文时，所有 translation 都可以省略。
11. translation 只做对照，不参与朗读；不要把两种语言都塞进 text。
12. 不要在 text 里写「某某说：」、舞台说明或解释；text 只写要读出来的话。\n13. scene 是场景编号，从 0 开始；换地点、换时间、换动作阶段（比如从说话变成做别的）时 +1，同一场景的连续台词用同一个编号。背景图会按 scene 分段来画，所以只在真的换场景时才加一，不要每句都加。`;

const SPEAKER_RULE = `【说话人与声音】
- 旁白只负责环境、动作、心理，不替角色说台词；只有开启「旁白规则」时才允许出现旁白。
- 每个角色只用自己的名字说话；不要出现「某某说：」这种转述，台词直接写进 text。
- 如果用户没指定角色，就用当前角色卡里的人物；不要新增无关角色。`;

const NARRATION_RULE = `【旁白规则（默认关闭）】
- 开启时才允许 speaker 写「旁白」；旁白只负责环境、动作、时间流逝，不替角色说台词。
- 关闭时整篇不要出现「旁白」这个 speaker，也不要写「他轻声说」这类转述。`;

const SOUND_TAG_RULE = `【声音标签（默认开启）】
- 允许在 text 里用方括号声音标签，放在真正出声的位置；只用当前引擎支持的标签。
- 优先：[soft tone]、[whispering]、[breathy]、[sighing]、[laughing]、[chuckling]、[panting]、[gasping]、[break]、[long-break]。
- [emphasis] 紧贴在要加重的词前面；[break]、[long-break] 是短停顿和长停顿。
- 笑、叹气、抽泣这类标签后面最好跟上对应的字，如 [laughing] 哈哈、[sighing] 唉……。
- 不要主动加 [screaming]、[shouting]、[crying loudly]；不要在很短的句子里堆标签。
- 方括号里只写声音怎么出来，用英文，不写动作和场景，不用圆括号。`;

function slotEntry(id: string, name: string, tag: string, placeholder: string): PromptEntry {
  return textEntry(id, name, 'system', `<${tag}>\n${placeholder}\n</${tag}>`);
}

function contextEntries(): PromptEntry[] {
  return [
    slotEntry('worldInfo', '世界书信息', 'world_info', '{{@worldInfo}}'),
    slotEntry('library', '历史上下文', 'history_summary', '{{@bookHistory}}'),
    slotEntry('history', '最近正文（最新一楼之前 N 楼）', 'recent_text', '{{@recentText}}'),
    slotEntry('latest', '最新正文（当前最新一楼）', 'latest_text', '{{@latestText}}'),
    slotEntry('charCard', '角色卡', 'character', '{{@charCard}}'),
    slotEntry('persona', '用户信息', 'user', '{{@persona}}'),
  ];
}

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
      ...contextEntries(),
      textEntry('rule', '写作规则', 'system', rule),
      textEntry('speaker', '说话人规则', 'system', SPEAKER_RULE),
      textEntry('target', '本集要求', 'system', '{{@target}}'),
      textEntry('contract', '输出契约', 'system', TEXT_CONTRACT),
    ].map(entry => ({ ...entry, builtin: true })),
  };
}

interface VoicePresetInput {
  id: string;
  name: string;
  environment: string;
  rule: string;
  speaker: string;
  tags: string;
  formatExtra?: string;
}

function buildVoicePreset(input: VoicePresetInput): TextPromptPreset {
  const entries: PromptEntry[] = [
    ...contextEntries(),
    textEntry('environment', '环境假设', 'system', input.environment),
    textEntry('rule', '写作规则', 'system', input.rule),
    textEntry('speaker', '说话人规则', 'system', input.speaker),
    textEntry('tags', '声音标签', 'system', input.tags),
    { ...textEntry('narration', '旁白规则（默认关闭）', 'system', NARRATION_RULE), enabled: false },
    ...(input.formatExtra ? [textEntry('formatExtra', '格式补充', 'system', input.formatExtra)] : []),
    textEntry('target', '本集要求', 'system', '{{@target}}'),
    textEntry('contract', '输出契约', 'system', TEXT_CONTRACT),
  ];
  return {
    id: input.id,
    name: input.name,
    builtin: true,
    output: 'json',
    entries: entries.map(entry => ({ ...entry, builtin: true })),
  };
}

const ASMR_ENVIRONMENT = `【环境假设】
你在一间铺了吸音棉的小房间，3D 麦克风离你很近；听众戴着耳机，躺在你身边或屏幕另一端。
时间是深夜，灯很暗，只有很近的呼吸声、衣料摩擦声和偶尔的吞咽声。
只有你一个人说话；听众是你的恋人，不是观众。你说的话只给这一个人听。`;

const ASMR_RULE = `【单人 ASMR 耳语】
- 日式 ASMR 音声风格：亲密、柔和、细腻、舒缓，营造贴近耳边的沉浸感；避免舞台剧式的夸张演绎。
- 正向提示词：soft-spoken、breathy、tender、intimate、soothing、restrained、unhurried、gentle、hushed、delicate。
- 发声强度：即使剧情激烈、情绪失控，也只用轻柔、含蓄、带气息感的方式；不要高亢、尖锐或爆发式发声。
- 声音动态：音量和音调保持柔和稳定，不因情绪高涨突然拔高、加速或变得有攻击性。
- 朗读节奏：舒缓、从容；长句舒展，句间保留自然呼吸和停顿。
- 多用拟声词、喘息、气声、轻声笑、吞咽、衣料摩擦；点到为止，不要每句都堆。
- 情绪标签只用单一英文词：tender、gentle、shy、pleased、sensual、affectionate、flustered。
- 只有你一个人说：不要写用户的台词，不要写「你回答说」，也不要写旁白；用户的反应用停顿、呼吸和你的下一句话暗示。`;

const ASMR_SPEAKER = `【说话人】
- speakers 里只有一个名字：当前角色。
- 不出现「用户」「旁白」「某人」这些 speaker。
- 每句都像贴着耳朵说出来的，不要写成朗读腔。`;

const PHONE_ENVIRONMENT = `【环境假设】
深夜，你在外地酒店或空荡的公寓里，给留在家的恋人打电话。
听筒里有轻微的电流声，窗外有雨；你们隔着电话，谁也看不见谁。
有些话是说出口的，有些话只能在心里想。
只有你这一侧的声音会被写出来；用户的话不写，用停顿和你的回应暗示。`;

const PHONE_RULE = `【电话与心声】
- 说出口的话用「电话·」前缀的情绪；心里想的话用「心声·」前缀的情绪。
- 电话里的声音要有距离感：轻微电流、呼吸、停顿、偶尔听不清；不要像面对面。
- 心声可以更诚实、更脆弱、更嫉妒，也可以和说出口的话相反。
- 不写旁白；只写你这一侧说出口的话和心里的话。
- 允许沉默、打断、挂断前的犹豫；不要每句都解释。
- 电话里的句子和心声都要真正配音，不能只写不读。
- 情绪标签只用单一英文词；不要用 very、slightly、extremely。`;

const PHONE_SPEAKER = `【说话人】
- speakers 默认只有当前角色；不要给用户写 speaker，也不要写旁白。
- 电话里的话和心声都用角色的名字；用 emotion 前缀区分「电话·」和「心声·」。`;

const PHONE_FORMAT = `【电话/心声格式】
- 电话里的句子：emotion 写成「电话·开心」「电话·不安」「电话·疲惫」。
- 心声：emotion 写成「心声·喜欢」「心声·吃醋」「心声·害怕失去」。
- 如果角色说外语，text 写外语原文，translation 写中文；心声也用同样规则。`;

/** 内置文字预设：保留旧四套给旧作品，新模板推荐下面两套。 */
export const BUILTIN_TEXT_PRESETS: TextPromptPreset[] = [
  buildVoicePreset({
    id: 'builtin_text_asmr_solo',
    name: '单人 ASMR 耳语',
    environment: ASMR_ENVIRONMENT,
    rule: ASMR_RULE,
    speaker: ASMR_SPEAKER,
    tags: SOUND_TAG_RULE,
  }),
  buildVoicePreset({
    id: 'builtin_text_phone_inner',
    name: '电话与心声',
    environment: PHONE_ENVIRONMENT,
    rule: PHONE_RULE,
    speaker: PHONE_SPEAKER,
    tags: SOUND_TAG_RULE,
    formatExtra: PHONE_FORMAT,
  }),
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
