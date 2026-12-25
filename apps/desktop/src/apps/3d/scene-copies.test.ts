import { describe, expect, it } from 'vitest';
import { viewProj } from '../cad/cad-view';
import { cellsOf, copiesAt, reachOf, seen, simpler, stepAt } from './scene-copies';
import { geometryOf, hitObject, newObject, parseScene, worldBox, type Geometry, type SceneObject, type Vec3 } from './scene-format';
import { traceScene, meet } from './scene-trace';

/** Many small tori, turned and leaning every way. */
const many = (count = 300): SceneObject => ({
  ...newObject([], 'torus'), at: [2, -1, 0.5], turn: [0, 0, 0], scale: [1, 1, 1],
  copies: copiesAt(count, (i, out, k) => { const a = Math.sin(i), b = Math.cos(i * 2.3), c = Math.sin(i * 0.7), d = 1.2, l = Math.hypot(a, b, c, d); out.set([a / l, b / l, c / l, d / l, (i % 20) * 3 - 30, Math.floor(i / 20) * 3 - 20, Math.sin(i * 3), 0.4 + (i % 5) * 0.2], k); }),
});
/** The same as objects of their own, by corners. */
function apart(o: SceneObject): SceneObject[] {
  const g = geometryOf(o)!, D = o.copies!.data;
  return Array.from({ length: o.copies!.count }, (_, i) => {
    const [x, y, z, w, a, b, c, s] = D.subarray(i * 8, i * 8 + 8) as unknown as [number, number, number, number, number, number, number, number], positions: number[] = [];
    for (let k = 0; k < g.positions.length; k += 3) {
      const p = [g.positions[k]!, g.positions[k + 1]!, g.positions[k + 2]!] as Vec3;
      // The turn as a matrix, worked out here by itself.
      const m = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]];
      positions.push(...[a, b, c].map((v, r) => v + s * (m[r]![0]! * p[0] + m[r]![1]! * p[1] + m[r]![2]! * p[2]) + o.at[r]!));
    }
    return { id: `t${i}`, name: `t${i}`, kind: 'mesh', at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1], mesh: { positions, indices: [...g.indices] } };
  });
}
/** From all round, at or just beside one of them each. */
const raysAt = (o: SceneObject) => Array.from({ length: 24 }, (_, i) => {
  const k = (i % o.copies!.count) * 8, D = o.copies!.data, from: Vec3 = [Math.sin(i) * 40, Math.cos(i * 1.7) * 40, 6 + Math.sin(i) * 9], to = [0, 1, 2].map((c) => D[k + 4 + c]! + o.at[c]! + Math.sin(i * 7 + c) * 0.8), l = Math.hypot(...to.map((v, c) => v - from[c]!));
  return { o: from, d: to.map((v, c) => (v - from[c]!) / l) as Vec3 };
});

