/**
 * Clothes with four triangles for each one of theirs, and round where theirs are flat: a new corner in the middle of each
 * edge, where a curve through its two ends would be that faces as the cloth does there. Along an edge of the cloth, a
 * collar or a hem, the curve is the one through the corners on either side, so that it is a round line and no zigzag.
 */
import { smoothNormals } from './scene-format';

export interface Cloth { at: Float32Array; /** Which corner each corner of its picture is. */ of: ArrayLike<number>; uv: ArrayLike<number>; tri: ArrayLike<number>; bone: ArrayLike<number>; hold: ArrayLike<number>; /** The corner of its file each of its corners came from. */ was?: Uint32Array }

export function finer<C extends Cloth>(c: C): C {
  const N = c.at.length / 3, T = c.tri.length, here = Uint32Array.from({ length: T }, (_, i) => c.of[c.tri[i]!]!), faces = smoothNormals(c.at, here), key = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);
  // Each edge once, and how many triangles are at it: one means that the cloth ends there.
  const often = new Map<number, number>(); for (let t = 0; t < T; t += 3) for (let k = 0; k < 3; k++) { const e = key(here[t + k]!, here[t + ((k + 1) % 3)]!); often.set(e, (often.get(e) ?? 0) + 1); }
  const beside = new Map<number, number[]>(); for (const [e, n] of often) if (n === 1) { const a = Math.floor(e / 65536), b = e % 65536; for (const [x, y] of [[a, b], [b, a]] as const) { const l = beside.get(x); if (l) l.push(y); else beside.set(x, [y]); } }
  const edges = [...often.keys()], mid = new Map(edges.map((e, i) => [e, N + i] as const)), at = new Float32Array((N + edges.length) * 3), bone = new Uint8Array((N + edges.length) * 4), hold = new Float32Array((N + edges.length) * 4), was = new Uint32Array(N + edges.length);
  at.set(c.at); for (let i = 0; i < N * 4; i++) { bone[i] = c.bone[i]!; hold[i] = c.hold[i]!; } for (let i = 0; i < N; i++) was[i] = c.was?.[i] ?? i;
  edges.forEach((e, i) => {
    const a = Math.floor(e / 65536), b = e % 65536, to = (N + i) * 3, P = (j: number, k: number) => c.at[j * 3 + k]!; was[N + i] = was[a]!;
    const next = (j: number, not: number) => { const l = beside.get(j); return l?.length === 2 ? (l[0] === not ? l[1]! : l[0]!) : null; }, p = often.get(e) === 1 ? next(a, b) : null, q = often.get(e) === 1 ? next(b, a) : null;
    if (often.get(e) === 1) for (let k = 0; k < 3; k++) at[to + k] = p !== null && q !== null ? (9 * (P(a, k) + P(b, k)) - P(p, k) - P(q, k)) / 16 : (P(a, k) + P(b, k)) / 2;
    else { let da = 0, db = 0; for (let k = 0; k < 3; k++) { const d = P(b, k) - P(a, k); da += d * faces[a * 3 + k]!; db += d * faces[b * 3 + k]!; } for (let k = 0; k < 3; k++) at[to + k] = (P(a, k) + P(b, k)) / 2 + (db * faces[b * 3 + k]! - da * faces[a * 3 + k]!) / 8; }
    const by = new Map<number, number>(); for (const j of [a, b]) for (let k = 0; k < 4; k++) { const v = hold[j * 4 + k]!; if (v) by.set(bone[j * 4 + k]!, (by.get(bone[j * 4 + k]!) ?? 0) + v / 2); }
    [...by].sort((x, y) => y[1] - x[1]).slice(0, 4).forEach(([x, v], k) => { bone[(N + i) * 4 + k] = x; hold[(N + i) * 4 + k] = v; });
  });
  // The picture's corners in the same way.
  const of = Array.from(c.of), uv = Array.from(c.uv), halves = new Map<number, number>(), tri: number[] = [];
  const half = (a: number, b: number) => { const e = key(a, b), had = halves.get(e); if (had !== undefined) return had; const i = of.length; of.push(mid.get(key(c.of[a]!, c.of[b]!))!); uv.push((c.uv[a * 2]! + c.uv[b * 2]!) / 2, (c.uv[a * 2 + 1]! + c.uv[b * 2 + 1]!) / 2); halves.set(e, i); return i; };
  for (let t = 0; t < T; t += 3) { const [x, y, z] = [c.tri[t]!, c.tri[t + 1]!, c.tri[t + 2]!], a = half(x, y), b = half(y, z), d = half(z, x); tri.push(x, a, d, a, y, b, d, b, z, a, b, d); }
  return { ...c, at, of, uv, tri, bone, hold, was };
}
