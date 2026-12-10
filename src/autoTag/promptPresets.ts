import type { BackendId } from '@/state/settings';
import {
  DEFAULT_JAILBREAK_PROMPT,
  DEFAULT_COMFY_SPEC,
  DEFAULT_COMFY_THINKING,
  DEFAULT_NAI_V5_SPEC,
  DEFAULT_NAI_V5_THINKING,
  DEFAULT_PREFILL_PROMPT,
  DEFAULT_NAI_SINGLE_CONTRACT,
  DEFAULT_COMFY_SINGLE_CONTRACT,
} from './promptDefaults';
import DEFAULT_COMIC_PRESET_JSON from './comicPreset.json';
import {
  COMIC_CRAFT,
  COMIC_BOARD_RELAY,
  COMIC_BOARD_WINDOWS,
  COMIC_BOARD_BLACKFLOW,
  COMIC_BOARD_STAGGER,
  COMIC_BOARD_COLLAGE,
  COMIC_BOARD_BURST,
  COMIC_BOARD_BREAKOUT,
} from './comicBoards';

export * from './promptDefaults';
export * from './comicBoards';

export type PromptEntryKind = 'text' | 'marker' | 'variant';

export type PromptMarkerKey =
  | 'charCard'
  | 'persona'
  | 'worldInfo'
  | 'library'
  | 'history'
  | 'target';

export interface PromptVariantOption {
  id: string;
  label: string;
  content: string;
}

export interface PromptEntry {
  id: string;
  name: string;
  enabled: boolean;
  role: 'system' | 'user' | 'assistant';
  kind: PromptEntryKind;
  /** 内置核心条目(不可删除,但可自由开关、编辑内容、重命名、调顺序) */
  builtin?: boolean;
  /** 文本提示词内容 (kind === 'text') */
  content?: string;
  /** 系统数据插槽类型 (kind === 'marker') */
  markerKey?: PromptMarkerKey;
  /** 互斥变体组标识 (kind === 'variant', 如 'panelStyle', 'colorMode') */
  variantKey?: string;
  /** 当前选中的变体 ID (kind === 'variant') */
  activeVariantId?: string;
  /** 变体列表 (kind === 'variant') */
  variants?: PromptVariantOption[];
}

export interface PromptPreset {
  id: string;
  name: string;
  backend: BackendId; // 'nai' | 'comfyui'
  mode: 'single' | 'comic';
  builtin?: boolean;
  entries: PromptEntry[];
}

/* ================== 三套内置预设定义 ================== */

export const BUILTIN_NAI_SINGLE_PRESET: PromptPreset = {
  id: 'builtin_nai_single',
  name: 'NAI 单图标准预设',
  backend: 'nai',
  mode: 'single',
  builtin: true,
  entries: [
    {
      id: 'jb',
      name: '破限词',
      enabled: true,
      role: 'system',
      kind: 'text',
      builtin: true,
      content: DEFAULT_JAILBREAK_PROMPT,
    },
    {
      id: 'm_card',
      name: '角色卡设定',
      enabled: true,
      role: 'system',
      kind: 'marker',
      builtin: true,
      markerKey: 'charCard',
    },
    {
      id: 'm_persona',
      name: '用户角色描述',
      enabled: true,
      role: 'system',
      kind: 'marker',
      builtin: true,
      markerKey: 'persona',
    },
    {
      id: 'm_wi',
      name: '世界书',
      enabled: true,
      role: 'system',
      kind: 'marker',
      builtin: true,
      markerKey: 'worldInfo',
    },
    {
      id: 'spec',
      name: 'NAI 规范',
      enabled: true,
      role: 'system',
      kind: 'text',
      builtin: true,
      content: DEFAULT_NAI_V5_SPEC,
    },
    {
      id: 'contract',
      name: '任务契约与规则',
      enabled: true,
      role: 'system',
      kind: 'text',
      builtin: true,
      content: DEFAULT_NAI_SINGLE_CONTRACT,
    },
    {
      id: 'thinking',
      name: 'NAI 思维链',
      enabled: true,
      role: 'system',
      kind: 'text',
      builtin: true,
      content: DEFAULT_NAI_V5_THINKING,
    },
    {
      id: 'm_lib',
      name: '角色固定外貌库',
      enabled: true,
      role: 'user',
      kind: 'marker',
      builtin: true,
      markerKey: 'library',
    },
    {
      id: 'm_hist',
      name: '历史上下文',
      enabled: true,
      role: 'user',
      kind: 'marker',
      builtin: true,
      markerKey: 'history',
    },
    {
      id: 'm_target',
      name: '目标正文',
      enabled: true,
      role: 'user',
      kind: 'marker',
      builtin: true,
      markerKey: 'target',
    },
  ],
};