describe('one shape in many places', () => {
  it('is met by a ray, and by light in the Rendered look, just as if each were an object of its own', () => {
    const o = many(16), g = geometryOf(o)!, each = apart(o), ball = newObject([], 'sphere', [0, 0, 4]), scene = (objects: SceneObject[]) => ({ ...parseScene('{"version":1,"world":{"colour":"#000000","strength":1},"objects":[]}'), objects });
    const once = traceScene(scene([ball, o]), geometryOf), all = traceScene(scene([ball, ...each]), geometryOf), alone = traceScene(scene([o]), geometryOf);
    expect(once.count).toBe(geometryOf(ball)!.indices.length / 3 + g.indices.length / 3);
    once.min.forEach((v, k) => { expect(v).toBeLessThanOrEqual(all.min[k]! + 1e-4); expect(v).toBeGreaterThan(all.min[k]! - 1.5); });
    let hits = 0;
    for (const r of raysAt(o)) {
      const want = meet(all, r.o, r.d), ownHits = each.map((e) => hitObject(e, geometryOf(e), r)).filter((v): v is number => v !== null), own = ownHits.length ? Math.min(...ownHits) : null;
      if (want === null) expect(meet(once, r.o, r.d)).toBeNull(); else { hits++; expect(meet(once, r.o, r.d)).toBeCloseTo(want, 3); }
      if (own === null) { expect(hitObject(o, g, r)).toBeNull(); expect(meet(alone, r.o, r.d)).toBeNull(); } else { expect(hitObject(o, g, r)).toBeCloseTo(own, 3); expect(meet(alone, r.o, r.d)).toBeCloseTo(own, 3); }
    }
    expect(hits).toBeGreaterThan(7);
  });

  it('has a box round all of them', () => {
    const o = many(40), box = worldBox(o, geometryOf(o)), each = apart(o).map((e) => worldBox(e, geometryOf(e)));
    for (let k = 0; k < 3; k++) {
      // Round each one's own box, so never less than what is there and not much more.
      const lo = Math.min(...each.map((b) => b.min[k]!)), hi = Math.max(...each.map((b) => b.max[k]!));
      expect(box.min[k]).toBeLessThanOrEqual(lo + 1e-4); expect(box.min[k]).toBeGreaterThan(lo - 1.5); expect(box.max[k]).toBeGreaterThanOrEqual(hi - 1e-4); expect(box.max[k]).toBeLessThan(hi + 1.5);
    }
  });

  it('leaves out only what is out of view or too small to see, and draws what is far off more simply', () => {
    const o = many(), g = geometryOf(o)!, cells = cellsOf(o.copies!), reach = reachOf(g), tris = g.indices.length / 3;
    expect(cells.cells.reduce((n, c) => n + c.count, 0)).toBe(300);
    const look = (dist: number, target: Vec3, h = 800) => { const cam = { yaw: 0.6, pitch: 0.4, dist, target }, fov = 0.8, vp = viewProj(cam, 1.5, fov), eye: Vec3 = [target[0] + dist * Math.cos(0.4) * Math.cos(0.6), target[1] + dist * Math.cos(0.4) * Math.sin(0.6), target[2] + dist * Math.sin(0.4)]; return { vp, shown: seen(cells, vp, eye, reach, tris, h / (2 * Math.tan(fov / 2))) }; };
    const all = look(90, [0, 0, 0]), some = look(12, [0, 0, 0]), far = look(900, [0, 0, 0]);
    const sum = (l: readonly number[]) => l.reduce((a, b) => a + b, 0);
    expect(sum(all.shown.counts)).toBe(300);
    expect(all.shown.data).toHaveLength(300 * 8);
    expect(sum(far.shown.counts)).toBe(300); expect(far.shown.counts[0]).toBe(0);
    expect(some.shown.counts[0]).toBeGreaterThan(0);
    expect(sum(look(90_000, [0, 0, 0]).shown.counts)).toBe(0);
    // Whatever stands in the picture is among what is drawn.
    const kept = new Set<string>(); for (let i = 0; i < some.shown.data.length; i += 8) kept.add([...some.shown.data.subarray(i + 4, i + 7)].join());
    let inside = 0;
    for (let i = 0; i < 300; i++) { const [x, y, z] = o.copies!.data.subarray(i * 8 + 4, i * 8 + 7) as unknown as Vec3, V = some.vp, c = [0, 1, 3].map((r) => V[r]! * x + V[4 + r]! * y + V[8 + r]! * z + V[12 + r]!); if (c[2]! > 0.1 && Math.abs(c[0]!) < c[2]! && Math.abs(c[1]!) < c[2]!) { inside++; expect(kept.has([x, y, z].join())).toBe(true); } }
    expect(inside).toBeGreaterThan(5); expect(inside).toBeLessThan(300);
    expect([400, 60, 12, 5, 0.5].map((px) => stepAt(px, 500))).toEqual([0, 2, 3, 3, -1]);
  });

  it('keeps about the size of a shape as its triangles go', () => {
    const { uvs: _uvs, ...g } = geometryOf({ ...newObject([], 'sphere'), smooth: true })!, size = (q: Geometry) => [0, 1, 2].map((k) => { let lo = Infinity, hi = -Infinity; for (let i = k; i < q.positions.length; i += 3) { lo = Math.min(lo, q.positions[i]!); hi = Math.max(hi, q.positions[i]!); } return hi - lo; });
    let last = g.indices.length;
    for (const step of [1, 2, 3]) { const s = simpler(g, step, true); expect(s.indices.length).toBeLessThan(last); last = s.indices.length; size(s).forEach((v) => { expect(v).toBeGreaterThan(1.3); expect(v).toBeLessThan(2.1); }); }
    // Nothing to gain on a box; and it is itself close by.
    const box = geometryOf(newObject([], 'cube'))!;
    expect(simpler(box, 2, false)).toBe(box); expect(simpler(g, 0, true)).toBe(g);
  });
});
