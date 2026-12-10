import { afterEach, describe, expect, it, vi } from 'vitest';

import type { STContext, STMessage } from '@/st/context';

/**
 * 漫画楼层公开接口。
 *
 * 这里的核心不是“能不能解析”，而是**第三方能不能拿到干净的东西**：
 * 每一页有整页 tag、每格描述、每格台词、落盘路径；不是漫画页的楼层不出现；
 * 返回的是深拷贝，改它不影响聊天里的原文。
 */

const chat: STMessage[] = [];
let currentChatId: string | null = 'chat-comic';

vi.mock('@/st/context', async importOriginal => {
  const actual = await importOriginal<typeof import('@/st/context')>();
  return {
    ...actual,
    getContext: () =>
      ({
        chat,
        chatMetadata: {},
        name1: '玩家',
        name2: '小雪',
        getCurrentChatId: () => currentChatId,
        getRequestHeaders: () => ({}),
        saveMetadataDebounced: () => undefined,
        saveChat: async () => undefined,
        eventSource: { on: () => undefined },
        eventTypes: {},
      }) as unknown as STContext,
  };
});

vi.mock('@/version', () => ({ PLUGIN_VERSION: '0.0.0-test' }));

const { getComicFloor, listComicFloors } = await import('@/public/comic');

/** 一页漫画的 tag 原文，形状与插件写回正文的一致。 */
function comicTag(options: { base?: string; panelText?: string; withComic?: boolean } = {}): string {
  const base = options.base ?? 'rating:general, 1girl, comic, multiple panels, diagonal split, indoors';
  const text = options.panelText ?? '「晚上好。」';
  const comic = options.withComic === false
    ? ''
    : `<comic>${JSON.stringify({
        format: 'nai5-comic',
        page: { base: `${base}\nText: 窗外的风声`, non_character: '', position: 'P2' },
        panels: [
          {
            id: 'P1',
            description: 'top left, close-up, looking away',
            non_character: '',
            characters: [
              { character_id: '小雪', positive: `girl, long black hair, smile\nText: ${text}`, negative: 'blonde hair' },
            ],
          },
          {
            id: 'P2',
            description: 'bottom half, wide shot',
            non_character: 'SFX: ドキッ',
            characters: [],
          },
        ],
      })}</comic>`;
  return `<bbi_image>${base}<characters>[{"name":"小雪","tag":"girl, long black hair","nl":""}]</characters>${comic}<size>portrait</size></bbi_image>`;
}

function message(over: Partial<STMessage> & { extra?: Record<string, unknown> } = {}): STMessage {
  return {
    name: '小雪',
    is_user: false,
    is_system: false,
    mes: '她推开门。',
    swipe_id: 0,
    ...over,
  } as STMessage;
}

afterEach(() => {
  chat.length = 0;
  currentChatId = 'chat-comic';
});

describe('public comic floors', () => {
  it('returns one page with整页 tag、每格描述、台词与落盘路径', () => {
    const tag = comicTag();
    chat.push(
      message({
        mes: `她推开门。\n${tag}`,
        extra: {
          bbiImage: {
            0: { 小雪: [{ path: '/user/images/柏宝绘_小雪/a.png', prompt: tag, seed: 1234, slotSeq: 0 }] },
          },
        },
      }),
    );

    const list = listComicFloors();
    expect(list.apiVersion).toBe(1);
    expect(list.chatId).toBe('chat-comic');
    expect(list.scanned).toBe(1);
    expect(list.floors).toHaveLength(1);

    const floor = list.floors[0];
    expect(floor.floor).toBe(0);
    expect(floor.name).toBe('小雪');
    expect(floor.swipeId).toBe(0);
    expect(floor.pages).toHaveLength(1);

    const page = floor.pages[0];
    expect(page.base).toContain('comic, multiple panels, diagonal split');
    // 整页那句「Text:」被切到 pageTexts，不再留在 base 里
    expect(page.base).not.toContain('Text:');
    expect(page.pageTexts).toEqual(['窗外的风声']);
    expect(page.position).toBe('P2');
    expect(page.size).toBe('portrait');
    expect(page.imagePath).toBe('/user/images/柏宝绘_小雪/a.png');
    expect(page.seed).toBe(1234);

    expect(page.panels).toHaveLength(2);
    expect(page.panels[0].description).toBe('top left, close-up, looking away');
    expect(page.panels[0].characters[0].positive).toBe('girl, long black hair, smile');
    expect(page.panels[0].characters[0].negative).toBe('blonde hair');
    expect(page.panels[0].texts).toEqual(['「晚上好。」']);
    expect(page.panels[1].texts).toEqual([]);
    expect(page.panels[1].nonCharacter).toBe('SFX: ドキッ');
    // raw 是深拷贝：改它不影响返回值的下一次读取
    (page.raw as { format: string }).format = 'mutated';
    expect(getComicFloor(0)!.pages[0].raw).toMatchObject({ format: 'nai5-comic' });
  });

  it('skips floors without comic blocks, and floors with only illustration tags', () => {
    chat.push(message({ mes: '没有图的楼' }));
    chat.push(message({ mes: `插画楼\n${comicTag({ withComic: false })}` }));
    chat.push(message({ mes: `漫画楼\n${comicTag()}` }));

    const list = listComicFloors();
    expect(list.scanned).toBe(3);
    expect(list.floors.map(f => f.floor)).toEqual([2]);
  });

  it('reads every page of a multi-page floor in text order', () => {
    const first = comicTag({ base: 'comic, multiple panels, diagonal split' });
    const second = comicTag({ base: 'comic, multiple views, borderless panels, montage' });
    chat.push(message({ mes: `${first}\n${second}` }));

    const floor = getComicFloor(0)!;
    expect(floor.pages).toHaveLength(2);
    expect(floor.pages[0].base).toContain('diagonal split');
    expect(floor.pages[1].base).toContain('borderless panels');
  });

  it('falls back to extra.bbiImage prompts when the floor text no longer carries the tag', () => {
    // 正文被别的插件清过 / 被编辑过，但图还在 extra 里 —— 不能整个漏掉
    const tag = comicTag({ base: 'comic, multiple panels, zoom layer' });
    chat.push(
      message({
        mes: '这一楼的正文已经被清理成纯文字了。',
        extra: {
          bbiImage: {
            0: { 小雪: [{ path: '/user/images/柏宝绘_小雪/b.png', prompt: tag, seed: 99, slotSeq: 0 }] },
          },
        },
      }),
    );

    const floor = getComicFloor(0)!;
    expect(floor.pages).toHaveLength(1);
    expect(floor.pages[0].base).toContain('zoom layer');
    expect(floor.pages[0].imagePath).toBe('/user/images/柏宝绘_小雪/b.png');
    expect(floor.pages[0].seed).toBe(99);
  });

  it('does not double count a page that exists in both places', () => {
    const tag = comicTag();
    chat.push(
      message({
        mes: `她推开门。\n${tag}`,
        extra: {
          bbiImage: {
            0: { 小雪: [{ path: '/user/images/柏宝绘_小雪/c.png', prompt: tag, seed: 1, slotSeq: 0 }] },
          },
        },
      }),
    );
    expect(getComicFloor(0)!.pages).toHaveLength(1);
    expect(getComicFloor(0)!.pages[0].imagePath).toBe('/user/images/柏宝绘_小雪/c.png');
  });

  it('returns null for floors without comics and for out-of-range floors', () => {
    chat.push(message({ mes: '普通楼' }));
    expect(getComicFloor(0)).toBeNull();
    expect(getComicFloor(9)).toBeNull();
    expect(getComicFloor(-1)).toBeNull();
  });
});
