# 文字预设 · 空模板

> 给「留声」用的文字预设骨架。复制这一份改内容即可，不要改结构键名。
> 当前内置预设的共享输出契约在 `src/autoTag/textPresets.ts` 的 `TEXT_CONTRACT`；
> 如果只是改某一套预设，复制一份进它自己的 `entries`，不要动全局常量。

## 一、人类可读版（写提示词时看这个）

```text
【写作规则】
（体裁、语气、篇幅、视角、时代/场景限制、禁止项……）

【说话人规则】
（旁白负责什么、对白归谁、能不能转述、多人场景怎么分配……）

【输出契约】
（只输出 JSON；字段、句数、每句字数、情绪枚举、停顿、layout、双语规则……）

【插槽】
角色卡：{{charCard}}
用户描述：{{persona}}
世界书：{{worldInfo}}
历史上下文（柏宝书摘要）：{{library}}
最近正文（最近 N 楼原文，含最新）：{{history}}
本集要求（输入 + 变化种子）：{{target}}
```

## 二、JSON 骨架（直接对应 PromptEntry）

```json
{
  "id": "builtin_text_blank",
  "name": "空白模板",
  "builtin": true,
  "output": "json",
  "entries": [
    {
      "id": "rule",
      "name": "写作规则",
      "enabled": true,
      "role": "system",
      "kind": "text",
      "builtin": true,
      "content": ""
    },
    {
      "id": "speaker",
      "name": "说话人规则",
      "enabled": true,
      "role": "system",
      "kind": "text",
      "builtin": true,
      "content": ""
    },
    {
      "id": "contract",
      "name": "输出契约",
      "enabled": true,
      "role": "system",
      "kind": "text",
      "builtin": true,
      "content": ""
    },
    {
      "id": "charCard",
      "name": "角色卡设定",
      "enabled": true,
      "role": "system",
      "kind": "marker",
      "builtin": true,
      "markerKey": "charCard"
    },
    {
      "id": "persona",
      "name": "用户角色描述",
      "enabled": true,
      "role": "system",
      "kind": "marker",
      "builtin": true,
      "markerKey": "persona"
    },
    {
      "id": "worldInfo",
      "name": "世界书",
      "enabled": true,
      "role": "system",
      "kind": "marker",
      "builtin": true,
      "markerKey": "worldInfo"
    },
    {
      "id": "library",
      "name": "历史上下文",
      "enabled": true,
      "role": "system",
      "kind": "marker",
      "builtin": true,
      "markerKey": "library"
    },
    {
      "id": "history",
      "name": "最近正文",
      "enabled": true,
      "role": "system",
      "kind": "marker",
      "builtin": true,
      "markerKey": "history"
    },
    {
      "id": "target",
      "name": "本集要求",
      "enabled": true,
      "role": "system",
      "kind": "marker",
      "builtin": true,
      "markerKey": "target"
    }
  ]
}
```

## 三、几个约定

- `kind: "text"`：固定文本，`content` 里写提示词；支持 `{{seed}}` / `{{request}}` 两个替换。
- `kind: "marker"`：运行时插槽，`content` 不生效，由柏宝绘填入。
- `kind: "variant"`：同一格存多套互斥文本，`activeVariantId` 决定哪套生效。
- `output` 目前留声只吃 `json`；`text` 只是 API 标记，不会走播放器。
- `target` 的运行时内容是：新建页输入的本集要求 + 变化种子；不是最近正文。
- 目前的六插槽顺序：角色卡 → 用户描述 → 世界书 → 历史上下文 → 最近正文 → 本集要求。

## 四、改内置预设时优先改哪里

| 想改什么 | 改哪里 |
| --- | --- |
| 所有内置预设共用的 JSON 输出契约 | `src/autoTag/textPresets.ts` 的 `TEXT_CONTRACT` |
| 某一套预设的体裁/语气 | 该预设的 `rule` 条目 |
| 旁白/对白的说话方式 | 该预设的 `speaker` 条目 |
| 插槽顺序或增删 | 该预设的 `entries` 数组 |
| 某套预设单独的输出格式 | 给它自己加一条 `contract` 文本条目，别改全局常量 |
