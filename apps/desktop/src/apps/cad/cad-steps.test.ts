import { describe, expect, it } from 'vitest';
import { mainSizes, readySays, sliderEnd, stepSays } from './cad-steps';
import type { Shape } from './cad-format';

const s = (x: Partial<Shape>): Shape => ({ id: 'a', name: 'A', kind: 'box', op: 'add', at: [0, 0, 0], ...x });
const whole = { min: [-50, -30, 0] as [number, number, number], max: [50, 30, 38] as [number, number, number] };

describe('how it is made, in words', () => {
  it('says a step by its size', () => {
    expect(stepSays(s({ size: [100, 60, 7] }), whole)).toBe('100 × 60 × 7 mm');
    expect(stepSays(s({ kind: 'cylinder', r: 20.5, h: 31 }), whole)).toBe('Ø 41 × 31 mm');
    expect(stepSays(s({ kind: 'cylinder', r: 10, r2: 5, h: 20 }), whole)).toBe('Ø 20 to 10 × 20 mm');
    expect(stepSays(s({ kind: 'fillet', r: 7, edges: 'upright' }), whole)).toBe('7 mm, the upright edges');
    expect(stepSays(s({ kind: 'shell', t: 2 }), whole)).toBe('2 mm walls, open at the top');
    expect(stepSays(s({ kind: 'turned', points: [[0, 0], [8, 0], [8, 12], [0, 12]] }), whole)).toBe('Ø 16 × 12 mm');
  });
  it('says a hole goes through only when it does', () => {
    const hole = { kind: 'cylinder', op: 'cut', r: 13 } as const;
    expect(stepSays(s({ ...hole, h: 38 }), whole)).toBe('Ø 26 mm, all through');
    expect(stepSays(s({ ...hole, h: 20 }), whole)).toBe('Ø 26 × 20 mm, cut out');
    expect(stepSays(s({ ...hole, h: 38, turn: [90, 0, 0] }), whole)).toBe('Ø 26 × 38 mm, cut out');
    expect(stepSays(s({ ...hole, h: 38 }), null)).toBe('Ø 26 × 38 mm, cut out');
  });
  it('counts copies, and says both sides for one mirrored', () => {
    expect(stepSays(s({ kind: 'prism', h: 23, mirror: ['x'] }), whole)).toBe('23 mm high, on both sides');
    expect(stepSays(s({ size: [4, 4, 4], mirror: ['x', 'y'] }), whole)).toBe('4 × 4 × 4 mm, 4 of them');
  });
  it('gives a slider room to grow, on a round number', () => {
    expect([23, 100, 6, 0, 900].map((v) => sliderEnd(v))).toEqual([40, 200, 10, 1, 1000]);
    expect(sliderEnd(60, 45)).toBe(45);
  });
  it('sets a finish by its one size', () => {
    const f = s({ kind: 'chamfer', d: 1 });
    mainSizes(f)[0]!.set(f, 3);
    expect(f.d).toBe(3);
  });
  it('says what is in the way of printing, and never how long it takes', () => {
    const fine = { id: 'bed', ok: true, title: 'Fits', detail: '' }, bad = { id: 'overhang', ok: false, title: 'Needs supports', detail: 'Turn it.' };
    expect(readySays([fine], 83.6)).toEqual({ ok: true, title: 'Ready to print', detail: 'No supports needed. About 84 g of PLA if printed solid.' });
    expect(readySays([fine, bad], 0)).toEqual({ ok: false, title: 'Needs supports', detail: 'Turn it.' });
    expect(readySays([fine], 80, 1)).toMatchObject({ ok: false, title: 'One step could not be built' });
    expect(readySays([bad, { ...bad, title: 'A small footprint' }], 0).title).toBe('2 things to look at first');
  });
});
