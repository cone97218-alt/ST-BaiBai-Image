import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requestCompletion, requestViaMainApi } from '@/api/client';
import { buildTextMessages } from '@/autoTag/textPrompt';
import { getTagGenChannel, settings } from '@/state/settings';
import { generateText, listTextPresets } from './text';
import {
  createTextPreset,
  deleteTextPreset,
  getTextPreset,
  resetTextPreset,
  saveTextPreset,
} from './text';

const { channel, state } = vi.hoisted(() => ({
  channel: { id: 'ch_1', name: '副 API', url: 'https://example.com/v1', model: 'cheap-model' },
  state: { textGen: { presets: [] as unknown[], activePresetId: '' } },
}));

vi.mock('@/api/client', () => ({
  requestCompletion: vi.fn(async () => '{"title":"test"}'),
  requestViaMainApi: vi.fn(async () => 'plain text'),
}));

vi.mock('@/autoTag/textPrompt', () => ({
  buildTextMessages: vi.fn(async () => ({
    messages: [{ role: 'user', content: 'brief' }],
    anchorFloor: 0,
    sourceText: '',
  })),
}));

vi.mock('@/st/context', () => ({
  getContext: () => ({ chat: [{ mes: 'hello' }], name1: '用户', name2: '角色' }),
}));

vi.mock('@/state/settings', () => ({
  settings: state,
  getTagGenChannel: vi.fn(() => channel),
}));

describe('文字预设公开接口', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.textGen = { presets: [], activePresetId: '' };
    vi.mocked(getTagGenChannel).mockReturnValue(channel as never);
  });

  it('内置文字预设始终可列，且默认不含用户预设', () => {
    const list = listTextPresets();
    expect(list.length).toBeGreaterThanOrEqual(4);
    expect(list.every(preset => preset.builtin)).toBe(true);
    expect(list.some(preset => preset.id === 'builtin_text_radio')).toBe(true);
  });

  it('用户预设会出现在列表里，并标记为非内置', () => {
    state.textGen = {
      presets: [
        {
          id: 'text_preset_custom',
          name: '我的预设',
          output: 'json',
          entries: [{ id: 'e1', name: '规则', enabled: true, role: 'system', kind: 'text', content: 'x' }],
        },
      ],
      activePresetId: 'text_preset_custom',
    };
    const list = listTextPresets();
    const custom = list.find(preset => preset.id === 'text_preset_custom');
    expect(custom).toBeTruthy();
    expect(custom?.builtin).toBe(false);
  });

  it('默认走副 API，并返回模型名', async () => {
    const result = await generateText({ presetId: 'builtin_text_radio', brief: '雨夜便利店' });
    expect(requestCompletion).toHaveBeenCalledTimes(1);
    expect(requestViaMainApi).not.toHaveBeenCalled();
    expect(result.channel).toBe('sub');
    expect(result.model).toBe('cheap-model');
    expect(result.text).toContain('title');
  });

  it('可以显式切到酒馆主 API', async () => {
    const result = await generateText({
      presetId: 'builtin_text_radio',
      brief: '雨夜便利店',
      channel: 'main',
    });
    expect(requestViaMainApi).toHaveBeenCalledTimes(1);
    expect(requestCompletion).not.toHaveBeenCalled();
    expect(result.channel).toBe('main');
  });

  it('副 API 没指派时给出明确的 not_configured', async () => {
    vi.mocked(getTagGenChannel).mockReturnValue(null as never);
    await expect(
      generateText({ presetId: 'builtin_text_radio', brief: 'x' }),
    ).rejects.toMatchObject({ code: 'not_configured' });
    expect(buildTextMessages).not.toHaveBeenCalled();
  });

  it('未知预设直接报 invalid_args', async () => {
    await expect(
      generateText({ presetId: 'nope', brief: 'x' }),
    ).rejects.toMatchObject({ code: 'invalid_args' });
  });

  it('可以读出内置预设的完整条目', () => {
    const preset = getTextPreset('builtin_text_radio');
    expect(preset?.builtin).toBe(true);
    expect(preset?.entries.length).toBeGreaterThan(3);
    expect(
      preset?.entries.some(entry => String(entry.content ?? '').includes('{{@target}}')),
    ).toBe(true);
  });

  it('保存用户预设会写入设置并激活', () => {
    const saved = saveTextPreset({
      id: 'text_preset_edit',
      name: '我的稿',
      builtin: false,
      output: 'json',
      entries: [
        {
          id: 'rule',
          name: '规则',
          enabled: true,
          role: 'system',
          kind: 'text',
          content: '写一段雨夜。',
        },
      ],
    });
    expect(saved.id).toBe('text_preset_edit');
    expect(saved.builtin).toBe(false);
    expect(state.textGen.activePresetId).toBe('text_preset_edit');
    expect((state.textGen.presets as Array<{ name: string }>)[0]?.name).toBe('我的稿');
  });

  it('新建的预设不是内置，且不会被当成可删除的内置预设', () => {
    const created = createTextPreset('新预设', 'builtin_text_radio');
    expect(created.builtin).toBe(false);
    expect(created.id).not.toBe('builtin_text_radio');
    expect(deleteTextPreset(created.id)).toBe(true);
    expect(getTextPreset(created.id)).toBeNull();
  });

  it('内置预设不能删除，但可以重置', () => {
    expect(deleteTextPreset('builtin_text_radio')).toBe(false);
    const restored = resetTextPreset('builtin_text_radio');
    expect(restored?.builtin).toBe(true);
    expect(
      restored?.entries.some(entry => String(entry.content ?? '').includes('{{@target}}')),
    ).toBe(true);
  });
});
