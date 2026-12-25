import type { Orientation } from '@/backends/size';
import type { GenerationMeta } from '@/generationMeta';
import type { BackendId } from '@/state/settings';
import type { CharTagField } from '@/state/charTags';

/**
 * 柏宝绘公开接口的数据结构(DTO)。**第三方插件的契约面。**
 *
 * 纪律(与柏宝书 src/public/types.ts 同款,第三方作者学一套就够):
 * - apiVersion 独立于 pluginVersion:前者是**本文件这些结构**的版本,插件版本天天涨,
 *   它不涨。第三方按 apiVersion 判兼容,不该去解析 pluginVersion 的语义。
 * - 只增不改不删:加可选字段是安全的;改字段含义 / 删字段一律要升 apiVersion。
 *   因此本文件刻意**不暴露**内部类型的全部字段——暴露出去就再也收不回来了
 *   (例:CharTagEntry.history 有 50 条变更记录,第三方拿它没用,先不给)。
 * - 一律是**普通可克隆对象**:不含函数、不含 Vue reactive 代理、不含 class 实例。
 *   跨插件 bundle 边界 instanceof 一律失效,故错误也走 code 字段而非自定义 Error 子类。
 */

export const PUBLIC_API_VERSION = 1 as const;

export interface PublicCapabilities {
  /** globalThis.STBaiBaiImage 可用。 */
  globalApi: true;
  /** 能读角色库(getCharacters)。 */
  characterLibrary: true;
  /** 能调生图(generate)。 */
  generate: true;
  /** 生成的图能落盘进柏宝绘图库(generate 的 save 选项)。 */
  saveToGallery: true;
  /** ready/changed 事件可用。 */
  events: true;
  /** 能列图库目录与文件(listGallery)。 */
  gallery: true;
  /** 能读某张图的侧写时间/提示词(getImageMeta)。 */
  imageMeta: true;
  /** 能删除 user/images 下的图(连同侧写)。 */
  deleteImage: true;
  /** 能按柏宝绘的口径解析 tag 原文(parsePrompt)。 */
  parsePrompt: true;
  /** 能列提示词预设与画师串，并按“预设 + 画师串”一次性生成（画卷）。 */
  recipe: true;
  /** 能按图片侧写里的原提示词重画（只换画师串/种子，不重跑 tag）。 */
  regenerate: true;
  /** 能读「这一楼画过哪些漫画页」（listComicFloors / getComicFloor）。 */
  comicFloors: true;
  /** 能用文字预设生成可朗读文稿（listTextPresets / generateText）。 */
  textGen: true;
}

/** 一个角色的外貌字段。键与柏宝绘设置页的「角色库」逐项对应。 */
export type PublicCharacterFields = Record<CharTagField, string>;

export interface PublicCharacter {
  /** 角色名。**逐字原样**,不音译不规范化(生图 tag 与正文靠它对齐)。 */
  name: string;
  /**
   * 可直接用于生图的完整 tag 串。
   * 由 fields 按固定顺序(同人身份→性别→头发→眼睛→肤色→体型→标志特征→着装)拼成;
   * 老条目只有整串 raw 时即为 raw 本身。**推荐直接用这个**,别自己拼 fields。
   */
  tag: string;
  /** 分字段的外貌(要自己挑着用时才需要)。 */
  fields: PublicCharacterFields;
  /** 自然语言外貌描述(可空)。 */
  nl: string;
  /**
   * 这条档案从哪来:
   * - 'manual' 用户手写 / 手动编辑过
   * - 'ai'     AI 在剧情里建的档或改过
   * - 'book'   从柏宝书的角色记忆同步来
   */
  source: 'book' | 'manual' | 'ai';
  /**
   * 作用域:
   * - 'global' 全局角色库(跨聊天,只由用户手动维护,AI 改不动)
   * - 'chat'   本聊天的档案(手动基线 + AI 在楼层里的变更重放而来)
   */
  scope: 'global' | 'chat';
  /** 建档时那句「为什么长这样」(多为空串)。 */
  desc: string;
}