function withComicDefaultExtras(entries: PromptEntry[]): PromptEntry[] {
  const out = [...entries];
  const director = out.findIndex(entry => entry.id === 'director');
  out.splice(director >= 0 ? director + 1 : 0, 0, {
    id: 'craft',
    name: '分镜法',
    enabled: true,
    role: 'system',
    kind: 'text',
    builtin: true,
    content: COMIC_CRAFT,
  });
  const boards: PromptEntry[] = [
    { id: 'boardRelay', name: '版式示范：局部接力', enabled: false, role: 'system', kind: 'text', builtin: true, content: COMIC_BOARD_RELAY },
    { id: 'boardWindows', name: '版式示范：窗格叠全身', enabled: false, role: 'system', kind: 'text', builtin: true, content: COMIC_BOARD_WINDOWS },
    { id: 'boardBlackflow', name: '版式示范：黑页流体', enabled: false, role: 'system', kind: 'text', builtin: true, content: COMIC_BOARD_BLACKFLOW },
    { id: 'boardStagger', name: '版式示范：错位长条', enabled: false, role: 'system', kind: 'text', builtin: true, content: COMIC_BOARD_STAGGER },
    { id: 'boardCollage', name: '版式示范：心理拼贴', enabled: false, role: 'system', kind: 'text', builtin: true, content: COMIC_BOARD_COLLAGE },
    { id: 'boardBurst', name: '版式示范：小格铺垫', enabled: false, role: 'system', kind: 'text', builtin: true, content: COMIC_BOARD_BURST },
    { id: 'boardBreakout', name: '版式示范：出格', enabled: false, role: 'system', kind: 'text', builtin: true, content: COMIC_BOARD_BREAKOUT },
  ];
  const prefill = out.findIndex(entry => entry.id === 'prefill');
  out.splice(prefill >= 0 ? prefill : out.length, 0, ...boards);
  return out;
}

export const BUILTIN_NAI_COMIC_PRESET: PromptPreset = {
  ...(DEFAULT_COMIC_PRESET_JSON as unknown as PromptPreset),
  id: 'builtin_nai_comic',
  name: '漫画-本子',
  backend: 'nai',
  mode: 'comic',
  builtin: true,
  entries: withComicDefaultExtras((DEFAULT_COMIC_PRESET_JSON as unknown as PromptPreset).entries),
};

