# 柏宝绘公开接口（API v1）

本文面向 SillyTavern 插件、脚本和预设作者。柏宝绘把两件事开放给外部调用：

1. **读角色库** —— 拿到柏宝绘已记录的角色和可直接出图的 tag
2. **调生图** —— 让柏宝绘出一张图，**图显示在哪里由你决定**

入口只有一个 JavaScript 全局对象：`globalThis.STBaiBaiImage`。

## 这个接口解决什么

柏宝绘自己的图是画在**楼层正文**里的（消息下方的卡片）。有些插件不想要这种呈现——想画在侧边栏、画在自己的弹窗里、画完直接当立绘用。这个接口给的就是这个：柏宝绘负责出图（后端配置、并发闸门、限流退避、落盘归档全都复用），你负责显示。

**生成的图不会进入任何聊天记录。** 它不出现在楼层正文里，不占楼层卡片，也不写 `message.extra`。默认只会存进柏宝绘图库（见 `save`）。

## 兼容约定

- `apiVersion` 当前固定为 `1`。它是**公开数据结构**的版本，与插件自身的 `pluginVersion` 分开——后者天天涨，前者不涨。请按 `apiVersion` 判兼容，不要去解析 `pluginVersion` 的语义。
- 结构只增不改不删：新增可选字段是安全的；改字段含义或删字段一律会升 `apiVersion`。
- 所有返回值都是**普通可克隆对象**的深拷贝：不含函数、不含 Vue 响应式代理、不含类实例。你怎么改返回值都不会影响柏宝绘。
- 楼层编号统一使用 SillyTavern 的零基 `mesid`。
- **错误请按 `error.code` 分支判断**，不要匹配 `message` 文案（中文、会随版本改），也不要用 `instanceof`（跨插件 bundle 边界一律失效）。

## 等待接口就绪

插件加载顺序不固定，两条路都要写：

```js
function useBaiBaiImage(callback) {
  if (globalThis.STBaiBaiImage) {
    callback(globalThis.STBaiBaiImage);
    return;
  }
  window.addEventListener(
    'st-baibai-image:ready',
    () => callback(globalThis.STBaiBaiImage),
    { once: true },
  );
}
```

就绪后可检查能力：

```js
const api = globalThis.STBaiBaiImage;

console.log(api.apiVersion);     // 1
console.log(api.pluginVersion);  // 柏宝绘插件版本
console.log(api.capabilities);
// { globalApi: true, characterLibrary: true, generate: true, saveToGallery: true,
//   events: true, gallery: true, imageMeta: true, deleteImage: true,
//   parsePrompt: true, recipe: true, regenerate: true, comicFloors: true, textGen: true }
```

## 读角色库

```js
const list = globalThis.STBaiBaiImage.getCharacters();

for (const character of list.characters) {
  console.log(character.name, character.tag);
}
```

返回结构：

```js
{
  apiVersion: 1,
  pluginVersion: "0.2.5",
  revision: 7,          // 角色库每变一次 +1，拿它做缓存失效
  floor: null,          // 快照对应的楼层；null = 当前
  characters: [
    {
      name: "阿黛尔",
      // 可直接拿去出图的完整 tag 串 —— 推荐直接用这个
      tag: "1girl, short silver hair, blue eyes, pale skin, slender, scar on left eyebrow, black coat",
      // 分字段版本（要自己挑着用时才需要）
      fields: {
        fandom: "",     // 同人身份
        sex: "1girl",
        hair: "short silver hair",
        eyes: "blue eyes",
        skin: "pale skin",
        body: "slender",
        extra: "scar on left eyebrow",  // 标志特征
        outfit: "black coat",
      },
      nl: "a girl with short silver hair",  // 自然语言外貌（可空）
      source: "ai",        // 'manual' 用户手写 | 'ai' AI 在剧情里建的档 | 'book' 从柏宝书同步
      scope: "chat",       // 'chat' 本聊天档案 | 'global' 全局角色库（跨聊天）
      desc: "银色短发",     // 建档时那句「为什么长这样」（多为空串）
    },
  ],
}
```