export interface GetCharactersOptions {
  /**
   * 取「第 floor 楼之前」的角色库快照(ST 零基 mesid,不含该楼)。
   *
   * 为什么会需要它:角色档案随剧情演进(AI 在某楼给角色换了发色),要为**历史某一楼**
   * 出图就得用那一楼当时的档案,拿当前库会把后来的变更也画进去。
   * 省略 = 当前(全部楼层重放完)的库。
   */
  floor?: number;
}

export interface PublicCharacterList {
  apiVersion: typeof PUBLIC_API_VERSION;
  pluginVersion: string;
  /** 角色库每次变更递增;拿它做缓存失效判断。 */
  revision: number;
  /** 快照对应的楼层(省略 floor 时为 null = 当前)。 */
  floor: number | null;
  characters: PublicCharacter[];
}

export interface PublicBackendStatus {
  apiVersion: typeof PUBLIC_API_VERSION;
  pluginVersion: string;
  /** 用户当前选的出图后端。 */
  backend: BackendId;
  /** 后端是否已配齐、能出图。false 时 generate 会抛 code='not_configured'。 */
  configured: boolean;
  /** NAI 为模型名;ComfyUI 为当前工作流预设名。**不含服务地址与 API Key。** */
  model: string;
  /**
   * 当前后端是否支持 characters(多角色提示)。
   * NAI 4.5/V5 为 true;**ComfyUI 恒为 false**——传了会被静默丢弃,
   * 故要画多角色时请先看这里,别等出图完才发现。
   */
  supportsCharacters: boolean;
  /** configured=false 时的人话原因(可直接展示给用户);已就绪为空串。 */
  reason: string;
}

/** 多角色提示里的一位(NAI 4.5/V5 的 Character Prompt)。 */
export interface PublicCharacterPrompt {
  /** 角色名,仅用于标识,不进提示词。 */
  name: string;
  /** 该角色的 tag(通常取 PublicCharacter.tag)。 */
  tag: string;
  /** 该角色的自然语言描述(可空)。 */
  nl?: string;
}

export interface GenerateRequest {
  /** 正向 danbooru 短 tag。**必填且不能为空**(空串抛 code='invalid_args')。 */
  prompt: string;
  /** 自然语言描述(可空)。 */
  nl?: string;
  /**
   * 本画面的动态负面(可空)。
   * 只对 ComfyUI 生效(填进工作流的 %negative_prompt%);NAI 的负面取用户渠道配置。
   */
  negative?: string;
  /**
   * 多角色提示。需 supportsCharacters 为 true 才会生效,
   * 结果里的 charactersApplied 会明说这次到底用上了没有。
   */
  characters?: PublicCharacterPrompt[];
  /** 画幅方向;缺省 'portrait'。具体像素取用户在渠道页配的横竖尺寸。 */
  size?: Orientation;
  /** 指定种子(正整数)。省略 = 按用户设置决定(NAI 面板固定种子,否则随机)。 */
  seed?: number;
  /**
   * 本次临时使用的绘画预设 id（旧称画师串，NAI 专用）。省略 = 用用户当前预设；
   * 空串 = 明确不用预设（沿用默认参数与渠道默认）。不会写回用户设置。
   * 切换时会连同该预设绑定的正/负面提示词、模型、采样参数与 Vibe 一起生效。
   */
  artistId?: string;
  /**
   * 落盘进柏宝绘图库,**默认 true**。
   *
   * true:图存进 user/images/柏宝绘_<character>/ 并写侧写 json,于是
   *       用户能在柏宝绘图库页里按角色分组看到它、连提示词一起。
   * false:只返回 dataUrl,不碰磁盘——适合「预览一下就丢」的用法。
   *
   * ⚠ 落盘**不写聊天记录**:图不会出现在任何楼层的正文里,也不占楼层卡片。
   *   图显示在哪里由你决定,这正是本接口存在的意义。
   */
  save?: boolean;
  /**
   * 落盘归到哪个角色名下(图库的分组名,即目录 柏宝绘_<character>)。
   * 省略 = 当前聊天的角色名。save=false 时无意义。
   */
  character?: string;
}