export const BUILTIN_COMFY_SINGLE_PRESET: PromptPreset = {
  id: 'builtin_comfy_single',
  name: 'ComfyUI 标准预设',
  backend: 'comfyui',
  mode: 'single',
  builtin: true,
  entries: [
    {
      id: 'jb',
      name: '破限词',
      enabled: true,
      role: 'system',
      kind: 'text',
      builtin: true,
      content: DEFAULT_JAILBREAK_PROMPT,
    },
    {
      id: 'm_card',
      name: '角色卡设定',
      enabled: true,
      role: 'system',
      kind: 'marker',
      builtin: true,
      markerKey: 'charCard',
    },
    {
      id: 'm_persona',
      name: '用户角色描述',
      enabled: true,
      role: 'system',
      kind: 'marker',
      builtin: true,
      markerKey: 'persona',
    },
    {
      id: 'm_wi',
      name: '世界书',
      enabled: true,
      role: 'system',
      kind: 'marker',
      builtin: true,
      markerKey: 'worldInfo',
    },
    {
      id: 'spec',
      name: 'ComfyUI 规范',
      enabled: true,
      role: 'system',
      kind: 'text',
      builtin: true,
      content: DEFAULT_COMFY_SPEC,
    },
    {
      id: 'contract',
      name: '任务契约与规则',
      enabled: true,
      role: 'system',
      kind: 'text',
      builtin: true,
      content: DEFAULT_COMFY_SINGLE_CONTRACT,
    },
    {
      id: 'thinking',
      name: 'ComfyUI 思维链',
      enabled: true,
      role: 'system',
      kind: 'text',
      builtin: true,
      content: DEFAULT_COMFY_THINKING,
    },
    {
      id: 'm_lib',
      name: '角色固定外貌库',
      enabled: true,
      role: 'user',
      kind: 'marker',
      builtin: true,
      markerKey: 'library',
    },
    {
      id: 'm_hist',
      name: '历史上下文',
      enabled: true,
      role: 'user',
      kind: 'marker',
      builtin: true,
      markerKey: 'history',
    },
    {
      id: 'm_target',
      name: '目标正文',
      enabled: true,
      role: 'user',
      kind: 'marker',
      builtin: true,
      markerKey: 'target',
    },
  ],
};

export const BUILTIN_PROMPT_PRESETS: readonly PromptPreset[] = [
  BUILTIN_NAI_SINGLE_PRESET,
  BUILTIN_NAI_COMIC_PRESET,
  BUILTIN_COMFY_SINGLE_PRESET,
];

/* ================== 工具函数 ================== */

let presetSeq = 0;

export function newPromptPreset(
  name = '新建预设',
  backend: BackendId = 'nai',
  mode: 'single' | 'comic' = 'single',
): PromptPreset {
  presetSeq += 1;
  const base =
    backend === 'nai'
      ? mode === 'comic'
        ? BUILTIN_NAI_COMIC_PRESET
        : BUILTIN_NAI_SINGLE_PRESET
      : BUILTIN_COMFY_SINGLE_PRESET;

  return {
    id: `preset_${Date.now()}_${presetSeq}`,
    name,
    backend,
    mode,
    entries: clonePromptEntries(base.entries),
  };
}

export function clonePromptEntries(entries: PromptEntry[]): PromptEntry[] {
  return JSON.parse(JSON.stringify(entries)) as PromptEntry[];
}

export function clonePromptPreset(source: PromptPreset, newName?: string): PromptPreset {
  presetSeq += 1;
  return {
    id: `preset_${Date.now()}_${presetSeq}`,
    name: newName ?? `${source.name} 副本`,
    backend: source.backend,
    mode: source.mode,
    entries: clonePromptEntries(source.entries),
  };
}

export function isBuiltinPromptPreset(id: string): boolean {
  return BUILTIN_PROMPT_PRESETS.some(p => p.id === id);
}

/**
 * 寻找当前生效的预设。
 * 优先级：
 * 1. activePresetId 指向的预设（且 backend 匹配当前 defaultBackend，mode 匹配当前 comicMode）；
 * 2. 用户自定义列表中首个匹配当前 backend 和 mode 的预设；
 * 3. 官方内置对应 backend 和 mode 的默认预设。
 */
