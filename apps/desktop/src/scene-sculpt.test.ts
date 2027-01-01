import { describe, expect, it } from 'vitest';
import { cornerNormals, caughtBy, dab, densify, detailed, falloff, grab, within, type Clay } from './scene-sculpt';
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
    for (let i = 0; i < 5; i++) dab({ positions: p, indices: m.indices }, { brush: 'draw', at: [0, 0, 1], radius: 0.5, strength: 1 });
    expect(top(p)).toBeGreaterThan(1.1);
    // Only near where it touched: the far side has not moved.
    expect(Math.min(...p.filter((_, i) => i % 3 === 2))).toBe(-1);
    const q = [...m.positions];
    dab({ positions: q, indices: m.indices }, { brush: 'draw', at: [0, 0, 1], radius: 0.5, strength: 1, invert: true });
    expect(Math.min(...q.filter((v, i) => i % 3 === 2 && Math.abs(q[i - 2]!) < 0.01 && Math.abs(q[i - 1]!) < 0.01 && v > 0))).toBeLessThan(1);
    const r = [...m.positions];
    dab({ positions: r, indices: m.indices }, { brush: 'inflate', at: [0, 0, 1], radius: 0.5, strength: 1 });
    expect(top(r)).toBeGreaterThan(1);
  });

  it('smooths a spike back down and flattens a bump', () => {
    const m = densify(cube(), 3000);
    const p = [...m.positions];
    const centre = p.findIndex((_, i) => i % 3 === 0 && Math.abs(p[i]!) < 1e-9 && Math.abs(p[i + 1]!) < 1e-9 && p[i + 2] === 1) / 3;
    p[centre * 3 + 2] = 1.5;
    for (let i = 0; i < 4; i++) dab({ positions: p, indices: m.indices }, { brush: 'smooth', at: [0, 0, 1], radius: 0.7, strength: 1 });
    expect(p[centre * 3 + 2]).toBeLessThan(1.2);
    const q = [...m.positions];
    for (let i = 0; i < 5; i++) dab({ positions: q, indices: m.indices }, { brush: 'draw', at: [0, 0, 1], radius: 0.5, strength: 1 });
    const raised = top(q);
    for (let i = 0; i < 8; i++) dab({ positions: q, indices: m.indices }, { brush: 'flatten', at: [0, 0, 1], radius: 0.8, strength: 1 });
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

  const ball = (): Clay => { const m = toEditable(newObject([], 'sphere'))!.mesh!; return { positions: [...m.positions], indices: [...m.indices] }; };
  /** Edges with only one triangle, or more than two: none on a closed shape. */
  const torn = (m: Clay) => { const n = new Map<string, number>(); for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = m.indices[t + k]!, b = m.indices[t + ((k + 1) % 3)]!, key = a < b ? `${a},${b}` : `${b},${a}`; n.set(key, (n.get(key) ?? 0) + 1); } return [...n.values()].filter((x) => x !== 2).length; };
  const thinnest = (m: Clay) => { let least = 1; for (let t = 0; t < m.indices.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => m.positions.slice(m.indices[t + k]! * 3, m.indices[t + k]! * 3 + 3)) as [number[], number[], number[]], l = (p: number[], q: number[]) => Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!), x = l(a, b), y = l(b, c), z = l(c, a), s = (x + y + z) / 2; least = Math.min(least, (Math.sqrt(Math.max(0, s * (s - x) * (s - y) * (s - z))) * 4 * Math.sqrt(3)) / (x + y + z) ** 2 * 3); } return least; };

  it('adds corners only where the brush is, with no gap and no slivers', () => {
    const m = densify(cube(), 300) as Clay, before = m.positions.length / 3;
    expect(torn(m)).toBe(0);
    expect(detailed(m, [0, 0, 1], 0.3, 0.03)).toBe(true);
    expect(m.positions.length / 3).toBeGreaterThan(before + 200);
    expect(torn(m)).toBe(0);
    expect(thinnest(m)).toBeGreaterThan(0.4);
    // All of it on the cube still, and nothing new on the far side.
    let low = 0; for (let i = before * 3; i < m.positions.length; i += 3) { expect(Math.max(Math.abs(m.positions[i]!), Math.abs(m.positions[i + 1]!), Math.abs(m.positions[i + 2]!))).toBeCloseTo(1, 9); if (m.positions[i + 2]! < 0) low++; }
    expect(low).toBe(0);
    for (let i = 0; i < 3; i++) detailed(m, [0, 0, 1], 0.3, 0.03);
    expect(detailed(m, [0, 0, 1], 0.3, 0.03)).toBe(false);
  });

  it('keeps the two sides alike, the middle not moved twice', () => {
    const one = ball(), two = ball();
    dab(one, { brush: 'draw', at: [0, 0, 1], radius: 0.5, strength: 1 });
    dab(two, { brush: 'draw', at: [0, 0, 1], radius: 0.5, strength: 1, both: true });
    expect(top(two.positions)).toBeCloseTo(top(one.positions), 6);
    const m = ball(); dab(m, { brush: 'inflate', at: [0.6, 0, 0.8], radius: 0.4, strength: 1, both: true });
    const xs = m.positions.filter((_, i) => i % 3 === 0); expect(Math.max(...xs)).toBeCloseTo(-Math.min(...xs), 6);
    expect(caughtBy(m, [0.6, 0, 0.8], 0.4, true).map((c) => c.length)).toEqual([caughtBy(m, [0.6, 0, 0.8], 0.4)[0]!.length, caughtBy(m, [-0.6, 0, 0.8], 0.4)[0]!.length]);
  });

  it('leaves what is masked where it is, and rubs a mask out', () => {
    const m = densify(ball(), 4000);
    for (let i = 0; i < 12; i++) dab(m, { brush: 'mask', at: [0, 0, 1], radius: 0.6, strength: 1 });
    const was = top(m.positions);
    dab(m, { brush: 'draw', at: [0, 0, 1], radius: 0.4, strength: 1 });
    expect(top(m.positions)).toBeCloseTo(was, 3);
    for (let i = 0; i < 12; i++) dab(m, { brush: 'mask', at: [0, 0, 1], radius: 0.8, strength: 1, invert: true });
    dab(m, { brush: 'draw', at: [0, 0, 1], radius: 0.4, strength: 1 });
    expect(top(m.positions)).toBeGreaterThan(was + 0.02);
  });

  it('pulls a horn out, fills with Clay, folds with Crease', () => {
    const horn = ball();
    let at: [number, number, number] = [0, 0, 1];
    for (let i = 0; i < 30; i++) { detailed(horn, at, 0.25, 0.05); dab(horn, { brush: 'pull', at, radius: 0.25, strength: 1, by: [0, 0, 0.04] }); at = [0, 0, at[2] + 0.04]; }
    expect(top(horn.positions)).toBeGreaterThan(1.9);
    expect(torn(horn)).toBe(0);
    const flat = densify(cube(), 6000);
    for (let i = 0; i < 6; i++) dab(flat, { brush: 'draw', at: [0, 0, 1], radius: 0.2, strength: 1, invert: true });
    const deep = (m: Clay) => { let low = 9; for (let i = 0; i < m.positions.length; i += 3) if (Math.hypot(m.positions[i]!, m.positions[i + 1]!) < 0.05 && m.positions[i + 2]! > 0) low = Math.min(low, m.positions[i + 2]!); return low; };
    const hollow = deep(flat);
    for (let i = 0; i < 6; i++) dab(flat, { brush: 'clay', at: [0, 0, 1], radius: 0.4, strength: 1 });
    expect(deep(flat)).toBeGreaterThan(hollow + 0.05);
    const fold = densify(cube(), 6000);
    for (let x = -0.4; x < 0.4; x += 0.05) dab(fold, { brush: 'crease', at: [x, 0, 1], radius: 0.25, strength: 1, by: [0.05, 0, 0] });
    expect(deep(fold)).toBeLessThan(0.97);
    expect(torn(fold)).toBe(0);
  });
});