export interface GenerateOptions {
  /** 取消本次生成。取消时抛 code='aborted'。 */
  signal?: AbortSignal;
  /** 进度回调(可选)。任何一次回调抛错都只会被记进 console,不影响生成。 */
  onProgress?: (progress: PublicGenerateProgress) => void;
  /** 画卷专用：LLM 刚拆完分镜、还没出图时回调；可 await，先把章节骨架存下来。 */
  onPlan?: (plan: PublicRecipePlan) => void | Promise<void>;
  /** 画卷专用：每画完并落盘一页回调；可 await，确保这一页先写进画卷目录。 */
  onPage?: (page: PublicRecipePage, index: number, total: number) => void | Promise<void>;
}

export interface PublicGenerateProgress {
  /**
   * - 'queued'     在柏宝绘的 NAI 并发闸门里排队(等别的请求让出槽位)
   * - 'generating' 请求已发出,后端正在画
   * - 'queued-remote' 在 ComfyUI **服务端**队列里(ahead 为前面还有几个)
   * - 'retrying'   被限流了,正在退避重试(attempt/max)
   * - 'saving'     图已拿到,正在落盘
   * - 'tagging'    画卷：正在用预设让 AI 写 tag / 分镜
   */
  phase: 'queued' | 'generating' | 'queued-remote' | 'retrying' | 'saving' | 'tagging';
  /** phase='queued-remote' 时前面还有几个;未知为 null。 */
  ahead?: number | null;
  /** phase='retrying' 时的第几次/共几次。 */
  attempt?: number;
  max?: number;
  /** 画卷：当前画到第几页（1 起）；单图也为 1。 */
  page?: number;
  /** 画卷：本次一共几页。 */
  pages?: number;
}

export interface GenerateResult {
  apiVersion: typeof PUBLIC_API_VERSION;
  pluginVersion: string;
  /**
   * 图片的 data URL(形如 data:image/png;base64,…),可直接 <img src>。
   *
   * 刻意用 data URL 而不是 blob URL:blob 要配对 revokeObjectURL,
   * 忘了就泄漏、替你 revoke 又会让你的 <img> 突然变空白。data URL 没这些坑,
   * 代价是字符串比较大——用完别长期留在内存里。
   */
  dataUrl: string;
  /** 图片格式,如 'png' / 'jpg'。 */
  format: string;
  /**
   * 落盘后的 ST 静态路径(形如 /user/images/柏宝绘_小雪/bbi_….png),可直接 <img src>。
   * save=false 或落盘失败时为 null——**落盘失败不抛错**,图已经在 dataUrl 里了,
   * 不能因为存不进图库就让你连图都拿不到。
   */
  path: string | null;
  /** 本次实际使用的种子(随机时也给,想复现就把它填回 seed)。 */
  seed: number;
  /** 实际出图的后端。 */
  backend: BackendId;
  /**
   * characters 是否真的发给了后端。
   * 你传了 characters 但这里是 false = 被丢弃了(通常是用户在用 ComfyUI)。
   * 柏宝绘**刻意不降级把角色拼进 prompt**:那会画出多份躯干重叠的图。
   */
  charactersApplied: boolean;
}

/**
 * 出错时抛出的 Error 上挂的 code。**按 code 分支,别匹配 message 文案**
 * (message 是给人看的中文,会随版本改;也别用 instanceof,跨 bundle 一律失效)。
 */
