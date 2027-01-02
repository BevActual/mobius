import type { Geometry, SceneObject, Vec3 } from './scene-format';

/**
 * A shape with its picture laid on at its real size, once every `metres`: from the side each piece faces most, or round
 * the wall of a round shape, so a brick is as long on a house as on a step. What was bent keeps it as it lay before.
 */
export function laid(g: Geometry, o: Pick<SceneObject, 'kind' | 'scale' | 'person' | 'modifiers'>, metres: number): Geometry {
  const P = g.rest ?? g.positions, I = g.indices, s = o.scale.map(Math.abs) as Vec3;
  // Clothes have a lay of their own, which goes with the body: it only gets its size.
  if (o.person && g.uvs) { const k = Math.sqrt(areas(P, I, s, g.uvs)) / metres; return { ...g, uvs: g.uvs.map((v) => v * k) }; }
  const round = !o.modifiers?.length && !g.rest && (o.kind === 'cylinder' || o.kind === 'cone' || o.kind === 'sphere');
  const R = (s[0] + s[1]) / 2, whole = (2 * Math.PI * R) / metres, times = whole > 0.7 ? Math.max(1, Math.round(whole)) : whole;
  const from: number[] = [], uv: number[] = [], index = new Uint32Array(I.length), had = new Map<string, number>();
  for (let t = 0; t + 2 < I.length; t += 3) {
    const c = [0, 1, 2].map((k) => { const i = I[t + k]! * 3; return [P[i]! * s[0], P[i + 1]! * s[1], P[i + 2]! * s[2]] as Vec3; }), [a, b, d] = c as [Vec3, Vec3, Vec3];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]] as const;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const, x = Math.abs(n[0]), y = Math.abs(n[1]), z = Math.abs(n[2]);
    const wall = round && z < 0.85 * Math.hypot(...n), side = wall ? 6 : x > y && x > z ? (n[0] < 0 ? 1 : 0) : y > z ? (n[1] < 0 ? 3 : 2) : n[2] < 0 ? 5 : 4;
    let first = 0;
    for (let k = 0; k < 3; k++) {
      const p = c[k]!, i = I[t + k]!; let at: [number, number], turn = 0;
      if (wall) {
        let w = Math.atan2(p[1], p[0]) / (2 * Math.PI);
        if (!k) first = w; else { turn = Math.round(first - w); w += turn; }
        at = [w * times, o.kind === 'sphere' ? (Math.asin(Math.max(-1, Math.min(1, p[2] / (s[2] || 1)))) * s[2]) / metres : p[2] / metres];
      } else at = side < 2 ? [(side ? -p[1] : p[1]) / metres, p[2] / metres] : side < 4 ? [(side === 2 ? -p[0] : p[0]) / metres, p[2] / metres] : [(side === 5 ? -p[0] : p[0]) / metres, p[1] / metres];
      const key = `${i} ${side} ${turn}`; let to = had.get(key);
      if (to === undefined) { to = from.length; had.set(key, to); from.push(i); uv.push(at[0], -at[1]); }
      index[t + k] = to;
    }
  }
  const take = (of: Float32Array) => { const out = new Float32Array(from.length * 3); from.forEach((i, k) => { out[k * 3] = of[i * 3]!; out[k * 3 + 1] = of[i * 3 + 1]!; out[k * 3 + 2] = of[i * 3 + 2]!; }); return out; };
  return { positions: take(g.positions), normals: take(g.normals), indices: index, uvs: new Float32Array(uv), ...(g.rest ? { rest: take(g.rest) } : {}) };
}
/** How much of the shape, in square metres, one square of its own lay covers. */
function areas(P: Float32Array, I: Uint32Array, s: Vec3, uv: Float32Array): number {
  let real = 0, flat = 0;
  for (let t = 0; t + 2 < I.length; t += 3) {
    const [a, b, c] = [I[t]!, I[t + 1]!, I[t + 2]!], e = (i: number) => [0, 1, 2].map((k) => (P[i * 3 + k]! - P[a * 3 + k]!) * s[k]!) as Vec3, u = e(b), v = e(c);
    real += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    flat += Math.abs((uv[b * 2]! - uv[a * 2]!) * (uv[c * 2 + 1]! - uv[a * 2 + 1]!) - (uv[c * 2]! - uv[a * 2]!) * (uv[b * 2 + 1]! - uv[a * 2 + 1]!));
  }
  return flat > 0 ? real / flat : 1;
}
