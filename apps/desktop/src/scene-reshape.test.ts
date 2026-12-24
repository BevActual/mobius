import { describe, expect, it } from 'vitest';
import { geometryOf, newModifier, parseScene, starterScene, writeScene, MODIFIER_NAMES, type Modifier, type ModifierType, type SceneObject, type Vec3 } from './scene-format';
import { weld, visibleEdges, type MeshData } from './scene-edit';
import { modifiedMesh, sizeOf, solidify } from './scene-modifiers';
import { bend, bumps, even, fewer, finer, rounded, sliced, smoothed, taper, twist, wire } from './scene-reshape';

const object = (kind: SceneObject['kind'], scale: Vec3 = [1, 1, 1]): SceneObject => ({ id: 'o', name: 'O', kind, at: [0, 0, 0], turn: [0, 0, 0], scale });
const mesh = (kind: SceneObject['kind'], scale: Vec3 = [1, 1, 1]): MeshData => { const g = geometryOf(object(kind))!, m = weld(g.positions, g.indices); return { positions: m.positions.map((v, i) => v * scale[i % 3]!), indices: m.indices }; };
/** Its volume, and how many of its edges do not have exactly one triangle each way. */
const volume = (m: MeshData) => { let v = 0; const p = m.positions; for (let t = 0; t < m.indices.length; t += 3) { const [a, b, c] = [m.indices[t]! * 3, m.indices[t + 1]! * 3, m.indices[t + 2]! * 3]; v += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!); } return v / 6; };
const torn = (m: MeshData) => { const seen = new Map<string, number>(); for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = m.indices[t + k]!, b = m.indices[t + ((k + 1) % 3)]!; seen.set(`${a}>${b}`, (seen.get(`${a}>${b}`) ?? 0) + 1); } let bad = 0; for (const [k, n] of seen) { const [a, b] = k.split('>'); if (n !== 1 || seen.get(`${b}>${a}`) !== 1) bad++; } return bad; };

