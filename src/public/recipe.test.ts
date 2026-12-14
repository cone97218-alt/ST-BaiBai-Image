import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requestCompletion, requestViaMainApi } from '@/api/client';
import { parseImagePlan } from '@/autoTag/protocol';
import { BUILTIN_NAI_SINGLE_PRESET } from '@/autoTag/promptPresets';
import { deleteImageFileOnly, saveExternalImage } from '@/floor/storage';
import { backendStatus, decideSeed, generateImage } from '@/generate';
import { settings } from '@/state/settings';
import { generateFromRecipe, listArtists, listPromptPresets } from './recipe';

vi.mock('@/api/client', () => ({
  requestCompletion: vi.fn(),
  requestViaMainApi: vi.fn(),
}));

vi.mock('@/autoTag/prompt', () => ({
  autoTagProfile: () => ({ naiCharPrompts: true, nl: false, lockedSize: null }),
  buildAutoTagMessages: vi.fn(async () => [{ role: 'user', content: 'x' }]),
}));

vi.mock('@/autoTag/protocol', async importOriginal => ({
  ...(await importOriginal<typeof import('@/autoTag/protocol')>()),
  parseImagePlan: vi.fn(),
}));

vi.mock('@/autoTag/comicProtocol', () => ({ parseComicPlan: vi.fn() }));

vi.mock('@/autoTag/bookMemory', () => ({ readBookMemory: vi.fn(() => null) }));

vi.mock('@/autoTag/charAnchors', () => ({
  resolveCharAnchors: vi.fn(() => ({ text: null, entries: [] })),
  planChangeOps: vi.fn(() => []),
  applyPositionedCharRefs: vi.fn((text: string) => ({ text, unknown: [] })),
}));

vi.mock('@/state/charTags', () => ({
  BBI_CHAR_EXTRA_KEY: 'bbiCharChanges',
  charTagsBeforeFloor: vi.fn(() => []),
  lockedCharTagNames: vi.fn(() => new Set()),
  charTagLib: { entries: [] },
  applyCharTagOps: vi.fn((entries: unknown[]) => entries),
  makeCharTagFloorDelta: vi.fn((ops: unknown[], swipe: number) => (ops.length ? { v: 1, swipe, ops } : undefined)),
  readCharTagFloorDelta: vi.fn(() => null),
  recomputeCharTags: vi.fn(),
  upsertCharTag: vi.fn(() => true),
}));

vi.mock('@/floor/storage', () => ({
  saveExternalImage: vi.fn(async () => '/user/images/柏宝绘_画卷_test/one.png'),
  deleteImageFileOnly: vi.fn(async () => true),
}));

vi.mock('@/generate', () => ({
  backendStatus: vi.fn(),
  decideSeed: vi.fn(() => 4242),
  generateImage: vi.fn(),
}));

vi.mock('@/backends/nai', () => ({
  BUILTIN_NAI_ARTISTS: [],
  NaiError: class NaiError extends Error {},
}));

vi.mock('@/st/context', () => ({
  getContext: () => ({ chat: [{ mes: 'story text', is_user: false }], name1: '用户' }),
  isAiStoryMessage: (message: any) => Boolean(message?.mes && !message.is_user),
}));

vi.mock('@/state/settings', () => ({
  settings: {
    defaultBackend: 'nai',
    autoTag: {
      presets: [],
      activePresetId: '',
      minImages: 1,
      maxImages: 4,
      contextMessages: 2,
      retryCount: 0,
      comicMode: false,
    },
    nai: { artistPresets: [] },
    excludes: { customStripTags: [] },
  },
  getTagGenChannel: () => null,
}));

function fakeResult() {
  return { url: 'data:image/png;base64,AAAA', filename: 'one.png', format: 'png', revoke: vi.fn() };
}

