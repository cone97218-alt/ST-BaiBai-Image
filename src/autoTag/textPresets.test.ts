import { describe, expect, it } from 'vitest';

import {
  BUILTIN_TEXT_PRESETS,
  cloneTextPromptPreset,
  isBuiltinTextPreset,
  newTextPromptPreset,
  normalizeTextPromptPresets,
  resolveActiveTextPreset,
} from './textPresets';

describe('文字预设', () => {
  it('内置预设带有 target 插槽和输出契约', () => {
    expect(BUILTIN_TEXT_PRESETS.length).toBeGreaterThanOrEqual(4);
    for (const preset of BUILTIN_TEXT_PRESETS) {
      expect(preset.builtin).toBe(true);
      expect(
        preset.entries.some(
          entry => entry.kind === 'text' && String(entry.content ?? '').includes('{{@target}}'),
        ),
      ).toBe(true);
      expect(preset.entries.some(entry => entry.kind === 'text' && entry.id === 'contract')).toBe(true);
    }
  });

  it('新建与克隆都不会共享 entries 引用', () => {
    const a = newTextPromptPreset('A');
    const b = cloneTextPromptPreset(a, 'B');
    expect(a.id).not.toBe(b.id);
    a.entries[0].name = '改过了';
    expect(b.entries[0].name).not.toBe('改过了');
  });

  it('内置 id 能识别，用户 id 不会误判', () => {
    expect(isBuiltinTextPreset(BUILTIN_TEXT_PRESETS[0].id)).toBe(true);
    expect(isBuiltinTextPreset('text_preset_custom')).toBe(false);
  });

  it('回灌时丢弃脏条目、补全输出类型', () => {
    const { presets } = normalizeTextPromptPresets(
      [
        {
          id: 'text_preset_x',
          name: 'X',
          output: 'text',
          entries: [
            { id: 'ok', name: '正常', enabled: true, role: 'system', kind: 'text', content: 'hi' },
            null,
          ],
        },
        { bad: true },
      ],
      'text_preset_x',
    );
    expect(presets).toHaveLength(1);
    expect(presets[0].output).toBe('text');
    expect(presets[0].entries).toHaveLength(1);
  });

  it('激活项优先，找不到时回落用户第一条 / 内置第一条', () => {
    const custom = newTextPromptPreset('自定义');
    expect(resolveActiveTextPreset([custom], custom.id).id).toBe(custom.id);
    expect(resolveActiveTextPreset([custom], 'missing').id).toBe(custom.id);
    expect(resolveActiveTextPreset([], '').id).toBe(BUILTIN_TEXT_PRESETS[0].id);
  });
});