export type PublicErrorCode =
  /** 用户取消(你传的 signal 触发了)。 */
  | 'aborted'
  /** 用户还没配好出图后端;reason 在 getBackendStatus() 里。 */
  | 'not_configured'
  /** 入参不合法(prompt 空、seed 不是数字之类)。 */
  | 'invalid_args'
  /** 被后端限流,且柏宝绘的自动退避重试已用尽。 */
  | 'rate_limited'
  /** 后端报错(网络不通、工作流有问题、API Key 失效……)。 */
  | 'backend_error';

/** 挂了 code 的 Error。用 `'code' in error` 判断,不要 instanceof。 */
export interface PublicError extends Error {
  code: PublicErrorCode;
}

export interface PublicChangeNotice {
  type: 'ready' | 'changed';
  apiVersion: typeof PUBLIC_API_VERSION;
  pluginVersion: string;
  revision: number;
  chatId: string | null;
  capabilities: PublicCapabilities;
}

export type PublicChangeListener = (notice: PublicChangeNotice) => void;

/** 图库里的一个文件。path 用于读侧写/删除；src 可直接给 <img>。 */
export interface PublicGalleryImage {
  /** 文件名，不含路径。 */
  file: string;
  /** `/user/images/<目录>/<文件>`（未编码，和 extra 里的指针一致）。 */
  path: string;
  /** 可直接放进 <img src> 的静态地址（目录/文件名逐段编码）。 */
  src: string;
}

/** 图库里的一个角色目录。 */
export interface PublicGalleryFolder {
  /** 目录名，如 `柏宝绘_小雪`。 */
  name: string;
  images: PublicGalleryImage[];
}

/** 某张图的侧写(sidecar)。老图可能没有侧写 → null。 */
export interface PublicImageMeta {
  /** tag 原文(含 `<bbi_image>` 壳);与楼层卡片同一份,不要自己拼展示文本。 */
  prompt: string | null;
  seed: number | null;
  createdAt: number | null;
  meta: GenerationMeta | null;
}

/** 按柏宝绘口径解析后的提示词。`text` 就是灯箱/图库应显示的纯文本。 */
export interface PublicParsedPrompt {
  tag: string;
  nl: string;
  negative: string;
  size: Orientation;
  text: string;
}

/* —— 画卷：预设 + 画师串的按需生成 —— */

/** 一套提示词预设的只读摘要。不给 entries 正文：第三方不需要改用户预设。 */
export interface PublicPromptPreset {
  id: string;
  name: string;
  backend: BackendId;
  /** single = 单图；comic = 漫画分镜页。 */
  mode: 'single' | 'comic';
}

export interface PublicPromptPresetImportEntry {
  id?: string;
  name: string;
  enabled?: boolean;
  role?: 'system' | 'user' | 'assistant';
  kind?: 'text' | 'marker';
  content?: string;
  markerKey?: 'charCard' | 'persona' | 'worldInfo' | 'library' | 'history' | 'target' | 'request';
}

export interface PublicPromptPresetImport {
  id: string;
  name: string;
  backend?: BackendId;
  mode?: 'single' | 'comic';
  entries: PublicPromptPresetImportEntry[];
}

/** 绘画预设（旧称画师串）的只读摘要。仅 NAI 有；ComfyUI 返回空数组。 */
export interface PublicArtistPreset {
  id: string;
  name: string;
  /** 画师串正文。 */
  prompt: string;
  /** 预览图路径（可能为空）。 */
  previewPath?: string;
}

/* —— 文字预设（留声稿）：给第三方生成可朗读短篇 —— */

/** 一套文字预设的只读摘要。不给 entries 正文：第三方用 getTextPreset 单独取。 */
export interface PublicTextPromptPreset {
  id: string;
  name: string;
  /** 官方内置；第三方只能选，不能改。 */
  builtin: boolean;
  /** 期望输出：json = 结构化文稿；text = 纯文本。 */
  output: 'json' | 'text';
  /** 是否是当前激活的文字预设。 */
  active?: boolean;
}