function fakeMeta() {
  return {
    backend: 'nai' as const,
    model: 'nai-diffusion-4-5-full',
    width: 832,
    height: 1216,
    positive: '',
    negative: '',
    artist: null,
    vibes: [],
    params: {},
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(backendStatus).mockReturnValue({
    backend: 'nai',
    configured: true,
    model: 'nai-diffusion-4-5-full',
    supportsCharacters: true,
    reason: '',
  });
  vi.mocked(generateImage).mockResolvedValue({
    result: fakeResult(),
    seed: 4242,
    size: 'portrait',
    backend: 'nai',
    charactersApplied: false,
    meta: fakeMeta(),
  });
  vi.mocked(parseImagePlan).mockReturnValue({
    images: [
      {
        position: 'P1',
        sourceLine: 0,
        tag: '1girl, night',
        nl: 'a girl at night',
        negative: '',
        characters: [],
        size: 'portrait',
      },
    ],
    changes: [],
  });
  vi.mocked(requestCompletion).mockImplementation(async (_channel, _messages, opts) => {
    opts?.validate?.('<image>ok</image>');
    return 'ok';
  });
  vi.mocked(requestViaMainApi).mockImplementation(async (_messages, opts) => {
    opts?.validate?.('<image>ok</image>');
    return 'ok';
  });
});