describe('reshaping', () => {
  it('cuts a shape finer without changing it or tearing it', () => {
    const box = mesh('cube', [1, 1, 3]);
    for (const m of [sliced(box, 2, [-2, -1, 0, 0.5, 2.9]), finer(box, 0.5)]) { expect(volume(m)).toBeCloseTo(volume(box), 6); expect(torn(m)).toBe(0); expect(m.indices.length).toBeGreaterThan(box.indices.length); }
  });
  it('bends a rod round a circle, its length and its low end kept', () => {
    const rod = mesh('cylinder', [0.1, 0.1, 2]), m = bend(rod, 'z', 180, 0), s = sizeOf(m), R = 4 / Math.PI;
    expect(torn(m)).toBe(0);
    expect(volume(m)).toBeCloseTo(volume(rod), 1);
    // Half round: as wide as the circle and its own thickness, as high as its radius and half of that.
    expect(s[0]).toBeCloseTo(2 * R + 0.2, 2);
    expect(s[2]).toBeCloseTo(R + 0.1, 1);
    expect(sizeOf(bend(rod, 'z', 180, 90))[1]).toBeCloseTo(2 * R + 0.2, 2);
    expect(bend(rod, 'z', 0, 0)).toBe(rod);
  });
  it('twists and tapers along a length', () => {
    const box = mesh('cube', [1, 1, 2]), t = twist(box, 'z', 45), far = Math.max(...t.positions.filter((_, i) => i % 3 === 0));
    expect(torn(t)).toBe(0); expect(far).toBeCloseTo(Math.SQRT2, 5);
    const p = taper(box, 'z', 0.5, 0), top = Math.max(...p.positions.filter((_, i, all) => i % 3 === 0 && all[i + 2]! > 1.99));
    expect(top).toBeCloseTo(0.5); expect(sizeOf(p)).toEqual(sizeOf(box));
    expect(sizeOf(taper(box, 'z', 1, 0.5))[0]).toBeCloseTo(3, 1);
  });
  it('raises bumps no higher than asked, the same ones every time', () => {
    const ball = mesh('sphere'), a = bumps(ball, 0.2, 0.4, 3), b = bumps(ball, 0.2, 0.4, 3);
    expect(a).toEqual(b); expect(bumps(ball, 0.2, 0.4, 4)).not.toEqual(a); expect(torn(a)).toBe(0);
    let lo = 9, hi = 0; for (let i = 0; i < a.positions.length; i += 3) { const l = Math.hypot(a.positions[i]!, a.positions[i + 1]!, a.positions[i + 2]!); lo = Math.min(lo, l); hi = Math.max(hi, l); }
    expect(hi - lo).toBeGreaterThan(0.06); expect(hi - lo).toBeLessThan(0.24);
  });
  it('smooths without shrinking, and draws towards a ball', () => {
    const rough = bumps(mesh('sphere'), 0.3, 0.3, 1), even_ = smoothed(rough, 1, 20), spread = (m: MeshData) => { const l: number[] = []; for (let i = 0; i < m.positions.length; i += 3) l.push(Math.hypot(m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!)); return Math.max(...l) - Math.min(...l); };
    expect(spread(even_)).toBeLessThan(spread(rough) * 0.75); expect(volume(even_) / volume(rough)).toBeGreaterThan(0.93);
    const ball = rounded(mesh('cube'), 1); expect(spread(ball)).toBeLessThan(1e-9); expect(torn(ball)).toBe(0);
  });
  it('leaves fewer faces where they say least', () => {
    const box = finer(mesh('cube'), 0.3), f = fewer(box, 0.02);
    expect(volume(f)).toBeCloseTo(8, 6); expect(torn(f)).toBe(0); expect(f.indices.length / 3).toBeLessThan(box.indices.length / 3 / 20);
    const ball = finer(mesh('sphere'), 0.1), g = fewer(ball, 0.1);
    expect(g.indices.length / 3).toBeLessThanOrEqual(Math.ceil(ball.indices.length / 30) + 1); expect(torn(g)).toBe(0); expect(volume(g) / volume(ball)).toBeGreaterThan(0.97);
    // An open sheet keeps its rim.
    const sheet = finer(mesh('plane'), 0.2); expect(sizeOf(fewer(sheet, 0.05))).toEqual(sizeOf(sheet));
  });
  it('gives overlapping parts one even skin', () => {
    const a = mesh('cube'), b = mesh('cube'), n = a.positions.length / 3, both: MeshData = { positions: [...a.positions, ...b.positions.map((v) => v + 1)], indices: [...a.indices, ...b.indices.map((i) => i + n)] }, m = even(both, 0.08);
    expect(torn(m)).toBe(0); expect(volume(m)).toBeGreaterThan(14.6); expect(volume(m)).toBeLessThan(15.1);
    const pipe = even(solidify(mesh('torus'), 0.15), 0.04); expect(torn(pipe)).toBe(0); expect(volume(pipe)).toBeGreaterThan(0);
  });
  it('leaves a shape\'s edges as rods', () => {
    const box = mesh('cube'), w = wire(box, visibleEdges(box), 0.1);
    expect(torn({ ...w })).toBe(12 * 16); // The rods' open ends, inside the balls.
    expect(sizeOf(w).map((v) => Number(v.toFixed(3)))).toEqual([2.1, 2.1, 2.1]);
  });
  it('are kept in the file, and work in metres however the object is stretched', () => {
    const types = (Object.keys(MODIFIER_NAMES) as ModifierType[]).filter((t): t is Exclude<ModifierType, 'combine'> => t !== 'combine');
    for (const t of types) {
      const doc = starterScene(), mod = newModifier(t, [0.3, 0.3, 4]);
      doc.objects[0]!.modifiers = [mod];
      expect(parseScene(writeScene(doc)).objects[0]!.modifiers).toEqual([mod]);
    }
    const mods: Modifier[] = [{ type: 'bend', along: 'z', angle: 90, toward: 0 }], long = modifiedMesh({ ...object('cube', [0.1, 0.1, 2]), modifiers: mods })!, m = { positions: long.positions.map((v, i) => v * [0.1, 0.1, 2][i % 3]!), indices: long.indices };
    expect(m.positions).toEqual(bend(mesh('cube', [0.1, 0.1, 2]), 'z', 90, 0).positions.map((v) => expect.closeTo(v, 9)));
  });
});