/** 文字预设的条目（与柏宝绘内部的 PromptEntry 同构，深拷贝出来）。 */
export interface PublicTextPromptEntry {
  id: string;
  name: string;
  enabled: boolean;
  role: 'system' | 'user' | 'assistant';
  kind: 'text' | 'marker' | 'variant';
  builtin?: boolean;
  content?: string;
  markerKey?: string;
  variantKey?: string;
  activeVariantId?: string;
  variants?: Array<{ id: string; label: string; content: string }>;
}

/** 带条目的文字预设详情；编辑时用这份。 */
export interface PublicTextPromptPresetDetail extends PublicTextPromptPreset {
  entries: PublicTextPromptEntry[];
}

/** 第三方临时覆盖 LLM 渠道（例如相册接入 ST-API 里的某条配置）。 */
export interface PublicCustomChannel {
  url: string;
  key?: string;
  model: string;
  name?: string;
}

export interface PublicGenerateTextRequest {
  /** 文字预设 id，必须是 listTextPresets() 返回的之一。 */
  presetId: string;
  /** 这次的临时需求。 */
  brief: string;
  /** 随机种子，写进任务块，方便复现。缺省 0。 */
  seed?: number;
  /** 期望句数；0/缺省 = 不限制。 */
  lineCount?: number;
  /** 上下文开关；缺省全开。 */
  context?: {
    recentFloors?: number;
    anchorFloor?: number;
  };
  /** 'sub' = 柏宝绘副 API（默认）；'main' = 酒馆主 API（generateRaw）。 */
  channel?: 'sub' | 'main';
  /** 可选：临时覆盖副 API 渠道（例如来自 ST-API）；给了它就不再要求柏宝绘已指派副 API。 */
  customChannel?: PublicCustomChannel;
}

export interface PublicGenerateTextResult {
  apiVersion: typeof PUBLIC_API_VERSION;
  pluginVersion: string;
  /** 模型返回的原始文本；json 预设由调用方自行解析。 */
  text: string;
  channel: 'sub' | 'main';
  /** 副 API 的模型名；主 API 为空串。 */
  model: string;
  presetId: string;
}

/** 画卷生成的一张/一页结果。 */
export interface PublicRecipePage {
  /** 落盘路径；save=false 或落盘失败时为 null。 */
  path: string | null;
  /** 完整 tag 原文（含 `<bbi_image>` 壳与 `<comic>`）。 */
  prompt: string;
  seed: number;
  width: number;
  height: number;
  charactersApplied: boolean;
  /** 对应目标正文里的位置编号（P1/P2…）；文字稿出图时用来把图绑回台词段落。 */
  position?: string;
}

/** 画卷计划的一页：LLM 拆完分镜后的原始描述，不含图片。 */
export interface PublicRecipePlanPage {
  /** 正向 danbooru 短 tag。 */
  tag: string;
  /** 自然语言描述（常含 Text: 台词）。 */
  nl?: string;
  /** 动态负面。 */
  negative?: string;
  /** 多角色提示。 */
  characters?: Array<{ name: string; tag: string; nl: string }>;
  /** 漫画分镜结构（NAI）。 */
  comic?: unknown;
  /** 画幅方向。 */
  size?: Orientation;
  /** 对应目标正文里的位置编号（P1/P2…）。 */
  position?: string;
}

/** 一话的完整出图计划；存下来就能不重跑 LLM 继续画。 */
export interface PublicRecipePlan {
  pages: PublicRecipePlanPage[];
}

