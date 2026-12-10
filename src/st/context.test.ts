import { describe, expect, it } from 'vitest';

import { isAiStoryMessage, isStoryMessage, resolveUserName, type STMessage, type STContext } from '@/st/context';

function msg(over: Partial<STMessage> = {}): STMessage {
  return { name: 'Char', is_user: false, is_system: false, mes: '她推开门。', ...over };
}

function ctx(over: Partial<STContext> = {}): STContext {
  return {
    chat: [],
    chatMetadata: {},
    name1: 'User',
    name2: 'Char',
    getCurrentChatId: () => 'chat-a',
    getRequestHeaders: () => ({}),
    saveMetadataDebounced: () => undefined,
    saveChat: async () => undefined,
    eventSource: { on: () => undefined },
    eventTypes: {
      USER_MESSAGE_RENDERED: 'user',
      CHARACTER_MESSAGE_RENDERED: 'character',
      MESSAGE_SENT: 'sent',
      GENERATION_STARTED: 'started',
      GENERATION_ENDED: 'ended',
      CHAT_CHANGED: 'changed',
      MESSAGE_EDITED: 'edited',
      MESSAGE_UPDATED: 'updated',
      MESSAGE_SWIPED: 'swiped',
      MESSAGE_DELETED: 'deleted',
    },
    ...over,
  };
}

describe('resolveUserName', () => {
  it('prefers the host macro, which is what the chat UI shows', () => {
    const context = ctx({ name1: '旧名', substituteParams: () => '小雪' });
    expect(resolveUserName(context)).toBe('小雪');
  });

  it('ignores a literal macro echo from hosts that do not know {{user}}', () => {
    const context = ctx({ name1: '阿黛尔', substituteParams: (text: string) => text });
    expect(resolveUserName(context)).toBe('阿黛尔');
  });

  it('falls back to name1 when the macro expands to an empty string', () => {
    // 这就是实测里那一档：宿主把 {{user}} 展开成空，提示词里凭空少一个人
    const context = ctx({ name1: '阿黛尔', substituteParams: () => '' });
    expect(resolveUserName(context)).toBe('阿黛尔');
  });

  it('falls back to the last user floor name when name1 is blank too', () => {
    const context = ctx({
      name1: '',
      chat: [
        msg({ is_user: true, name: '旧名', mes: '旧' }),
        msg({ is_user: true, name: '小雪', mes: '新' }),
        msg({ mes: '她推开门。' }),
      ],
      substituteParams: () => '',
    });
    expect(resolveUserName(context)).toBe('小雪');
  });

  it('falls back to 「主角」 when nothing resolves', () => {
    expect(resolveUserName(ctx({ name1: '', substituteParams: () => '' }))).toBe('主角');
    expect(resolveUserName(null)).toBe('主角');
  });
});

describe('isStoryMessage', () => {
  it('accepts ordinary AI and user floors', () => {
    expect(isStoryMessage(msg())).toBe(true);
    expect(isStoryMessage(msg({ is_user: true, name: 'User' }))).toBe(true);
  });

  it('accepts a floor hidden by /hide — is_system alone is not a system message', () => {
    // ST 的 /hide 只翻 is_system、不碰 extra(chats.js hideChatMessageRange),
    // 语义是「不进提示词」而非「不是剧情」。楼层按钮与自动 tag 都得照跑。
    expect(isStoryMessage(msg({ is_system: true }))).toBe(true);
  });

  it('rejects real ST system messages (they carry a string extra.type)', () => {
    expect(isStoryMessage(msg({ is_system: true, extra: { type: 'narrator' } }))).toBe(false);
    expect(isStoryMessage(msg({ is_system: true, extra: { type: 'comment' } }))).toBe(false);
  });

  it('ignores extra.type on a floor that is not is_system', () => {
    // /role assistant 会 delete extra.type,但历史消息里可能有残留;is_system=false 时不算系统楼
    expect(isStoryMessage(msg({ extra: { type: 'narrator' } }))).toBe(true);
  });

  it('rejects missing, empty and blank text', () => {
    expect(isStoryMessage(undefined)).toBe(false);
    expect(isStoryMessage(msg({ mes: '' }))).toBe(false);
    expect(isStoryMessage(msg({ mes: '  \n ' }))).toBe(false);
    expect(isStoryMessage(msg({ mes: undefined as unknown as string }))).toBe(false);
  });
});

describe('isAiStoryMessage', () => {
  it('is isStoryMessage minus user floors', () => {
    expect(isAiStoryMessage(msg())).toBe(true);
    expect(isAiStoryMessage(msg({ is_system: true }))).toBe(true);
    expect(isAiStoryMessage(msg({ is_user: true }))).toBe(false);
    expect(isAiStoryMessage(msg({ is_system: true, extra: { type: 'narrator' } }))).toBe(false);
    expect(isAiStoryMessage(undefined)).toBe(false);
  });
});