describe('画卷公开接口', () => {
  it('lists built-in presets and never leaks the entries body', () => {
    const list = listPromptPresets();
    expect(list.some((preset) => preset.id === BUILTIN_NAI_SINGLE_PRESET.id)).toBe(true);
    expect(list[0]).not.toHaveProperty('entries');
  });

  it('returns no artists when the user library is empty and there are no built-ins', () => {
    expect(listArtists()).toEqual([]);
  });

  it('runs the preset + artist pipeline, saves to the scroll folder, and leaves settings alone', async () => {
    (settings.nai as any).activeArtistId = 'art_current';

    const result = await generateFromRecipe({
      floors: [0],
      presetId: BUILTIN_NAI_SINGLE_PRESET.id,
      artistId: 'art_scroll',
      group: '画卷_测试',
    });

    expect(result.pages).toHaveLength(1);
    expect(result.pages[0].path).toBe('/user/images/柏宝绘_画卷_test/one.png');
    expect(result.pages[0].prompt).toContain('<bbi_image>1girl, night');
    expect(vi.mocked(generateImage).mock.calls[0][0].artistId).toBe('art_scroll');
    expect(vi.mocked(saveExternalImage).mock.calls[0][0]).toBe('画卷_测试');
    expect((settings.nai as any).activeArtistId).toBe('art_current');
  });

  it('rejects a preset whose backend does not match the current backend', async () => {
    const comfyPreset = listPromptPresets().find((preset) => preset.backend === 'comfyui');
    expect(comfyPreset).toBeTruthy();
    await expect(
      generateFromRecipe({ floors: [0], presetId: comfyPreset!.id }),
    ).rejects.toMatchObject({ code: 'invalid_args' });
  });

  it('给了 plan 就跳过 LLM，并从 startIndex 开始逐页回调', async () => {
    const onPlan = vi.fn();
    const onPage = vi.fn();
    const plan = {
      pages: ['a', 'b', 'c'].map((tag) => ({
        tag,
        nl: '',
        negative: '',
        characters: [],
        size: 'portrait' as const,
      })),
    };

    const result = await generateFromRecipe(
      {
        floors: [0],
        presetId: BUILTIN_NAI_SINGLE_PRESET.id,
        plan,
        startIndex: 1,
      },
      { onPlan, onPage },
    );

    expect(requestCompletion).not.toHaveBeenCalled();
    expect(onPlan).toHaveBeenCalledTimes(1);
    expect(onPage).toHaveBeenCalledTimes(2);
    expect(result.pages).toHaveLength(2);
    expect(result.plan?.pages).toHaveLength(3);
  });

  it('接受一段现成文字，一次出多张并带回 P 位置', async () => {
    vi.mocked(parseImagePlan).mockReturnValue({
      images: [
        { position: 'P1', sourceLine: 0, tag: '1girl, rain', nl: '', negative: '', characters: [], size: 'landscape' },
        { position: 'P2', sourceLine: 1, tag: 'store, night', nl: '', negative: '', characters: [], size: 'landscape' },
      ],
      changes: [],
    });

    const result = await generateFromRecipe({
      text: '雨敲在窗上。\n林夏说：你终于接了。',
      presetId: BUILTIN_NAI_SINGLE_PRESET.id,
      minPages: 2,
      maxPages: 2,
      anchorFloor: 0,
    });

    expect(parseImagePlan).toHaveBeenCalledWith(expect.any(String), expect.any(Array), 2, 2);
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0].position).toBe('P1');
    expect(result.plan?.pages[0].position).toBe('P1');
    expect(result.plan?.pages[1].position).toBe('P2');
  });

  it('中途失败时保留已画页，不再清理落盘文件', async () => {
    vi.mocked(generateImage)
      .mockResolvedValueOnce({
        result: fakeResult(),
        seed: 4242,
        size: 'portrait',
        backend: 'nai',
        charactersApplied: false,
        meta: fakeMeta(),
      })
      .mockRejectedValueOnce(new Error('第 2 页失败'));

    const onPage = vi.fn();
    const plan = {
      pages: ['a', 'b'].map((tag) => ({
        tag,
        nl: '',
        negative: '',
        characters: [],
        size: 'portrait' as const,
      })),
    };

    await expect(
      generateFromRecipe(
        { floors: [0], presetId: BUILTIN_NAI_SINGLE_PRESET.id, plan },
        { onPage },
      ),
    ).rejects.toMatchObject({ savedPages: 1 });
    expect(onPage).toHaveBeenCalledTimes(1);
    expect(vi.mocked(saveExternalImage)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deleteImageFileOnly)).not.toHaveBeenCalled();
  });

  it('新建角色 changes 会绑定到来源楼层与 swipe 并刷新角色管理库', async () => {
    const { planChangeOps } = await import('@/autoTag/charAnchors');
    const { makeCharTagFloorDelta, recomputeCharTags } = await import('@/state/charTags');
    const createdEntry = {
      name: '小雪',
      fields: {
        fandom: '',
        sex: '1girl',
        hair: 'long silver hair',
        eyes: 'blue eyes',
        skin: '',
        body: '',
        extra: '',
        outfit: '',
      },
      raw: '',
      nl: 'A girl with long silver hair and blue eyes.',
      source: 'ai' as const,
      desc: '',
      history: [],
    };
    const op = {
      kind: 'new' as const,
      name: '小雪',
      fields: createdEntry.fields,
      raw: '',
      nl: createdEntry.nl,
      source: 'ai' as const,
      desc: '',
      reason: '首次出场建档',
      at: 1,
    };
    vi.mocked(planChangeOps).mockReturnValueOnce([{ op, sourceLine: 0 }]);
    vi.mocked(parseImagePlan).mockReturnValueOnce({
      images: [
        {
          position: 'P1',
          sourceLine: 0,
          tag: '1girl, smile',
          nl: '',
          negative: '',
          characters: [],
          size: 'portrait',
        },
      ],
      changes: [
        {
          name: '小雪',
          field: 'new',
          value: JSON.stringify(createdEntry.fields),
          nl: createdEntry.nl,
          reason: '首次出场建档',
          position: 'P1',
          sourceLine: 0,
        },
      ],
    });
    vi.mocked(generateImage).mockResolvedValueOnce({
      result: fakeResult(),
      seed: 4242,
      size: 'portrait',
      backend: 'nai',
      charactersApplied: false,
      meta: fakeMeta(),
    });

    await generateFromRecipe({
      floors: [0],
      presetId: BUILTIN_NAI_SINGLE_PRESET.id,
    });

    expect(makeCharTagFloorDelta).toHaveBeenCalledWith([op], 0);
    expect(recomputeCharTags).toHaveBeenCalled();
  });
});