export interface PublicRecipeRequest {
  /**
   * 目标楼层（ST 零基 mesid）。可以给多楼：它们会被清洗后按顺序拼成一段目标正文，
   * 页面位置仍由 AI 输出，但画卷不写回正文，所以不需要楼层坐标。
   * 与 `text` 二选一：给了 text 就不读楼层。
   */
  floors?: number[];
  /**
   * 直接给一段现成文字（例如留声生成的故事稿）。给了它就不需要 floors，
   * 预设、角色库、画师串、正负词、出图与落盘仍走同一条流水线。
   */
  text?: string;
  /** 配合 text：角色库/世界书/柏宝书记忆的锚点楼；缺省当前最后一条。 */
  anchorFloor?: number;
  /** 提示词预设 id。必须是 listPromptPresets() 返回的之一，且 backend 与当前后端一致。 */
  presetId: string;
  /** 画师串 id；省略 = 用户当前画师串，空串 = 不用画师串。 */
  artistId?: string;
  /** 画幅方向；缺省 portrait。渠道锁定方向时仍以渠道为准。 */
  size?: Orientation;
  /**
   * 自定义像素尺寸（宽 × 高），覆盖渠道里的横竖尺寸与画幅锁。
   * 宽高都必须是 64 的倍数、256–2048；省略则沿用原行为。
   */
  width?: number;
  height?: number;
  /**
   * 已经拿到过的计划：给了就跳过 LLM，直接从 startIndex 开始逐页出图。
   * 用于“画到一半退出/失败后续画”。
   */
  plan?: PublicRecipePlan;
  /** 配合 plan：从第几页开始画（零基）；缺省 0。 */
  startIndex?: number;
  /** 本次覆盖预设的最少/最多页数；缺省用柏宝绘当前自动 tag 设置。 */
  minPages?: number;
  maxPages?: number;
  /** 本次覆盖“携带最近 AI 楼数”；缺省用柏宝绘设置。 */
  contextMessages?: number;
  /**
   * 落盘分组名。最终目录是 `柏宝绘_<group>`。
   * 画卷传 `画卷_<作品名>`，于是图在柏宝绘图库里也能按作品找到。
   */
  group?: string;
  /** 本作临时设定（服装等）。只进本次提示词，不写角色库、不写正文。 */
  note?: string;
  /** 默认 true。 */
  save?: boolean;
  /** 可选：临时覆盖本次写 tag / 分镜用的 LLM 渠道（例如来自 ST-API）。 */
  customChannel?: PublicCustomChannel;
}

export interface PublicRecipeResult {
  apiVersion: typeof PUBLIC_API_VERSION;
  pluginVersion: string;
  pages: PublicRecipePage[];
  backend: BackendId;
  presetId: string;
  /** 本次实际使用的画师串 id；未指定/无画师串时为空串。 */
  artistId: string;
  /** 本次的出图计划；存下来即可跳过 LLM 续画。 */
  plan?: PublicRecipePlan;
}

/** 按已有图片的侧写重画：原提示词/分镜/角色原样复用，只换画师串或种子。 */
export interface PublicRegenerateRequest {
  /** 原图路径（/user/images/...）；必须能读到侧写。 */
  path: string;
  /** 这次用哪个画师串；省略 = 用户当前画师串，空串 = 不用。 */
  artistId?: string;
  /** 指定种子；省略 = 按当前设置随机。 */
  seed?: number;
  /** 覆盖画幅方向；省略 = 沿用侧写里的方向。 */
  size?: Orientation;
  /** 自定义像素尺寸（宽 × 高），覆盖渠道设置；规则同 generateFromRecipe。 */
  width?: number;
  height?: number;
}

/* —— 漫画楼层：把「这一楼画过哪些漫画页」以只读结构交给第三方 —— */

/** 一格里的一个人（对应协议里的 `characters[]`）。 */
export interface PublicComicPanelCharacter {
  /** 协议里的 character_id（多为角色名）。 */
  id: string;
  /** 角色提示原文（已剔除末尾的 Text: 台词）。 */
  positive: string;
  /** 本格负面。 */
  negative: string;
}

