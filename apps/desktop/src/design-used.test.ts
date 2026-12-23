import { describe, expect, it } from 'vitest';
import { parseDesign, type DesignDoc } from './design-format';
import { styleFromColor, usedColors } from './design-used';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };
const doc = () => read({
  version: 1, styles: [{ name: 'Ink', color: '#111111' }],
  frames: [{ id: 'f', name: 'Home', w: 100, h: 100, fill: '#ffffff', children: [
    { id: 'a', type: 'rect', w: 10, h: 10, fill: '#FF8800' },
    { id: 'b', type: 'ellipse', w: 10, h: 10, fill: '#ff8800' },
    { id: 'c', type: 'text', text: 'Hi', color: 'style:Ink', fill: 'transparent' },
    { id: 'd', type: 'rect', w: 10, h: 10, fill: '#00ff00', hidden: true },
  ] }],
});

describe('the colors a design is drawn with', () => {
  it('are counted by the layers that show them, the most used first', () => {
    const used = usedColors(doc());
    expect(used.map((u) => [u.color, u.ids, u.style])).toEqual([['#ff8800', ['a', 'b'], undefined], ['#111111', ['c'], 'Ink']]);
  });

  it('become a style that every layer using them follows', () => {
    const d = doc();
    expect(styleFromColor(d, '#ff8800')).toBe('Color 2');
    expect(d.frames[0]!.children.slice(0, 2).map((n) => n.fill)).toEqual(['style:Color 2', 'style:Color 2']);
    expect(usedColors(d)[0]).toMatchObject({ color: '#ff8800', count: 2, style: 'Color 2' });
  });
});
