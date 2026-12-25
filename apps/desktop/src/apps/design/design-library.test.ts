import { describe, expect, it } from 'vitest';
import { parseDesign, writeDesign, type DesignDoc } from './design-format';
import { bringAllStyles, bringIn, outOfDate, shared, takeUpdates } from './design-library';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };
const LIB = {
  version: 1, library: true,
  styles: [{ name: 'Brand', color: '#5856d6' }, { name: 'Unused', color: '#ff0000' }],
  textStyles: [{ name: 'Label', font: 'Inter', size: 15, weight: 600, lineHeight: 1.2, letter: 0 }],
  frames: [
    { id: 'icon', name: 'Icon', w: 24, h: 24, component: true, children: [{ id: 'dot', type: 'ellipse', w: 24, h: 24, fill: 'style:Brand' }] },
    { id: 'btn', name: 'Button', w: 120, h: 40, fill: 'style:Brand', radius: 12, component: true, groups: [{ id: 'g1', name: 'Inside' }], children: [
      { id: 'i', type: 'instance', of: 'icon', x: 8, y: 8, w: 24, h: 24 },
      { id: 'label', type: 'text', text: 'Go', textStyle: 'Label', x: 40, y: 10, w: 70, h: 20, group: 'g1' },
    ] },
    { id: 'screen', name: 'Screen', w: 393, h: 852, children: [] },
  ],
};

describe('libraries', () => {
  it('share their components and styles, and keep the library mark through a write', () => {
    const lib = read(LIB);
    expect(lib.library).toBe(true);
    expect(shared(lib).components.map((c) => c.name)).toEqual(['Icon', 'Button']);
    expect(read(JSON.parse(writeDesign(lib))).library).toBe(true);
  });

  it('bring a component in on a Library page, with the components and styles it needs, once', () => {
    const lib = read(LIB);
    const doc = read({ version: 1, styles: [{ name: 'Brand', color: '#000000' }], frames: [{ id: 'f1', name: 'Home', children: [] }] });
    const id = bringIn(doc, lib, 'Kit/UI.json', 'btn')!;
    const btn = doc.frames.find((f) => f.id === id)!;
    const icon = doc.frames.find((f) => f.from?.id === 'icon')!;
    expect(doc.pages?.map((p) => p.name)).toEqual(['Page 1', 'Library']);
    expect(btn).toMatchObject({ name: 'Button', component: true, page: 'p2', from: { design: 'Kit/UI.json', id: 'btn' }, w: 120 });
    expect(btn.children.map((c) => c.id)).toEqual([`${id}-i`, `${id}-label`]);
    expect(btn.children[0]!.of).toBe(icon.id);
    expect(btn.children[1]!.group).toBe(`${id}-g1`);
    expect(btn.groups).toEqual([{ id: `${id}-g1`, name: 'Inside' }]);
    // A style it has already is its own; the text style is added; a style nothing uses is not.
    expect(doc.styles).toEqual([{ name: 'Brand', color: '#000000' }]);
    expect(doc.textStyles?.map((t) => t.name)).toEqual(['Label']);
    expect(bringIn(doc, lib, 'Kit/UI.json', 'btn')).toBe(id);
    expect(doc.frames).toHaveLength(3);
    expect(bringIn(doc, lib, 'Kit/UI.json', 'screen')).toBeNull();
    // The written file reads back the same.
    expect(read(JSON.parse(writeDesign(doc))).frames.find((f) => f.id === id)!.from).toEqual({ design: 'Kit/UI.json', id: 'btn' });
  });

  it('see what changed in the library, and take it, keeping place, ids and copies working', () => {
    const lib = read(LIB);
    const doc = read({ version: 1, styles: [], frames: [{ id: 'f1', name: 'Home', children: [] }] });
    const id = bringIn(doc, lib, 'UI.json', 'btn')!;
    const btn = doc.frames.find((f) => f.id === id)!;
    btn.x = 900;
    expect(outOfDate(doc, lib, 'UI.json')).toEqual([]);
    lib.frames.find((f) => f.id === 'btn')!.radius = 20;
    lib.frames.find((f) => f.id === 'btn')!.children[1]!.text = 'Book';
    lib.styles[0]!.color = '#ff7a59';
    expect(outOfDate(doc, lib, 'UI.json').sort()).toEqual([doc.frames.find((f) => f.from?.id === 'icon')!.id, id].sort());
    expect(takeUpdates(doc, lib, 'UI.json')).toBe(2);
    expect(btn).toMatchObject({ x: 900, radius: 20 });
    expect(btn.children[1]).toMatchObject({ id: `${id}-label`, text: 'Book' });
    expect(doc.styles.find((s) => s.name === 'Brand')!.color).toBe('#ff7a59');
    expect(outOfDate(doc, lib, 'UI.json')).toEqual([]);
  });

  it('add all of a library’s styles, not replacing ones of the same name', () => {
    const lib = read(LIB);
    const doc = read({ version: 1, styles: [{ name: 'Brand', color: '#000000' }], frames: [] });
    expect(bringAllStyles(doc, lib)).toBe(2);
    expect(doc.styles).toEqual([{ name: 'Brand', color: '#000000' }, { name: 'Unused', color: '#ff0000' }]);
  });
});
