import { describe, expect, it } from 'vitest';
import { compileComicV1 } from './comicCompile';
import type { ComicPageV1 } from './comicProtocol';

function page(): ComicPageV1 {
  return {
    format: 'nai5-comic',
    version: 1,
    page: { base: 'comic, 4 panels, full color' },
    characters: [
      { id: 'C1', positive: 'boy, catboy, amber eyes', negative: 'dog ears' },
      { id: 'C2', positive: 'boy, blond hair, blue eyes' },
    ],
    panels: [
      {
        id: 'P1',
        box: 'top left',
        description: 'the catboy bowing',
        cast: ['C1'],
        texts: [{ text: '晚上好。', kind: 'speech', speaker: 'C1', side: 'right' }],
      },
      {
        id: 'P2',
        box: 'top right',
        description: 'the blond noble sitting',
        cast: ['C2'],
        texts: ['……推荐信我看过了。'],
      },
      { id: 'P3', box: 'middle', description: 'close-up of the catboy', cast: ['C1'] },
    ],
  };
}

describe('compileComicV1', () => {
  it('draw 模式：逐格描述 + 对白进 base，角色一人一条', () => {
    const out = compileComicV1(page(), { textMode: 'draw' });
    expect(out.base).toContain('comic, 4 panels, full color');
    expect(out.base).toContain('panel 1: the catboy bowing');
    expect(out.base).toContain('Text (C1): 晚上好。');
    expect(out.base).toContain('Text: ……推荐信我看过了。');
    expect(out.base).not.toContain('speech bubble');
    expect(out.base).not.toContain('on the right');
    expect(out.base).not.toContain('top left');
    expect(out.characters).toHaveLength(2);
    expect(out.characters[0]).toEqual({
      positive: 'boy, catboy, amber eyes',
      negative: 'dog ears',
      center: { x: 0.5, y: 0.5 },
    });
  });

  it('overlay 模式：对白不发给 NAI，角色仍是两条', () => {
    const out = compileComicV1(page(), { textMode: 'overlay' });
    expect(out.base).toContain('panel 1: the catboy bowing');
    expect(out.base).not.toContain('晚上好');
    expect(out.base).not.toContain('推荐信');
    expect(out.characters).toHaveLength(2);
  });

  it('box 永远不拼进 base', () => {
    const out = compileComicV1(page(), { textMode: 'overlay' });
    expect(out.base).not.toContain('top left');
    expect(out.base).not.toContain('middle');
  });

  it('page.texts 和 texts：按 kind 加纯文字前缀，不拼 side/layout', () => {
    const p = page();
    p.page.texts = [{ text: '那天的雨一直没停。', kind: 'narration', layout: 'horizontal' }];
    p.panels[0].texts = [
      { text: '晚上好。', kind: 'speech', side: 'right', layout: 'vertical' },
    ];
    const draw = compileComicV1(p, { textMode: 'draw' });
    expect(draw.base).toContain('page text: Narration: 那天的雨一直没停。');
    expect(draw.base).toContain('Text: 晚上好。');
    expect(draw.base).not.toContain('narration box');
    expect(draw.base).not.toContain('vertical');

    const overlay = compileComicV1(p, { textMode: 'overlay' });
    expect(overlay.base).not.toContain('那天的雨');
    expect(overlay.base).not.toContain('晚上好');
  });

  it('thought/sfx 用纯文字前缀，并保留 speaker', () => {
    const p = page();
    p.panels[0].texts = [
      { text: '他会不会发现？', kind: 'thought', speaker: 'C1' },
      { text: '砰！', kind: 'sfx' },
    ];
    const out = compileComicV1(p, { textMode: 'draw' });
    expect(out.base).toContain('Thought (C1): 他会不会发现？');
    expect(out.base).toContain('SFX: 砰！');
    expect(out.base).not.toContain('thought bubble');
    expect(out.base).not.toContain('sound effect text');
  });

  it('最多 6 条角色，空 positive 跳过', () => {
    const many = page();
    many.characters = Array.from({ length: 8 }, (_, i) => ({
      id: `C${i + 1}`,
      positive: `girl ${i + 1}`,
    }));
    const out = compileComicV1(many);
    expect(out.characters).toHaveLength(6);
    expect(out.characters.every(c => c.positive)).toBe(true);

    many.characters[0].positive = '';
    const withEmpty = compileComicV1(many);
    expect(withEmpty.characters).toHaveLength(5);
  });
});
