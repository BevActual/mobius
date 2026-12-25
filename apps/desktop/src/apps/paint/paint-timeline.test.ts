import { describe, expect, it } from 'vitest';
import { animateLayer, evenHolds, fromFlipbook, layersAt, lengthOf, moveDrawing, onionOf, roomFor, rowsOf, runsOf, setHold, stillLayer, type CelLayer } from './paint-timeline';

const fox = { id: 'fox', name: 'Fox', visible: true, opacity: 1, closed: true };
const L = (id: string, more: Partial<CelLayer> = {}): CelLayer => ({ id, name: id, visible: true, opacity: 1, ...more });
const D = (id: string, at: number, hold: number, group = fox) => L(id, { group, cel: { at, hold } });
// Top first: sparks over the fox's three drawings (1 to 4, 5 to 6, a gap, 9 to 10), over the paper.
const layers = [L('sparks'), D('c', 9, 2), D('b', 5, 2), D('a', 1, 4), L('paper')];
const places = (ls: readonly CelLayer[]) => Object.fromEntries(ls.filter((l) => l.cel).map((l) => [l.id, [l.cel!.at, l.cel!.hold]]));
const ids = (ls: readonly CelLayer[]) => ls.map((l) => (l.visible ? l.id : `(${l.id})`));

describe('the timeline', () => {
  it('has a row for each run of drawings and each still layer, top first', () => {
    expect(rowsOf(layers).map((r) => [r.name, r.kind, r.kind === 'drawings' ? r.drawings.map((d) => d.id).join('') : ''])).toEqual([['sparks', 'still', ''], ['Fox', 'drawings', 'abc'], ['paper', 'still', '']]);
  });

  it('shows the drawing a frame is in, over the still layers', () => {
    expect(ids(layersAt(layers, 4))).toEqual(['sparks', 'a', 'paper']);
    expect(ids(layersAt(layers, 5))).toEqual(['sparks', 'b', 'paper']);
    // Nothing there: one drawing is kept, hidden, so what is clipped to the row stays hidden with it.
    expect(ids(layersAt(layers, 7))).toEqual(['sparks', '(c)', 'paper']);
  });

  it('is as long as it is set to be, or as its drawings need', () => {
    expect([lengthOf(layers), lengthOf(layers, 24), lengthOf(layers, 3), lengthOf([L('paper')])]).toEqual([10, 24, 10, 1]);
    expect(runsOf(layers, 12)).toEqual([{ at: 1, hold: 4 }, { at: 5, hold: 2 }, { at: 7, hold: 2 }, { at: 9, hold: 2 }, { at: 11, hold: 2 }]);
  });

  it('finds the drawings either side, nearest first', () => {
    const near = (f: number, b: number, a: number) => onionOf(layers, 'fox', f, b, a).map((o) => `${o.layer.id}${o.side * o.away}`);
    expect(near(5, 2, 1)).toEqual(['a-1', 'c1']);
    expect(near(12, 2, 1)).toEqual(['c-1', 'b-2']);
    expect(near(7, 1, 0)).toEqual(['b-1']);
  });

  it('puts a new drawing on an empty frame, or after the one showing, and makes room when there is none', () => {
    expect(roomFor(layers, 'fox', 7, 4).cel).toEqual({ at: 7, hold: 2 });
    expect(roomFor(layers, 'fox', 11, 4).cel).toEqual({ at: 11, hold: 4 });
    const made = roomFor(layers, 'fox', 2, 3);
    expect(made.cel).toEqual({ at: 5, hold: 3 });
    expect(places(made.layers)).toEqual({ a: [1, 4], b: [8, 2], c: [10, 2] });
    // What did not move is the same object, so nothing about it is drawn again.
    expect(made.layers[3]).toBe(layers[3]);
  });

  it('pushes later drawings along when one is held longer, and leaves a gap when shorter', () => {
    expect(places(setHold(layers, 'a', 7))).toEqual({ a: [1, 7], b: [8, 2], c: [10, 2] });
    expect(places(setHold(layers, 'a', 1))).toEqual({ a: [1, 1], b: [5, 2], c: [9, 2] });
    expect(places(setHold(layers, 'a', -3)).a).toEqual([1, 1]);
  });

  it('moves a drawing into a gap, or between two others', () => {
    expect(places(moveDrawing(layers, 'c', 7))).toEqual({ a: [1, 4], b: [5, 2], c: [7, 2] });
    expect(places(moveDrawing(layers, 'c', 2))).toEqual({ c: [1, 2], a: [3, 4], b: [7, 2] });
    expect(places(moveDrawing(layers, 'a', 6))).toEqual({ b: [5, 2], a: [7, 4], c: [11, 2] });
  });

  it('holds every drawing of a row alike', () => {
    expect(places(evenHolds(layers, 'fox', 3))).toEqual({ a: [1, 3], b: [4, 3], c: [7, 3] });
  });

  it('makes a still layer a drawing in a row of its own, and a drawing a still layer again', () => {
    const made = animateLayer(layers, 'sparks', { at: 3, hold: 2 });
    expect(made[0]).toMatchObject({ cel: { at: 3, hold: 2 }, group: { name: 'sparks', closed: true } });
    const head = { id: 'head', name: 'Head', visible: true, opacity: 1 };
    // Out of the middle of a group, its row goes above the group, which stays in one piece.
    expect(animateLayer([L('x', { group: head }), L('y', { group: head }), L('z', { group: head })], 'y', { at: 1, hold: 1 }).map((l) => l.id)).toEqual(['y', 'x', 'z']);
    const still = stillLayer(layers, 'b');
    expect(ids(still)).toEqual(['sparks', 'b', 'c', 'a', 'paper']);
    expect([still[1]!.cel, still[1]!.group]).toEqual([undefined, undefined]);
  });

  it('keeps a mouth as it was drawn off every frame, but in place of its row while it is drawn on', () => {
    const group = { id: 'm', name: 'Mouth', visible: true, opacity: 1 };
    const layers = [L('ah1', { group, pose: 'ah', cel: { at: 1, hold: 2 } }), L('ah', { group, pose: 'ah' }), L('rest', { group, pose: 'rest' }), L('paper')];
    expect(ids(layersAt(layers, 1))).toEqual(['ah1', 'paper']);
    expect(ids(layersAt(layers, 1, 'rest'))).toEqual(['rest', 'paper']);
    expect(rowsOf(layers).map((r) => [r.kind, r.kind === 'drawings' ? r.drawings.length : 0])).toEqual([['drawings', 1], ['still', 0]]);
    expect(rowsOf(layers.slice(1))[0]).toMatchObject({ kind: 'drawings', drawings: [] });
  });

  it('turns an old flipbook into a row of drawings, in the order it played', () => {
    const old = [L('c'), L('b'), L('hid', { visible: false }), L('a'), L('paper')];
    const now = fromFlipbook(old, true);
    expect(places(now)).toEqual({ a: [1, 1], b: [2, 1], c: [3, 1] });
    expect(ids(now)).toEqual(['(hid)', 'c', 'b', 'a', 'paper']);
    expect(new Set(now.filter((l) => l.cel).map((l) => l.group)).size).toBe(1);
    expect(places(fromFlipbook(old, false))).toEqual({ paper: [1, 1], a: [2, 1], b: [3, 1], c: [4, 1] });
  });
});