export function resolveActivePromptPreset(
  presets: PromptPreset[],
  activePresetId: string | undefined,
  backend: BackendId,
  comicMode = false,
  activePresetMap?: Record<string, string>,
): PromptPreset {
  const targetMode = backend === 'nai' && comicMode ? 'comic' : 'single';
  const allPresets = [...presets, ...BUILTIN_PROMPT_PRESETS];

  // 1. 优先查当前专属模式与后端的 map
  const mapKey = `${backend}:${targetMode}`;
  const mappedId = activePresetMap?.[mapKey];
  if (mappedId) {
    const found = allPresets.find(p => p.id === mappedId);
    if (found && found.backend === backend && found.mode === targetMode) {
      return found;
    }
  }

  // 2. 查 activePresetId
  if (activePresetId) {
    const found = allPresets.find(p => p.id === activePresetId);
    if (found && found.backend === backend && found.mode === targetMode) {
      return found;
    }
  }

  // 3. 用户预设列表中匹配当前 backend 与 mode 的首个预设
  const matchedUser = presets.find(p => p.backend === backend && p.mode === targetMode);
  if (matchedUser) return matchedUser;

  // 4. 内置预设兜底
  const matchedBuiltin = BUILTIN_PROMPT_PRESETS.find(
    p => p.backend === backend && p.mode === targetMode,
  );
  return matchedBuiltin ?? (backend === 'comfyui' ? BUILTIN_COMFY_SINGLE_PRESET : BUILTIN_NAI_SINGLE_PRESET);
}

function normalizePromptEntry(raw: unknown, idx: number): PromptEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `entry_${idx}`;
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : `条目 ${idx + 1}`;
  const enabled = o.enabled !== false;
  const role = o.role === 'user' || o.role === 'assistant' ? o.role : 'system';
  const kind: PromptEntryKind =
    o.kind === 'marker' || o.kind === 'variant' ? o.kind : 'text';
  const builtin = o.builtin === true;

  const entry: PromptEntry = { id, name, enabled, role, kind, builtin };

  if (kind === 'text') {
    entry.content = typeof o.content === 'string' ? o.content : '';
  } else if (kind === 'marker') {
    entry.markerKey =
      o.markerKey === 'charCard' ||
      o.markerKey === 'persona' ||
      o.markerKey === 'worldInfo' ||
      o.markerKey === 'library' ||
      o.markerKey === 'history' ||
      o.markerKey === 'target'
        ? o.markerKey
        : 'target';
  } else if (kind === 'variant') {
    entry.variantKey = typeof o.variantKey === 'string' ? o.variantKey : '';
    entry.activeVariantId = typeof o.activeVariantId === 'string' ? o.activeVariantId : '';
    if (Array.isArray(o.variants)) {
      entry.variants = o.variants
        .filter((v): v is Record<string, unknown> => !!v && typeof v === 'object')
        .map(v => ({
          id: typeof v.id === 'string' ? v.id : '',
          label: typeof v.label === 'string' ? v.label : '',
          content: typeof v.content === 'string' ? v.content : '',
        }));
    } else {
      entry.variants = [];
    }
  }

  return entry;
}