`tag` 是按固定顺序（同人身份→性别→头发→眼睛→肤色→体型→标志特征→着装）拼好的，与柏宝绘自己出图用的串**完全一致**。不建议自己从 `fields` 拼——老条目可能只有整串原文，那条回落逻辑在 `tag` 里已经处理过了。

### 读历史某一楼的角色档案

角色档案会随剧情演进（AI 在某楼给角色换了发色）。要为**历史某一楼**出图，就得用那一楼当时的档案，否则会把后来的变更也画进去：

```js
// 第 42 楼**之前**的角色库快照（不含该楼）
const atFloor = globalThis.STBaiBaiImage.getCharacters({ floor: 42 });
```

## 出图前先问后端

```js
const status = globalThis.STBaiBaiImage.getBackendStatus();

if (!status.configured) {
  toastr.warning(status.reason);   // reason 是人话，可直接展示给用户
  return;
}
```

返回结构：

```js
{
  apiVersion: 1,
  pluginVersion: "0.2.5",
  backend: "nai",              // 'nai' | 'comfyui'
  configured: true,
  model: "nai-diffusion-4-5-full",  // NAI 是模型名；ComfyUI 是当前工作流预设名
  supportsCharacters: true,    // 当前后端支不支持多角色提示
  reason: "",                  // configured=false 时的原因；已就绪为空串
}
```

> **不含服务地址与 API Key。** 这两样永远不会出现在任何公开返回值里。

`supportsCharacters` 只看模型，与配没配齐无关——你可以在用户还没填 Key 时就知道该不该准备 `characters`。**ComfyUI 恒为 `false`**。

## 调生图

```js
const api = globalThis.STBaiBaiImage;

const result = await api.generate({
  prompt: '1girl, silver hair, moonlight, night sky',
  nl: 'a girl standing under the moonlight',
  size: 'portrait',
});

myPanel.querySelector('img').src = result.dataUrl;   // 想显示在哪就显示在哪
```

### 请求参数

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `prompt` | `string` | **必填**，正向 danbooru 短 tag。空串抛 `invalid_args` |
| `nl` | `string?` | 自然语言描述 |
| `negative` | `string?` | 本画面动态负面。**只对 ComfyUI 生效**；NAI 的负面取用户渠道配置 |
| `characters` | `PublicCharacterPrompt[]?` | 多角色提示，见下 |
| `size` | `'portrait' \| 'landscape'?` | 画幅方向，缺省 `'portrait'`。具体像素取用户在渠道页配的尺寸。**用户在渠道里锁定了画幅方向时一律按锁定方向出图**，这里传什么都不算数（0.3.1 起） |
| `seed` | `number?` | 指定种子（正整数）。省略 = 按用户设置决定 |
| `save` | `boolean?` | 落盘进柏宝绘图库，**默认 `true`** |
| `character` | `string?` | 落盘归到哪个角色名下（图库分组名）。省略 = 当前聊天的角色名 |

### 返回值

```js
{
  apiVersion: 1,
  pluginVersion: "0.2.5",
  dataUrl: "data:image/png;base64,...",   // 可直接 <img src>
  format: "png",
  path: "/user/images/柏宝绘_阿黛尔/bbi_....png",  // 落盘路径；save=false 或落盘失败为 null
  seed: 3847562910,       // 本次实际使用的种子；想复现就把它填回 seed
  backend: "nai",
  charactersApplied: true,
}
```

图是 **data URL** 而不是 blob URL：blob 要配对 `revokeObjectURL`，你忘了就泄漏、我们替你 revoke 又会让你的 `<img>` 突然变空白。代价是字符串比较大，用完别长期留在内存里。

### 关于 `save`

- `true`（默认）：图存进 `user/images/柏宝绘_<character>/`，并写一份同名侧写 json 记下提示词和种子。于是用户能在**柏宝绘图库页**里按角色分组看到它、连提示词一起。侧写记的是**实际出图的方向**（用户锁定了画幅时与你传的 `size` 不同）。
- `false`：只返回 `dataUrl`，不碰磁盘。适合「预览一下就丢」。

落盘**失败不会抛错**——图已经在 `dataUrl` 里了，不能因为存不进图库就让你连图都拿不到。这种情况 `path` 是 `null`。

### 多角色（NAI 4.5 / V5）

