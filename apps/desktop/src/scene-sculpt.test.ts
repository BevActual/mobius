import { describe, expect, it } from 'vitest';
import { cornerNormals, dab, densify, falloff, grab, neighboursOf, within } from './scene-sculpt';
import { toEditable } from './scene-edit';
import { newObject } from './scene-format';

const cube = () => toEditable(newObject([], 'cube'))!.mesh!;
const top = (p: number[]) => Math.max(...p.filter((_, i) => i % 3 === 2));

describe('Scene sculpt', () => {
  it('cuts a cube fine enough to sculpt, keeping its shape exactly', () => {
    const m = densify(cube(), 6000);
    expect(m.positions.length / 3).toBeGreaterThanOrEqual(6000);
    expect(m.indices.length / 3).toBe(12 * 4 ** 5);
    for (let i = 0; i < m.positions.length; i += 3) expect(Math.max(Math.abs(m.positions[i]!), Math.abs(m.positions[i + 1]!), Math.abs(m.positions[i + 2]!))).toBeCloseTo(1, 9);
    // Already fine enough: left as it is.
    expect(densify(m, 100).positions.length).toBe(m.positions.length);
  });

  it('fades a brush from all at its middle to nothing at its edge', () => {
    expect(falloff(0, 1)).toBe(1);
    expect(falloff(0.5, 1)).toBeCloseTo(0.5625);
    expect(falloff(1, 1)).toBe(0);
    const m = densify(cube(), 2000);
    const hit = within(m.positions, [0, 0, 1], 0.3);
    expect(hit.length).toBeGreaterThan(5);
    for (const h of hit) expect(h.weight).toBeGreaterThan(0);
  });

  it('builds the top up with Draw, digs it with Ctrl, swells it with Inflate', () => {
    const m = densify(cube(), 3000);
    const p = [...m.positions];
    for (let i = 0; i < 5; i++) dab(p, m.indices, { brush: 'draw', at: [0, 0, 1], radius: 0.5, strength: 1 });
    expect(top(p)).toBeGreaterThan(1.1);
    // Only near where it touched: the far side has not moved.
    expect(Math.min(...p.filter((_, i) => i % 3 === 2))).toBe(-1);
    const q = [...m.positions];
    dab(q, m.indices, { brush: 'draw', at: [0, 0, 1], radius: 0.5, strength: 1, invert: true });
    expect(Math.min(...q.filter((v, i) => i % 3 === 2 && Math.abs(q[i - 2]!) < 0.01 && Math.abs(q[i - 1]!) < 0.01 && v > 0))).toBeLessThan(1);
    const r = [...m.positions];
    dab(r, m.indices, { brush: 'inflate', at: [0, 0, 1], radius: 0.5, strength: 1 });
    expect(top(r)).toBeGreaterThan(1);
  });

  it('smooths a spike back down and flattens a bump', () => {
    const m = densify(cube(), 3000);
    const n = neighboursOf(m);
    const p = [...m.positions];
    const centre = p.findIndex((_, i) => i % 3 === 0 && Math.abs(p[i]!) < 1e-9 && Math.abs(p[i + 1]!) < 1e-9 && p[i + 2] === 1) / 3;
    p[centre * 3 + 2] = 1.5;
    for (let i = 0; i < 4; i++) dab(p, m.indices, { brush: 'smooth', at: [0, 0, 1], radius: 0.7, strength: 1 }, n);
    expect(p[centre * 3 + 2]).toBeLessThan(1.2);
    const q = [...m.positions];
    for (let i = 0; i < 5; i++) dab(q, m.indices, { brush: 'draw', at: [0, 0, 1], radius: 0.5, strength: 1 });
    const raised = top(q);
    for (let i = 0; i < 8; i++) dab(q, m.indices, { brush: 'flatten', at: [0, 0, 1], radius: 0.8, strength: 1 });
    expect(top(q)).toBeLessThan(raised);
  });

  it('pulls a piece along with Grab, the middle the whole way and the edge not at all', () => {
    const m = densify(cube(), 2000);
    const caught = within(m.positions, [1, 0, 0], 0.5);
    const p = [...m.positions];
    grab(m.positions, p, caught, [0.5, 0, 0]);
    const mid = caught.reduce((best, c) => (c.weight > best.weight ? c : best));
    expect(p[mid.corner * 3]! - m.positions[mid.corner * 3]!).toBeCloseTo(0.5 * mid.weight);
    expect(Math.max(...p.filter((_, i) => i % 3 === 0))).toBeGreaterThan(1.4);
    const normals = cornerNormals(m.positions, m.indices);
    expect(normals.length).toBe(m.positions.length);
  });

  it('keeps pictures’ places and faces when cutting finer', () => {
    const m = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], uvs: [0, 0, 1, 0, 0, 1], faces: [7] };
    const d = densify(m, 6);
    expect(d.positions.length / 3).toBe(6);
    expect(d.uvs).toEqual([0, 0, 1, 0, 0, 1, 0.5, 0, 0.5, 0.5, 0, 0.5]);
    expect(d.faces).toEqual([7, 7, 7, 7]);
  });
});
