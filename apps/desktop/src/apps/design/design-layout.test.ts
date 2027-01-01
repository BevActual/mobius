import { describe, expect, it } from 'vitest';
import { groupLayers, layoutFrame, membersOf, orderByPlace, parseDesign, placedBy, stackLayers, ungroup, withGroup, writeDesign, type DesignDoc } from './design-format';

const read = (frame: Record<string, unknown>): DesignDoc => { const r = parseDesign(JSON.stringify({ version: 1, frames: [frame] })); if ('error' in r) throw new Error(r.error); return r.doc; };
const rect = (id: string, x: number, y: number, w: number, h: number, more: Record<string, unknown> = {}) => ({ id, type: 'rect', x, y, w, h, ...more });
const box = (d: DesignDoc, id: string) => { const n = d.frames[0]!.children.find((c) => c.id === id)!; return [n.x, n.y, n.w, n.h]; };

describe('nested auto layout', () => {
  it('lays a card out inside its box, and the frame lays the card out as one', () => {
    const d = read({ id: 'f1', x: 0, y: 0, w: 300, h: 600, layout: { dir: 'column', gap: 10, pad: 20, align: 'start' },
      groups: [{ id: 'card', name: 'Card', layout: { dir: 'row', gap: 8, pad: 12, align: 'center', hug: true }, box: 'bg' }],
      children: [rect('top', 0, 0, 100, 40), rect('bg', 0, 0, 10, 10, { group: 'card' }), rect('a', 0, 0, 30, 30, { group: 'card' }), rect('b', 0, 0, 50, 20, { group: 'card' })] });
    expect(box(d, 'top')).toEqual([20, 20, 100, 40]);
    // The card's box hugs its two layers: 12 in, 8 between.
    expect(box(d, 'bg')).toEqual([20, 70, 12 + 30 + 8 + 50 + 12, 12 + 30 + 12]);
    expect(box(d, 'a')).toEqual([32, 82, 30, 30]);
    expect(box(d, 'b')).toEqual([70, 87, 50, 20]);
  });

  it('stretches a layer to fill the room along and across, and a card to fill the frame', () => {
    const d = read({ id: 'f1', x: 0, y: 0, w: 300, h: 400, layout: { dir: 'column', gap: 0, pad: 10, align: 'start' },
      groups: [{ id: 'row', name: 'Row', layout: { dir: 'row', gap: 10, pad: 0, align: 'start', hug: true }, box: 'bg', stretch: 'w' }],
      children: [rect('bg', 0, 0, 10, 10, { group: 'row' }), rect('icon', 0, 0, 20, 20, { group: 'row' }), rect('label', 0, 0, 40, 20, { group: 'row', stretch: 'both' })] });
    // The row fills the frame's width (300 less 10 each side); the label takes what is left beside the icon.
    expect(box(d, 'bg')).toEqual([10, 10, 280, 20]);
    expect(box(d, 'label')).toEqual([40, 10, 250, 20]);
  });

  it('reads, writes and tidies groups inside groups', () => {
    const d = read({ id: 'f1', groups: [{ id: 'in', name: 'Inner', parent: 'out' }, { id: 'out', name: 'Outer', parent: 'nowhere' }, { id: 'loop', parent: 'loop' }],
      children: [rect('a', 0, 0, 10, 10, { group: 'in' }), rect('b', 20, 0, 10, 10, { group: 'out' }), rect('c', 40, 0, 10, 10, { group: 'loop' })] });
    const f = d.frames[0]!;
    expect(f.groups).toEqual([{ id: 'in', name: 'Inner', parent: 'out' }, { id: 'out', name: 'Outer' }, { id: 'loop', name: 'Group 3' }]);
    expect(membersOf(f, 'out').map((c) => c.id)).toEqual(['a', 'b']);
    expect(withGroup(d, 'a')).toEqual(['a', 'b']);
    expect(read(JSON.parse(writeDesign(d)).frames[0]).frames[0]!.groups).toEqual(f.groups);
    ungroup(d, 'out');
    expect(f.groups).toEqual([{ id: 'in', name: 'Inner' }, { id: 'loop', name: 'Group 3' }]);
    expect(f.children.find((c) => c.id === 'b')!.group).toBeUndefined();
  });

  it('groups a whole group inside a new one, inside the group that holds them both', () => {
    const d = read({ id: 'f1', groups: [{ id: 'g1', name: 'Pair', parent: 'g0' }, { id: 'g0', name: 'All' }],
      children: [rect('a', 0, 0, 10, 10, { group: 'g1' }), rect('b', 0, 0, 10, 10, { group: 'g1' }), rect('c', 0, 0, 10, 10, { group: 'g0' }), rect('d', 0, 0, 10, 10, { group: 'g0' })] });
    const made = groupLayers(d, ['a', 'b', 'c'])!;
    const f = d.frames[0]!;
    expect(f.groups!.find((g) => g.id === 'g1')!.parent).toBe(made);
    expect(f.groups!.find((g) => g.id === made)!.parent).toBe('g0');
    expect(f.children.find((c) => c.id === 'c')!.group).toBe(made);
    expect(f.children.find((c) => c.id === 'd')!.group).toBe('g0');
  });

  it('stacks picked layers in a box that hugs them, and knows what places a layer', () => {
    const d = read({ id: 'f1', x: 0, y: 0, w: 400, h: 400, children: [rect('a', 50, 50, 40, 20), rect('b', 50, 100, 60, 20)] });
    const g = stackLayers(d, ['a', 'b'])!;
    const f = d.frames[0]!;
    const back = f.children[0]!;
    expect(back).toMatchObject({ name: 'Background', group: g });
    expect([back.x, back.y, back.w, back.h]).toEqual([34, 34, 16 + 60 + 16, 16 + 20 + 16 + 20 + 16]);
    expect(box(d, 'b')).toEqual([50, 86, 60, 20]);
    expect(placedBy(f, { node: f.children.find((c) => c.id === 'a')! })).toMatchObject({ dir: 'column' });
    expect(placedBy(f, { node: back })).toBeNull();
    expect(placedBy(f, { group: g })).toBeNull();
  });

  it('after a drag inside a card, orders only the card', () => {
    const d = read({ id: 'f1', groups: [{ id: 'card', layout: { dir: 'row', gap: 0, pad: 0, align: 'start', hug: true }, box: 'bg' }],
      children: [rect('x', 500, 500, 10, 10), rect('bg', 0, 0, 1, 1, { group: 'card' }), rect('a', 0, 0, 10, 10, { group: 'card' }), rect('b', 0, 0, 10, 10, { group: 'card' })] });
    const f = d.frames[0]!;
    f.children.find((c) => c.id === 'a')!.x = 15;
    orderByPlace(f, ['a']);
    layoutFrame(f);
    expect(f.children.map((c) => c.id)).toEqual(['x', 'bg', 'b', 'a']);
    expect(box(d, 'b')[0]).toBe(0);
  });
});