```js
const status = api.getBackendStatus();
const library = api.getCharacters().characters;

const result = await api.generate({
  prompt: '2girls, cafe, afternoon light',
  characters: status.supportsCharacters
    ? library.slice(0, 2).map(c => ({ name: c.name, tag: c.tag, nl: c.nl }))
    : [],
});

if (!result.charactersApplied) {
  console.log('当前后端不支持多角色，这次只用了 prompt');
}
```

`charactersApplied` 明说这次到底用上了没有。柏宝绘**刻意不降级**把角色拼进 `prompt`——那会画出多份躯干重叠的图。要画多角色，请先看 `supportsCharacters`。

### 进度与取消

```js
const controller = new AbortController();

const result = await api.generate(
  { prompt: '1girl' },
  {
    signal: controller.signal,
    onProgress: p => {
      // 'queued' 在柏宝绘的 NAI 并发闸门里排队
      // 'generating' 请求已发出，后端正在画
      // 'queued-remote' 在 ComfyUI 服务端队列里（p.ahead 为前面还有几个）
      // 'retrying' 被限流了，正在退避重试（p.attempt / p.max）
      // 'saving' 图已拿到，正在落盘
      console.log(p.phase, p.ahead, p.attempt, p.max);
    },
  },
);

// 取消：generate 会抛 code='aborted'
controller.abort();
```

`onProgress` 抛错只会被记进 console，不影响生成。

### 错误处理

```js
try {
  await api.generate({ prompt: '1girl' });
} catch (error) {
  switch (error.code) {
    case 'aborted':        break;                        // 你自己取消的
    case 'not_configured': toastr.warning(error.message); break;  // 用户没配好后端
    case 'invalid_args':   console.error(error.message);  break;  // 你传错了
    case 'rate_limited':   toastr.warning('被限流了，稍后再试'); break;
    case 'backend_error':  toastr.error(error.message);   break;
  }
}
```

`rate_limited` 与 `backend_error` 分开，是因为处置方式不同：前者该等一会儿再来（柏宝绘的自动退避重试已经用尽了），后者是配置/网络问题，立刻重来也是同样的错。

### 不要绕过这个接口

柏宝绘内部的 NAI 请求全部走一道**并发闸门 + 全局节奏**（429 冷却、相邻请求最小间隔、指数退避重试）。这个接口把闸门包在里面了。如果你绕过它直接打 NAI 的 `generate-image`，用户的账号会吃一串密集 429——而用户只会认为是柏宝绘坏了。

## 订阅角色库变更

```js
const unsubscribe = globalThis.STBaiBaiImage.subscribe(notice => {
  console.log(notice.type);      // 'ready' | 'changed'
  console.log(notice.revision);  // 与 getCharacters().revision 同源
  console.log(notice.chatId);
  refreshMyCharacterPicker();
});

// 不需要时记得退订
unsubscribe();
```

切聊天、删楼、滑动、用户手动改档案、AI 在剧情里建档——凡是角色库变了都会通知。同一批变更会攒成一条，不会刷屏。

也可以直接监听 DOM 事件（内容与 `subscribe` 的回调参数相同）：

```js
window.addEventListener('st-baibai-image:ready', e => console.log(e.detail));
window.addEventListener('st-baibai-image:changed', e => console.log(e.detail));
```

## 完整示例

```js
function useBaiBaiImage(callback) {
  if (globalThis.STBaiBaiImage) return callback(globalThis.STBaiBaiImage);
  window.addEventListener('st-baibai-image:ready',
    () => callback(globalThis.STBaiBaiImage), { once: true });
}

useBaiBaiImage(async api => {
  if (api.apiVersion !== 1) {
    console.warn('柏宝绘接口版本不匹配', api.apiVersion);
    return;
  }

  const status = api.getBackendStatus();
  if (!status.configured) {
    toastr.warning(`柏宝绘未就绪：${status.reason}`);
    return;
  }

  const heroine = api.getCharacters().characters.find(c => c.name === '阿黛尔');
  if (!heroine) return;

  try {
    const result = await api.generate({
      prompt: `${heroine.tag}, cafe, afternoon light`,
      nl: heroine.nl,
      size: 'landscape',
      character: heroine.name,   // 落盘归到「柏宝绘_阿黛尔」目录下
    });
    document.querySelector('#my-portrait').src = result.dataUrl;
  } catch (error) {
    if (error.code !== 'aborted') toastr.error(error.message, '出图失败');
  }
});
```