/** 存量 prompts 自定义迁移进预设 */
export function migrateLegacyPrompts(
  legacy: Partial<{
    jailbreak?: string;
    naiV5Spec?: string;
    naiV5Thinking?: string;
    comfySpec?: string;
    comfyThinking?: string;
    prefill?: string;
  }>,
  backend: BackendId = 'nai',
): PromptPreset[] {
  const migrated: PromptPreset[] = [];
  const hasNaiSpec = Boolean(legacy.naiV5Spec?.trim()) || Boolean(legacy.naiV5Thinking?.trim());
  const hasComfySpec = Boolean(legacy.comfySpec?.trim()) || Boolean(legacy.comfyThinking?.trim());
  const hasCommon = Boolean(legacy.jailbreak?.trim()) || Boolean(legacy.prefill?.trim());

  if (hasNaiSpec || (hasCommon && (backend === 'nai' || !hasComfySpec))) {
    const p = clonePromptPreset(BUILTIN_NAI_SINGLE_PRESET, '我的 NAI 单图预设');
    p.id = 'preset_migrated_nai';
    for (const e of p.entries) {
      if (e.id === 'jb' && legacy.jailbreak?.trim()) e.content = legacy.jailbreak;
      if (e.id === 'spec' && legacy.naiV5Spec?.trim()) e.content = legacy.naiV5Spec;
      if (e.id === 'thinking' && legacy.naiV5Thinking?.trim()) e.content = legacy.naiV5Thinking;
      if (e.id === 'prefill' && legacy.prefill?.trim()) e.content = legacy.prefill;
    }
    migrated.push(p);
  }

  if (hasComfySpec || (hasCommon && (backend === 'comfyui' || !hasNaiSpec))) {
    const p = clonePromptPreset(BUILTIN_COMFY_SINGLE_PRESET, '我的 ComfyUI 预设');
    p.id = 'preset_migrated_comfy';
    for (const e of p.entries) {
      if (e.id === 'jb' && legacy.jailbreak?.trim()) e.content = legacy.jailbreak;
      if (e.id === 'spec' && legacy.comfySpec?.trim()) e.content = legacy.comfySpec;
      if (e.id === 'thinking' && legacy.comfyThinking?.trim()) e.content = legacy.comfyThinking;
      if (e.id === 'prefill' && legacy.prefill?.trim()) e.content = legacy.prefill;
    }
    migrated.push(p);
  }

  return migrated;
}

export function normalizePromptPresets(
  rawPresets: unknown,
  activeId: unknown,
  backend: BackendId,
  comicMode = false,
  legacyPrompts?: Partial<{
    jailbreak?: string;
    naiV5Spec?: string;
    naiV5Thinking?: string;
    comfySpec?: string;
    comfyThinking?: string;
    prefill?: string;
  }>,
  rawActiveMap?: unknown,
): { presets: PromptPreset[]; activePresetId: string; activePresetMap: Record<string, string> } {
  const list: PromptPreset[] = [];
  if (Array.isArray(rawPresets)) {
    for (let i = 0; i < rawPresets.length; i += 1) {
      const item = rawPresets[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const o = item as Record<string, unknown>;

      const isBuiltin = typeof o.id === 'string' && isBuiltinPromptPreset(o.id);
      const defaultName = isBuiltin
        ? (BUILTIN_PROMPT_PRESETS.find(p => p.id === o.id)?.name ?? '官方预设')
        : `自定义预设 ${i + 1}`;

      const id = typeof o.id === 'string' && o.id.trim() ? o.id.trim() : `preset_${Date.now()}_${i}`;
      const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : defaultName;
      const b: BackendId = o.backend === 'comfyui' ? 'comfyui' : 'nai';
      const m: 'single' | 'comic' = o.mode === 'comic' ? 'comic' : 'single';
      const builtin = isBuiltin || o.builtin === true;

      const entries: PromptEntry[] = [];
      if (Array.isArray(o.entries)) {
        for (let j = 0; j < o.entries.length; j += 1) {
          const entry = normalizePromptEntry(o.entries[j], j);
          if (entry) entries.push(entry);
        }
      }
      list.push({ id, name, backend: b, mode: m, builtin, entries });
    }
  }

  // 存量老配置且从未建立过 presets 数组时,将自定义 prompts 迁移为一套用户预设
  if (!list.length && legacyPrompts) {
    const migrated = migrateLegacyPrompts(legacyPrompts, backend);
    list.push(...migrated);
  }

  const activePresetMap: Record<string, string> =
    rawActiveMap && typeof rawActiveMap === 'object' && !Array.isArray(rawActiveMap)
      ? (rawActiveMap as Record<string, string>)
      : {};

  const active = resolveActivePromptPreset(
    list,
    typeof activeId === 'string' ? activeId : undefined,
    backend,
    comicMode,
    activePresetMap,
  );

  return { presets: list, activePresetId: active.id, activePresetMap };
}