export interface PublicComicPanel {
  /** P1 / P2…（读序编号，不是页面坐标）。 */
  id: string;
  /** 这一格的画面描述（镜头、位置、动作）。 */
  description: string;
  /** 这一格的非人物说明（拟音、说明框等）。 */
  nonCharacter: string;
  /** 这一格看得见的人。 */
  characters: PublicComicPanelCharacter[];
  /** 这一格的台词原文（从 page/panels 的 Text: 里切出来的，按出现顺序）。 */
  texts: string[];
}

export interface PublicComicPage {
  /** 整页 tag：分级、人数词、页面形态、格数、布局、留白、光影。 */
  base: string;
  /** 整页非人物说明。 */
  nonCharacter: string;
  /** 协议里的 position（对应正文段落 P 编号），没有则空串。 */
  position: string;
  /** 这一页的格。 */
  panels: PublicComicPanel[];
  /** 整页级台词/旁白（`page.base` 与 `page.non_character` 里 Text: 之后的内容）。 */
  pageTexts: string[];
  /** 原始分镜对象（深拷贝，字段随协议演进；结构见 PUBLIC_API.md）。 */
  raw: unknown;
  /** 画幅方向。 */
  size: Orientation;
  /** 落盘图片路径；这一页还没出图 / 找不到对应槽位时为 null。 */
  imagePath: string | null;
  /** 出图种子；未知为 null。 */
  seed: number | null;
}

/** 一栋楼层上的漫画页（同层多页 = 一个 tag 数组，按正文顺序）。 */
export interface PublicComicFloor {
  /** 楼层号（ST 零基 mesid）。 */
  floor: number;
  /** 说话人名字（用户楼为 persona 名）。 */
  name: string;
  /** 是否用户楼。 */
  isUser: boolean;
  /** 当前 swipe（多 swipe 时只读当前这一条）。 */
  swipeId: number;
  /** 这一楼的漫画页，按正文出现顺序。 */
  pages: PublicComicPage[];
}

export interface PublicComicFloorList {
  apiVersion: typeof PUBLIC_API_VERSION;
  pluginVersion: string;
  /** 当前聊天 id；没有打开的聊天为 null。 */
  chatId: string | null;
  /** 本次扫描的楼层总数（含没有漫画的楼）。 */
  scanned: number;
  /** 只含有漫画页的楼，按楼层升序。 */
  floors: PublicComicFloor[];
}