## 画卷：按「提示词预设 + 绘画预设（画师串）」生成

`generate` 只接最终 tag，不会用预设，也不能指定画师串。画卷需要的是完整链路：

```js
const api = globalThis.STBaiBaiImage;

// 1. 看当前后端与可用配方
const status = api.getBackendStatus();
const presets = api.listPromptPresets(); // [{ id, name, backend, mode }]
const artists = api.listArtists();       // [{ id, name, prompt, previewPath? }]

// 2. 对第 50 楼（零基 mesid 49）跑一次
const result = await api.generateFromRecipe({
  floors: [49],
  presetId: presets[0].id,
  artistId: artists[0]?.id ?? '',
  minPages: 2,
  maxPages: 4,
  group: '画卷_雨夜',       // 图落到 柏宝绘_画卷_雨夜/，在柏宝绘图库也能看到
  note: '角色A全程固定白衬衫、黑长裤',
});

for (const page of result.pages) {
  console.log(page.path, page.prompt, page.seed);
}
```

自定义尺寸（0.4.2 起）：给 `width` / `height` 就覆盖渠道里的横竖尺寸与画幅锁，画卷可固定用 `704×1408`：

```js
const result = await api.generateFromRecipe({
  floors: [49],
  presetId: presets[0].id,
  width: 704,
  height: 1408,   // 宽高都必须是 64 的倍数、256–2048
});
```

行为约定：

- **不写正文、不写 `message.extra`、不改角色库**；
- 预设、画师串、正文清洗、角色库、世界书、出图、落盘、侧写全部复用柏宝绘现有实现；
- `artistId` 指向「绘画预设」（旧称画师串）的 id：传空串 = 明确不用预设，沿用默认参数与渠道默认；省略 = 用用户当前预设；
- 切换 `artistId` 时，该预设绑定的正面/负面提示词、模型、采样器/噪声表/步数/Scale/Rescale/种子/Variety Boost 与 Vibe 会**一起生效**，且只影响本次请求、不写回用户设置（与旧的画师串切换接口兼容）；
- `floors` 可给多楼，会按顺序清洗拼接；画卷不写回正文，所以不需要楼层坐标；
- 进度回调多一个 `tagging` 阶段，以及可选的 `page/pages`；
- 图片默认落盘（`save: true`），侧写由柏宝绘照常写。

### 从现成文字出图（0.6.0）

`floors` 换成一段文字即可；预设、画师串、清洗、出图、落盘完全不变：

```js
const result = await api.generateFromRecipe({
  text: '雨敲在便利店的玻璃上。林夏说：你终于接了。',
  presetId: presets[0].id,
  minPages: 2,
  maxPages: 3,
  size: 'landscape',
  group: '留声_雨夜来电',
  anchorFloor: 49,   // 可选：角色库/世界书的锚点楼，缺省当前最后一楼
});
```

- `text` 与 `floors` 二选一；给了 `text` 就不读楼层。
- 文字稿出图时 `minPages` / `maxPages` 可以大于 1（单图预设也可一次出 2–3 张）。
- 返回的 `pages[].position` 与 `plan.pages[].position` 是对应正文的 P 编号，调用方可用它把图绑回段落。

### 逐页生成与续画（0.4.3）

```js
const planCallback = plan => savePlan(plan);      // 分镜刚出来，还没有图
const pageCallback = (page, index, total) => appendPage(page);

await api.generateFromRecipe(
  { floors: [49], presetId, width: 704, height: 1408, group: '画卷_雨夜' },
  { onPlan: planCallback, onPage: pageCallback },
);

// 画到一半退出/失败后：不用重跑 LLM
await api.generateFromRecipe(
  { floors: [49], presetId, width: 704, height: 1408, group: '画卷_雨夜', plan: savedPlan, startIndex: 2 },
  { onPage: pageCallback },
);
```

