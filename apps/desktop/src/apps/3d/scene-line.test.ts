import { describe, expect, it } from 'vitest';
import { geometryOf, newObject, parseScene, starterScene, writeScene, type Line, type Vec3 } from './scene-format';
import { along, lineMesh, pointBetween } from './scene-line';
import { toEditable, type MeshData } from './scene-edit';
import { shapeOf } from './scene-modifiers';

const line = (points: Vec3[], more: Partial<Line> = {}): Line => ({ points: points.map((at) => ({ at })), form: 'pipe', thick: 0.2, ...more });
const volume = (m: MeshData) => { let v = 0; const p = m.positions; for (let t = 0; t < m.indices.length; t += 3) { const [a, b, c] = [m.indices[t]! * 3, m.indices[t + 1]! * 3, m.indices[t + 2]! * 3]; v += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!); } return v / 6; };
const torn = (m: MeshData) => { const seen = new Map<string, number>(); for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) { const e = `${m.indices[t + k]}>${m.indices[t + ((k + 1) % 3)]}`; seen.set(e, (seen.get(e) ?? 0) + 1); } let bad = 0; for (const [k, n] of seen) { const [a, b] = k.split('>'); if (n !== 1 || seen.get(`${b}>${a}`) !== 1) bad++; } return bad; };
const whole = (l: Line) => { const m = lineMesh(l)!; expect(torn(m)).toBe(0); return volume(m); };

describe('a line as a shape', () => {
  it('goes smoothly through every point, straight to a sharp one', () => {
    const l = line([[0, 0, 0], [1, 0, 1], [2, 0, 0]]), s = along(l);
    for (const p of l.points) expect(s.some((x) => Math.hypot(...x.p.map((v, i) => v - p.at[i]!)) < 1e-9)).toBe(true);
    for (let i = 2; i < s.length; i++) { const a = s[i - 1]!.p.map((v, k) => v - s[i - 2]!.p[k]!), b = s[i]!.p.map((v, k) => v - s[i - 1]!.p[k]!), c = a.reduce((n, v, k) => n + v * b[k]!, 0) / Math.hypot(...a) / Math.hypot(...b); expect(c).toBeGreaterThan(0.95); }
    l.points.forEach((p) => { p.sharp = true; }); expect(along(l)).toHaveLength(3);
  });
  it('is a whole pipe, as thick as asked, also round a corner and right round', () => {
    expect(whole(line([[0, 0, 0], [0, 0, 3]]))).toBeCloseTo(Math.PI * 0.01 * 3, 2);
    const bent = line([[0, 0, 0], [2, 0, 0], [2, 2, 0]]); bent.points.forEach((p) => { p.sharp = true; }); expect(whole(bent)).toBeCloseTo(Math.PI * 0.01 * 4, 2);
    expect(whole(line([[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]], { closed: true })) / (Math.PI * 0.01 * 2 * Math.PI)).toBeCloseTo(0.975, 2);
    expect(whole(line([[1, 0, 0], [0, 1, 0.8], [-1, 0, 0], [0, -1, 0.5]], { closed: true, form: 'ribbon', width: 0.4, thick: 0.02 }))).toBeGreaterThan(0.04);
    const tail = line([[0, 0, 0], [0, 0, 3]]); tail.points[1]!.wide = 0.1; expect(whole(tail)).toBeLessThan(0.06);
  });
  it('is turned on a lathe with a wall, and filled with depth', () => {
    // A cup: a floor 1 m across and a wall 1 m high, 10 cm thick.
    const cup = line([[0, 0, 0], [1, 0, 0], [1, 0, 1]], { form: 'turned', thick: 0.1 }); cup.points.forEach((p) => { p.sharp = true; });
    const v = whole(cup); expect(v).toBeGreaterThan(0.75); expect(v).toBeLessThan(1.0);
    for (const way of [1, -1]) { const L = line([[0, 0, 0], [2, 0, 0], [2, 1 * way, 0], [1, 1 * way, 0], [1, 2 * way, 0], [0, 2 * way, 0]], { form: 'flat', thick: 0.5 }); L.points.forEach((p) => { p.sharp = true; }); expect(whole(L)).toBeCloseTo(1.5, 6); }
  });
  it('is kept in the file, made a mesh to edit, and changed by modifiers', () => {
    const doc = starterScene(), o = newObject(doc.objects, 'line'); o.line!.points[1]!.sharp = true; o.line!.points[2]!.wide = 2; doc.objects.push(o);
    const back = parseScene(writeScene(doc)).objects.at(-1)!; expect(back.line).toEqual(o.line);
    expect(geometryOf(back)!.indices.length).toBeGreaterThan(300);
    const e = toEditable(back)!; expect(e.kind).toBe('mesh'); expect(e.line).toBeUndefined(); expect(torn(e.mesh!)).toBe(0);
    expect(shapeOf({ ...back, modifiers: [{ type: 'array', count: 3, offset: [0, 2, 0] }] })!.indices.length).toBe(geometryOf(back)!.indices.length * 3);
    expect(parseScene(writeScene({ ...doc, objects: [{ ...o, line: { ...o.line!, points: [] } }] })).objects).toHaveLength(0);
  });
  it('takes a new point on the line', () => expect(pointBetween(line([[0, 0, 0], [2, 0, 0]]), 0).at).toEqual([1, 0, 0]));
});
