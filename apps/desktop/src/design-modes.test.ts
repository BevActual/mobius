import { describe, expect, it } from 'vitest';
import { addMode, colourIn, inMode, parseDesign, removeMode, renameMode, resolveColor, writeDesign, type DesignDoc } from './design-format';
import { frameSvg } from './design-svg';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };
const FILE = {
  version: 1, modes: ['Light', 'Dark'],
  styles: [{ name: 'Paper', color: '#ffffff', modes: { Dark: '#1c1c1e' } }, { name: 'Ink', color: '#1d1d1f', modes: { Dark: '#f5f5f7' } }, { name: 'Brand', color: '#5856d6' }],
  frames: [
    { id: 'f1', name: 'Home', w: 100, h: 100, fill: 'style:Paper', children: [{ id: 't', type: 'text', text: 'Hi', color: 'style:Ink' }] },
    { id: 'f2', name: 'Home dark', mode: 'Dark', w: 100, h: 100, fill: 'style:Paper', children: [] },
    { id: 'f3', name: 'Odd', mode: 'Sepia', children: [] },
  ],
};

describe('colour modes', () => {
  it('read and write modes, style colours in each, and the mode a frame shows', () => {
    const d = read(FILE);
    expect(d.modes).toEqual(['Light', 'Dark']);
    expect(d.frames.map((f) => f.mode)).toEqual([undefined, 'Dark', undefined]);
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });

  it('show a frame in its mode: styles take that mode’s colours, or their own when they have none', () => {
    const d = read(FILE);
    const dark = inMode(d, 'Dark');
    expect(resolveColor('style:Paper', dark.styles)).toBe('#1c1c1e');
    expect(resolveColor('style:Brand', dark.styles)).toBe('#5856d6');
    expect(inMode(d, 'Light')).toBe(d);
    expect(inMode(d, 'Dark')).toBe(dark);
    expect(frameSvg(d, d.frames[1]!, {}, () => 10)).toContain('#1c1c1e');
    expect(frameSvg(d, d.frames[0]!, {}, () => 10)).not.toContain('#1c1c1e');
    expect(colourIn(d.styles[1]!, d, 'Dark')).toBe('#f5f5f7');
  });

  it('add, rename and remove modes', () => {
    const d = read({ version: 1, styles: [{ name: 'Paper', color: '#ffffff' }], frames: [{ id: 'f1', children: [] }] });
    expect(addMode(d)).toBe('Dark');
    expect(d.modes).toEqual(['Light', 'Dark']);
    expect(addMode(d)).toBe('Mode 3');
    d.styles[0]!.modes = { Dark: '#000000', 'Mode 3': '#eeeeee' };
    d.frames[0]!.mode = 'Mode 3';
    expect(renameMode(d, 'Mode 3', 'Dark')).toBe(false);
    expect(renameMode(d, 'Mode 3', 'Sepia')).toBe(true);
    expect([d.modes, d.styles[0]!.modes, d.frames[0]!.mode]).toEqual([['Light', 'Dark', 'Sepia'], { Dark: '#000000', Sepia: '#eeeeee' }, 'Sepia']);
    removeMode(d, 'Sepia');
    expect([d.modes, d.styles[0]!.modes, d.frames[0]!.mode]).toEqual([['Light', 'Dark'], { Dark: '#000000' }, undefined]);
    removeMode(d, 'Dark');
    expect([d.modes, d.styles[0]!.modes]).toEqual([undefined, undefined]);
  });
});
