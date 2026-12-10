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
    expect(out.base).toContain('speech bubble on the right with text: 晚上好。');
    expect(out.base).toContain('speech bubble with text: ……推荐信我看过了。');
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

  it('includeBox 时才把 box 拼进 base', () => {
    const out = compileComicV1(page(), { textMode: 'overlay', includeBox: true });
    expect(out.base).toContain('panel 1 (top left): the catboy bowing');
    expect(out.base).toContain('panel 3 (middle): close-up of the catboy');
  });

  it('page.texts 和 texts.layout：draw 才拼，overlay 不拼', () => {
    const p = page();
    p.page.texts = [{ text: '那天的雨一直没停。', kind: 'narration', layout: 'horizontal' }];
    p.panels[0].texts = [
      { text: '晚上好。', kind: 'speech', side: 'right', layout: 'vertical' },
    ];
    const draw = compileComicV1(p, { textMode: 'draw' });
    expect(draw.base).toContain('page text: narration box, horizontal text with text: 那天的雨一直没停。');
    expect(draw.base).toContain('speech bubble on the right, vertical text with text: 晚上好。');

    const overlay = compileComicV1(p, { textMode: 'overlay' });
    expect(overlay.base).not.toContain('那天的雨');
    expect(overlay.base).not.toContain('晚上好');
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
