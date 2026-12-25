import { describe, expect, it } from 'vitest';
import { addPage, addVariant, deletePage, moveToPage, pageOf, pagesOf, parseDesign, pickVariant, pinned, swapVariant, variantProps, variantsOf, writeDesign, type DesignDoc } from './design-format';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if (!('doc' in r)) throw new Error(r.error); return r.doc; };

describe('pages', () => {
  it('has one page until more are made, and frames with no page are on the first', () => {
    const d = read({ version: 1, frames: [{ id: 'f1' }] });
    expect(pagesOf(d)).toEqual([{ id: 'p1', name: 'Page 1' }]);
    expect(d.pages).toBeUndefined();
    const p2 = addPage(d);
    expect(pagesOf(d).map((p) => p.name)).toEqual(['Page 1', 'Page 2']);
    expect(pageOf(d, d.frames[0]!)).toBe('p1');
    moveToPage(d, 'f1', p2);
    expect(d.frames[0]!.page).toBe('p2');
    moveToPage(d, 'f1', 'p1');
    expect(d.frames[0]!.page).toBeUndefined();
  });

  it('reads pages, dropping a frame’s page that is the first or not there', () => {
    const d = read({ version: 1, pages: [{ id: 'a', name: 'Screens' }, { id: 'b' }, { id: 'a', name: 'Again' }], frames: [{ id: 'f1', page: 'b' }, { id: 'f2', page: 'a' }, { id: 'f3', page: 'zz' }] });
    expect(d.pages).toEqual([{ id: 'a', name: 'Screens' }, { id: 'b', name: 'Page 2' }]);
    expect(d.frames.map((f) => f.page)).toEqual(['b', undefined, undefined]);
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });

  it('deleting a page deletes its frames; the last page stays', () => {
    const d = read({ version: 1, pages: [{ id: 'a', name: 'One' }, { id: 'b', name: 'Two' }], frames: [{ id: 'f1' }, { id: 'f2', page: 'b' }] });
    expect(deletePage(d, 'a')).toBe(true);
    expect(d.frames.map((f) => [f.id, f.page])).toEqual([['f2', undefined]]);
    expect(d.pages).toEqual([{ id: 'b', name: 'Two' }]);
    expect(deletePage(d, 'b')).toBe(false);
  });
});

describe('prototype links', () => {
  it('keeps a layer’s link to a frame, or back', () => {
    const d = read({ version: 1, frames: [{ id: 'f1', children: [{ id: 'a', type: 'rect', link: 'f2' }, { id: 'b', type: 'text', link: 'back' }, { id: 'c', type: 'rect', link: 7 }] }, { id: 'f2' }] });
    expect(d.frames[0]!.children.map((n) => n.link)).toEqual(['f2', 'back', undefined]);
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });
});

describe('constraints and variants', () => {
  it('keeps a layer to its edges, the middle, or its share when the frame is resized', () => {
    const was = { w: 100, h: 100 }, now = { w: 200, h: 50 };
    const n = { x: 10, y: 20, w: 30, h: 10 };
    expect(pinned(n, was, now)).toEqual({ x: 10, y: 20, w: 30, h: 10 });
    expect(pinned({ ...n, pin: { x: 'right', y: 'bottom' } }, was, now)).toEqual({ x: 110, y: -30, w: 30, h: 10 });
    expect(pinned({ ...n, pin: { x: 'both', y: 'center' } }, was, now)).toEqual({ x: 10, y: -5, w: 130, h: 10 });
    expect(pinned({ ...n, pin: { x: 'scale', y: 'scale' } }, was, now)).toEqual({ x: 20, y: 10, w: 60, h: 5 });
  });

  it('adds versions to a component and switches a copy between them, keeping its changes by layer name', () => {
    const d = read({ version: 1, frames: [
      { id: 'f1', name: 'Button', component: true, x: 0, w: 100, children: [{ id: 'n1', type: 'text', name: 'Label', text: 'Go' }] },
      { id: 'f2', name: 'Screen', x: 500, children: [{ id: 'n2', type: 'instance', of: 'f1', overrides: { n1: { text: 'Buy' } } }] },
    ] });
    const v2 = addVariant(d, 'f1')!;
    const main = d.frames[0]!, second = d.frames.find((f) => f.id === v2)!;
    expect(main.variant).toEqual({ set: 'Button', props: { Variant: 'Default' } });
    expect(second.variant).toEqual({ set: 'Button', props: { Variant: 'Variant 2' } });
    expect(second.x).toBe(140);
    expect(second.children[0]!.id).not.toBe('n1');
    const set = variantsOf(d, main);
    expect(variantProps(set)).toEqual([{ name: 'Variant', values: ['Default', 'Variant 2'] }]);
    const copy = d.frames[1]!.children[0]!;
    swapVariant(copy, main, pickVariant(set, main, 'Variant', 'Variant 2')!);
    expect(copy.of).toBe(v2);
    expect(copy.overrides).toEqual({ [second.children[0]!.id]: { text: 'Buy' } });
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });
});