- `onPlan(plan)`：LLM 刚拆完分镜时回调；`plan.pages` 是每页的 tag/描述/分镜，可 JSON 存下来。
- `onPage(page, index, total)`：每画完并落盘一页回调；回调可以 `await`，先把这一页写进自己的目录。
- `request.plan` + `request.startIndex`：跳过 LLM，从第 `startIndex` 页继续画。
- **接了 `onPage` 时，中途失败不会删除已落盘的页**；错误对象带 `savedPages` 表示已保存几页。没接 `onPage` 的调用方仍是老行为。
- 返回结果多一个 `plan` 字段，内容同 `onPlan`。

### 按原提示词重画（只换绘画预设/种子）

```js
const page = await api.regeneratePage({
  path: '/user/images/柏宝绘_画卷_雨夜/bbi_xxx.png',
  artistId: 'art_xxx',
  seed: 123456, // 可选
});
```

它读这张图的侧写，把原 tag（含 `<comic>` 分镜与角色）原样复用，只换绘画预设（连同其绑定的提示词/模型/采样参数/Vibe）/种子/画幅。
**不会重跑 AI 写 tag**，所以“同一套提示词换画风”不会把提示词改掉。
`width` / `height` 同样可覆盖尺寸（画卷重画时传同一组固定尺寸）。

## 文字预设与生成文稿（0.6.0）

除了图片 tag 预设，柏宝绘还维护一套「文字预设」：用同一套条目编辑器，生成可朗读的短篇文稿。
提示词在「设置 → 自定义提示词 → 管理文字预设」里编辑；条目仍支持 text / marker / variant。

```js
const api = globalThis.STBaiBaiImage;

const presets = api.listTextPresets();
// [{ id, name, builtin, output: 'json' | 'text' }]

const result = await api.generateText({
  presetId: presets[0].id,
  brief: '雨夜，便利店，两个人，十分钟',
  seed: 4821,
  channel: 'sub',        // 'sub' = 柏宝绘副 API（默认）；'main' = 酒馆主 API
});

console.log(result.text);     // 模型返回的原始文本；json 预设由调用方解析
console.log(result.channel);  // 'sub' | 'main'
console.log(result.model);    // 副 API 的模型名；主 API 为空串
```

行为约定：

- 上下文（角色卡 / 用户人设 / 世界书 / 最近楼层 / 柏宝书记忆）由柏宝绘按文字预设里的 marker 条目拼；
- **不写聊天记录、不改正文**；
- 默认走副 API；没配副 API 时抛 `not_configured`，不会静默改用贵的主 API；
- `channel: 'main'` 走酒馆的 `generateRaw`，只借模型，不套聊天预设的状态栏 / 世界书；
- 文稿 JSON 的解析与校验由调用方负责（柏宝绘只负责生成）。

### 在自己的界面里编辑文字预设（0.6.0）

第三方不必跳回柏宝绘的设置页，可以读条目、改完再写回：

```js
const preset = api.getTextPreset('builtin_text_radio');
// { id, name, builtin, output, active, entries: [...] }

preset.name = '我的深夜电台';
preset.entries.push({
  id: 'custom_1',
  name: '自定义规则',
  enabled: true,
  role: 'system',
  kind: 'text',
  content: '每段不超过 3 句。',
  builtin: false,
});
api.saveTextPreset(preset, { activate: true });

const created = api.createTextPreset('新的文字预设', 'builtin_text_radio');
api.deleteTextPreset(created.id);           // 内置 id 返回 false
const restored = api.resetTextPreset('builtin_text_radio');
```

- `entries` 与柏宝绘内部的 `PromptEntry` 同构：`text / marker / variant` 三种；
- `saveTextPreset` 会归一化条目并写回柏宝绘设置（跨设备同步），`activate` 默认 `true`；
- 只有官方内置 id 不能删除；自定义预设的 id 由 `createTextPreset` 生成；
- 返回值都是深拷贝，改返回值不会影响柏宝绘的设置。

## 读漫画楼层（0.5.9）

漫画页的分镜存在楼层正文的 `<bbi_image>…<comic>{…}</comic>…</bbi_image>` 里。这两个方法把它**只读**地
交给第三方，省得你自己解析 tag 壳、处理多 swipe、再和 `extra.bbiImage` 的落盘路径对齐。