export interface STBaiBaiImageApi {  /** 本接口数据结构的版本。第三方按它判兼容(当前恒为 1)。 */
  readonly apiVersion: typeof PUBLIC_API_VERSION;
  /** 柏宝绘插件版本(仅供展示/排查,别解析它做兼容判断)。 */
  readonly pluginVersion: string;
  readonly capabilities: PublicCapabilities;
  /** 取柏宝绘已记录的角色列表(含可直接出图的 tag)。返回深拷贝,改它不影响柏宝绘。 */
  getCharacters(options?: GetCharactersOptions): PublicCharacterList;
  /** 出图前先问问:后端配好了吗、支不支持多角色。 */
  getBackendStatus(): PublicBackendStatus;
  /** 调柏宝绘生图。图返回给你,显示在哪由你决定。 */
  generate(request: GenerateRequest, options?: GenerateOptions): Promise<GenerateResult>;
  /** 订阅角色库变更;返回取消订阅的函数。 */
  subscribe(listener: PublicChangeListener): () => void;
  /** 列图库:目录 + 每个目录里的文件名。 */
  listGallery(): Promise<PublicGalleryFolder[]>;
  /** 读某张图的侧写;没有侧写/读失败返回 null(不抛)。 */
  getImageMeta(path: string): Promise<PublicImageMeta | null>;
  /** 删除 user/images 下的图,连同它的侧写 json。返回 false = 文件本就不存在。 */
  deleteImage(path: string): Promise<boolean>;
  /** 按柏宝绘的口径解析 tag 原文(含 `<bbi_image>` 壳)。 */
  parsePrompt(raw: string): PublicParsedPrompt;
  /** 列可用的提示词预设（内置 + 用户自定义）。 */
  listPromptPresets(): PublicPromptPreset[];
  /** 导入或覆盖一套用户自定义生图预设；返回保存后的摘要。 */
  createPromptPreset(preset: PublicPromptPresetImport): PublicPromptPreset;
  /** 后台接口：NAI 导演工具（Emotion 改表情）。 */
  augmentEmotion(
    request: {
      image: string;
      emotion: string;
      prompt?: string;
      width?: number;
      height?: number;
      defry?: number;
    },
    options?: { signal?: AbortSignal },
  ): Promise<{ base64: string; mime: string }>;
  /** 后台接口：NAI 局部重绘（Inpaint）。 */
  inpaintImage(
    request: {
      image: string;
      mask: string;
      prompt: string;
      negative?: string;
      width?: number;
      height?: number;
      strength?: number;
      noise?: number;
      seed?: number;
    },
    options?: { signal?: AbortSignal },
  ): Promise<{ base64: string; mime: string }>;
  /** 列可用的绘画预设（旧称画师串；内置 + 用户自定义）；ComfyUI 下为空数组。 */
  listArtists(): PublicArtistPreset[];
  /** 列可用的文字预设（内置 + 用户自定义）。 */
  listTextPresets(): PublicTextPromptPreset[];
  /**
   * 用文字预设生成一段可朗读的短篇文稿。
   * 走柏宝绘的副 API（或酒馆主 API），复用角色卡/人设/世界书/最近楼层，
   * **不写聊天记录、不改正文**。
   */
  generateText(
    request: PublicGenerateTextRequest,
    options?: { signal?: AbortSignal },
  ): Promise<PublicGenerateTextResult>;
  /** 读一套文字预设的完整条目，用于第三方在自己的界面里编辑。 */
  getTextPreset(id: string): PublicTextPromptPresetDetail | null;
  /** 保存一套文字预设；返回归一化后的结果。`activate` 默认 true。 */
  saveTextPreset(
    preset: PublicTextPromptPresetDetail,
    options?: { activate?: boolean },
  ): PublicTextPromptPresetDetail;
  /** 新建一套文字预设；baseId 缺省用第一条内置预设。 */
  createTextPreset(name?: string, baseId?: string): PublicTextPromptPresetDetail;
  /** 删除用户预设；内置预设返回 false。 */
  deleteTextPreset(id: string): boolean;
  /** 把内置预设恢复出厂条目；返回恢复后的详情。 */
  resetTextPreset(id: string): PublicTextPromptPresetDetail | null;
  /**
   * 按“预设 + 画师串”对指定楼层跑一次完整生成：
   * 读正文/角色库 → 用预设写 tag → 用画师串出图 → 落盘写侧写。
   * **不写正文、不写 extra、不改角色库**，图与提示词由调用方自己组织。
   */
  generateFromRecipe(
    request: PublicRecipeRequest,
    options?: GenerateOptions,
  ): Promise<PublicRecipeResult>;
  /**
   * 按一张已有图片的侧写重画：不重跑 AI 写 tag，原提示词/分镜/角色原样复用，
   * 只换画师串/种子/画幅。用于“同一套提示词换画师重画”。
   */
  regeneratePage(
    request: PublicRegenerateRequest,
    options?: GenerateOptions,
  ): Promise<PublicRecipePage>;
  /**
   * 读当前聊天里所有画过漫画的楼层（只读、零请求）。
   * 每页带上整页 tag、每格描述、每格台词、以及落盘图片路径，第三方不需要自己解析 `<bbi_image>`。
   */
  listComicFloors(): PublicComicFloorList;
  /** 读单楼的漫画页；该楼没有漫画返回 null。 */
  getComicFloor(floor: number): PublicComicFloor | null;
}
