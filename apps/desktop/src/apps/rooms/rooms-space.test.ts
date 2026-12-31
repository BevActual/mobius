import { describe, expect, it } from 'vitest';
import { parseHome, type Home } from './rooms-format';
import type { Piece } from './rooms-furniture';
import { shoppingRows, shoppingWorkbook } from './rooms-lists';
import { sizeWords } from './rooms-plan';
import { clearRound, measureAt, roomToPass, saidAcross } from './rooms-space';

/** One room, 6 by 4 metres between the middles of its 20 cm walls: 5.8 by 3.8 inside. */
const home = (furniture: Partial<Piece>[] = []): Home => {
  const got = parseHome(JSON.stringify({
    version: 1, levels: [{ id: 'l1', name: 'Ground floor', z: 0, height: 2.7 }],
    walls: [[0, 0, 6, 0], [6, 0, 6, 4], [6, 4, 0, 4], [0, 4, 0, 0]].map(([a, b, c, d], i) => ({ id: `w${i + 1}`, level: 'l1', a: [a, b], b: [c, d], thickness: 0.2 })),
    openings: [], rooms: [{ id: 'r1', level: 'l1', name: 'Living room', at: [3, 2] }],
    furniture: furniture.map((f, i) => ({ id: `f${i + 1}`, level: 'l1', turn: 0, ...f })),
  }));
  if (!('home' in got)) throw new Error(got.problem);
  return got.home;
};
const sofa: Partial<Piece> = { kind: 'sofa', at: [3, 3.45], w: 2, d: 0.9 };
const pass = (h: Home, id = 'f1') => roomToPass(h, h.furniture.find((f) => f.id === id)!);

describe('room to walk past a piece', () => {
  it('against a wall: from its front to the wall across', () => {
    const h = home([{ ...sofa, at: [3, 3.45] }]);
    expect(clearRound(h, h.furniture[0]!)).toEqual({ front: expect.closeTo(2.9), back: expect.closeTo(0), left: expect.closeTo(1.9), right: expect.closeTo(1.9) });
    expect(pass(h)).toBeCloseTo(2.9);
  });
  it('to the next piece in front of it, but not to a rug, a hanging lamp or what stands off to the side', () => {
    expect(pass(home([sofa, { kind: 'coffee-table', at: [3, 2], w: 1.1, d: 0.6 }]))).toBeCloseTo(0.7);
    expect(pass(home([sofa, { kind: 'rug', at: [3, 2] }, { kind: 'pendant', at: [3, 2] }, { kind: 'plant', at: [5.4, 2.4], w: 0.6, d: 0.6 }]))).toBeCloseTo(2.9);
  });
  it('turned, it is measured from the side it faces', () => {
    // Back to the west wall, facing east.
    expect(pass(home([{ ...sofa, at: [0.55, 2], turn: 90 }]))).toBeCloseTo(4.9);
  });
  it('in the open, by the tighter of its two ways past', () => {
    // 1.8 long and 1 deep in the middle, nearer the south wall: 1.9 m at its ends, 1.6 m past its long side.
    expect(pass(home([{ kind: 'table', at: [3, 1.8], w: 2, d: 1 }]))).toBeCloseTo(1.6);
  });
  it('the way past a table starts behind the chairs drawn up to it', () => {
    const table: Partial<Piece> = { kind: 'table', at: [3, 2], w: 1.6, d: 1 }, chair = (y: number, turn: number): Partial<Piece> => ({ kind: 'chair', at: [3, y], w: 0.45, d: 0.5, turn });
    expect(pass(home([table]))).toBeCloseTo(1.4);
    expect(pass(home([table, chair(1.35, 180), chair(2.65, 0)]))).toBeCloseTo(1);
  });
  it('says nothing where nothing was measured: outside, or for what nobody walks round', () => {
    expect(pass(home([{ ...sofa, at: [20, 20] }]))).toBeNull();
    expect(pass(home([{ kind: 'rug', at: [3, 2] }]))).toBeNull();
  });
});

describe('Measure', () => {
  it('takes hold of the corner, then the face of a wall, inside the room', () => {
    const h = home();
    expect(measureAt(h, 'l1', [0.15, 0.13], 0.2)).toEqual({ at: [expect.closeTo(0.1), expect.closeTo(0.1)], on: 'corner' });
    expect(measureAt(h, 'l1', [3, 0.16], 0.2)).toEqual({ at: [3, expect.closeTo(0.1)], on: 'side' });
    expect(measureAt(h, 'l1', [3, 2], 0.2)).toEqual({ at: [3, 2], on: null });
  });
  it('goes straight across when nearly straight, and just where it is with Alt', () => {
    const h = home();
    expect(measureAt(h, 'l1', [3.1, 3.86], 0.2, [3, 0.1]).at).toEqual([3, expect.closeTo(3.9)]);
    expect(measureAt(h, 'l1', [3.1, 3.86], 0.2, [3, 0.1], true).at).toEqual([3.1, 3.86]);
  });
});

it('a length is written once for walls straight across from each other', () => {
  const { walls } = home();
  expect(walls.filter((w) => !saidAcross(w, walls)).map((w) => w.id)).toEqual(['w3', 'w4']);
});

it('sizes in words', () => {
  expect([2.5908, 0.3048, 0.1, 1].map((v) => sizeWords(v, 'imperial'))).toEqual(['8 ft 6 in', '1 ft', '4 in', '3 ft 3 in']);
  expect([2.05, 0.9, 3].map((v) => sizeWords(v, 'metric'))).toEqual(['2.05 m', '90 cm', '3 m']);
});

it('the shopping list has each kind of piece once for a room, counted, with its size and a place for its price', () => {
  const h = home([sofa, { kind: 'chair', at: [1, 1] }, { kind: 'chair', at: [2, 1] }]);
  expect(shoppingRows(h).map((r) => [r.kind, r.room, r.count])).toEqual([['sofa', 'Living room', 1], ['chair', 'Living room', 2]]);
  const book = shoppingWorkbook('Flat', h, 'metric');
  expect(book.name).toBe('Flat shopping list');
  expect(book.cells?.[2]).toEqual(['Chair', 'Living room', '2', '0.45', '0.5', '0.9', '', '=C3*G3']);
  expect(book.cells?.at(-1)).toEqual(['Total', '', '=SUM(C2:C3)', '', '', '', '', '=SUM(H2:H3)']);
});