```js
// 当前聊天里所有画过漫画的楼（零请求，同步返回）
const { floors, scanned, chatId } = api.listComicFloors();

for (const floor of floors) {
  console.log(floor.floor, floor.name, `${floor.pages.length} 页`);
  for (const page of floor.pages) {
    page.base;         // 整页 tag：分级、人数、页面形态、格数、布局、留白、光影
    page.pageTexts;    // 整页旁白/说明框的台词
    page.position;     // 对应正文 P 编号
    page.size;         // 'portrait' | 'landscape'
    page.imagePath;    // 落盘路径，没出图时是 null
    page.seed;
    page.panels;       // 每格：id / description / nonCharacter / characters[] / texts[]
    page.raw;          // 原始分镜对象（深拷贝，字段随协议演进）
  }
}

// 只读一楼
const one = api.getComicFloor(12); // 没有漫画返回 null
```

返回值是**深拷贝**：改它不会影响聊天里的原文，也不会写回任何东西。

### 结构

```ts
interface PublicComicFloor {
  floor: number;          // ST 零基 mesid
  name: string;
  isUser: boolean;
  swipeId: number;        // 只读当前 swipe
  pages: PublicComicPage[];
}

interface PublicComicPage {
  base: string;           // 整页 tag（已剔除 Text: 台词）
  nonCharacter: string;
  position: string;       // P 编号，可能为空
  pageTexts: string[];    // 整页台词
  panels: PublicComicPanel[];
  raw: unknown;           // 原始 nai5-comic 对象
  size: 'portrait' | 'landscape';
  imagePath: string | null;
  seed: number | null;
}

interface PublicComicPanel {
  id: string;             // P1 / P2…（读序编号，不是页面坐标）
  description: string;    // 这一格的镜头/位置/动作（已剔除台词）
  nonCharacter: string;
  characters: Array<{ id: string; positive: string; negative: string }>;
  texts: string[];        // 这一格的台词，从 Text: 里切出来的
}
```

### 注意

- **只读**：不改消息、不触发请求、不落库。
- **台词已经从提示词里切出来**：`characters[].positive` 不含 `Text:`，想叠字直接用 `texts`。
- **没有格位坐标**：`panels[].id` 是读序编号；要用格位得看 `description` 开头的英文位置词（`top left`、`bottom half`…）。
- `imagePath` 取的是 `extra.bbiImage` 里已有的落盘记录，**不会去扫磁盘**；这一页还没出图就是 `null`。

## 接口一览

```ts
interface STBaiBaiImageApi {
  readonly apiVersion: 1;
  readonly pluginVersion: string;
  readonly capabilities: PublicCapabilities;
  getCharacters(options?: { floor?: number }): PublicCharacterList;
  getBackendStatus(): PublicBackendStatus;
  generate(request: GenerateRequest, options?: GenerateOptions): Promise<GenerateResult>;
  listPromptPresets(): PublicPromptPreset[];
  listArtists(): PublicArtistPreset[];
  listTextPresets(): PublicTextPromptPreset[];
  generateText(
    request: PublicGenerateTextRequest,
    options?: { signal?: AbortSignal },
  ): Promise<PublicGenerateTextResult>;
  getTextPreset(id: string): PublicTextPromptPresetDetail | null;
  saveTextPreset(
    preset: PublicTextPromptPresetDetail,
    options?: { activate?: boolean },
  ): PublicTextPromptPresetDetail;
  createTextPreset(name?: string, baseId?: string): PublicTextPromptPresetDetail;
  deleteTextPreset(id: string): boolean;
  resetTextPreset(id: string): PublicTextPromptPresetDetail | null;
  generateFromRecipe(request: PublicRecipeRequest, options?: GenerateOptions): Promise<PublicRecipeResult>;
  regeneratePage(request: PublicRegenerateRequest, options?: GenerateOptions): Promise<PublicRecipePage>;
  listComicFloors(): PublicComicFloorList;
  getComicFloor(floor: number): PublicComicFloor | null;
  subscribe(listener: (notice: PublicChangeNotice) => void): () => void;
}
```

完整类型定义见插件源码 `src/public/types.ts`。
