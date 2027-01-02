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

/** The lines cloth ends in, made even: a neckline laid over another body than it was cut for has kinks. What was cut as a corner stays one. */
export function evened<C extends Cloth>(c: C): C {
  const often = new Map<number, [number, number, number]>(), beside = new Map<number, number[]>();
  for (let t = 0; t < c.tri.length; t += 3) for (let k = 0; k < 3; k++) { const a = c.of[c.tri[t + k]!]!, b = c.of[c.tri[t + ((k + 1) % 3)]!]!, e = a < b ? a * 65536 + b : b * 65536 + a, had = often.get(e); if (had) had[2]++; else often.set(e, [a, b, 1]); }
  for (const [a, b, n] of often.values()) if (n === 1) for (const [x, y] of [[a, b], [b, a]] as const) { const l = beside.get(x); if (l) l.push(y); else beside.set(x, [y]); }
  const at = Float32Array.from(c.at), line = [...beside].flatMap(([v, l]) => {
    if (l.length !== 2) return [];
    const x = [0, 1, 2].map((k) => at[l[0]! * 3 + k]! - at[v * 3 + k]!), y = [0, 1, 2].map((k) => at[l[1]! * 3 + k]! - at[v * 3 + k]!);
    return x.reduce((n, d, k) => n + d * y[k]!, 0) / (Math.hypot(...x) * Math.hypot(...y) || 1) < -0.6 ? [[v, l[0]!, l[1]!] as const] : [];
  });
  // Towards the middle of its neighbors and a little further back, so that a ring stays as wide as it is.
  for (let pass = 0; pass < 24; pass++) { const was = at.slice(), by = pass % 2 ? -0.52 : 0.5; for (const [v, a, b] of line) for (let k = 0; k < 3; k++) at[v * 3 + k] = was[v * 3 + k]! + by * ((was[a * 3 + k]! + was[b * 3 + k]!) / 2 - was[v * 3 + k]!); }
  return { ...c, at };
}

/** How thick cloth is, how far it is turned in at an edge, and how far a button stands off it, in metres. */
const THICK = 0.0022, TURNED = 0.007, OFF = 0.0016;
/** Clothes finished off: where the cloth ends it is turned in, so that its edge is as thick as cloth, and its buttons lie on it. `skin` is the way the skin faces under a corner of its file: an edge that is turned in already faces the other way. */
export function hemmed<C extends Cloth>(c: C, skin: (corner: number) => ArrayLike<number>): C {
  const N = c.at.length / 3, T = c.tri.length, here = Uint32Array.from({ length: T }, (_, i) => c.of[c.tri[i]!]!), faces = smoothNormals(c.at, here), key = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);
  // Which piece each corner is of: a small one is a button.
  const up = Uint32Array.from({ length: N }, (_, i) => i), root = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]!]!; i = up[i]!; } return i; };
  for (let t = 0; t < T; t += 3) { const a = root(here[t]!); up[root(here[t + 1]!)] = a; up[root(here[t + 2]!)] = a; }
  const size = new Uint32Array(N), way = new Map<number, [number, number, number]>(); for (let i = 0; i < N; i++) size[root(i)]!++;
  const small = (i: number) => size[root(i)]! < 260;
  const often = new Map<number, number>(); for (let t = 0; t < T; t += 3) for (let k = 0; k < 3; k++) { const e = key(here[t + k]!, here[t + ((k + 1) % 3)]!); often.set(e, (often.get(e) ?? 0) + 1); }
  // Where the cloth ends: each such edge, and from each of its corners the way into the cloth.
  const ends: number[] = [], into = new Map<number, [number, number, number]>();
  for (let t = 0; t < T; t += 3) for (let k = 0; k < 3; k++) {
    const i = c.tri[t + k]!, j = c.tri[t + ((k + 1) % 3)]!, a = here[t + k]!, b = here[t + ((k + 1) % 3)]!, d = here[t + ((k + 2) % 3)]!; if (often.get(key(a, b)) !== 1 || small(a)) continue;
    ends.push(i, j); const e = [0, 1, 2].map((x) => c.at[b * 3 + x]! - c.at[a * 3 + x]!), g = [0, 1, 2].map((x) => c.at[d * 3 + x]! - c.at[a * 3 + x]!), on = (e[0]! * g[0]! + e[1]! * g[1]! + e[2]! * g[2]!) / (e[0]! ** 2 + e[1]! ** 2 + e[2]! ** 2 || 1), w = g.map((v, x) => v - e[x]! * on), l = Math.hypot(...w) || 1;
    for (const v of [a, b]) { const had = into.get(v) ?? [0, 0, 0]; into.set(v, had.map((x, n) => x + w[n]! / l) as [number, number, number]); }
  }
  // All round an edge or not at all: most of its corners say which.
  const ring = new Map<number, number>(), first = (i: number): number => { let r = i; while (ring.get(r) !== r) r = ring.get(r)!; return r; }, says = new Map<number, number>();
  for (const v of into.keys()) ring.set(v, v); for (let e = 0; e < ends.length; e += 2) ring.set(first(c.of[ends[e]!]!), first(c.of[ends[e + 1]!]!));
  for (const v of into.keys()) { const n = skin(c.was?.[v] ?? v), r = first(v), out = faces[v * 3]! * n[0]! + faces[v * 3 + 1]! * n[1]! + faces[v * 3 + 2]! * n[2]!; says.set(r, (says.get(r) ?? 0) + (out > 0.35 ? 1 : -1)); }
  const turned = (v: number) => says.get(first(v))! <= 0;
  for (let i = 0; i < N; i++) if (small(i)) { const r = root(i), w = way.get(r) ?? [0, 0, 0]; way.set(r, w.map((v, k) => v + faces[i * 3 + k]!) as [number, number, number]); }
  const at = Array.from(c.at), bone = Array.from(c.bone), hold = Array.from(c.hold), was = Array.from({ length: N }, (_, i) => c.was?.[i] ?? i), of = Array.from(c.of), uv = Array.from(c.uv), tri = Array.from(c.tri);
  for (let i = 0; i < N; i++) if (small(i)) { const w = way.get(root(i))!, l = Math.hypot(...w) || 1; for (let k = 0; k < 3; k++) at[i * 3 + k]! += (w[k]! / l) * OFF; }
  // A button is made afresh, round, as large as the one that was there; whatever else is small stays as it is.
  const made = new Map<number, number[]>(); for (let i = 0; i < N; i++) if (small(i)) { const l = made.get(root(i)); if (l) l.push(i); else made.set(root(i), [i]); }
  const gone = new Set<number>(), firsts = new Map<number, number>(); here.forEach((v, t) => { if (!firsts.has(v)) firsts.set(v, c.tri[t]!); });
  for (const [r, list] of made) {
    const mid = [0, 1, 2].map((k) => list.reduce((t, i) => t + at[i * 3 + k]!, 0) / list.length), sum = way.get(r)!, w = Math.hypot(...sum) > list.length * 0.5 ? sum : Array.from(skin(c.was?.[list[0]!] ?? list[0]!)), l = Math.hypot(...w) || 1, n = w.map((v) => v / l), flat = (i: number) => { const d = [0, 1, 2].map((k) => at[i * 3 + k]! - mid[k]!), h = d[0]! * n[0]! + d[1]! * n[1]! + d[2]! * n[2]!; return [Math.hypot(d[0]! - h * n[0]!, d[1]! - h * n[1]!, d[2]! - h * n[2]!), Math.abs(h)] as const; };
    const sizes = list.map(flat), wide = Math.max(...sizes.map((v) => v[0])), deep = Math.max(...sizes.map((v) => v[1])), even = sizes.filter((v) => v[0] > wide * 0.6).length; if (wide < 0.002 || wide > 0.013 || deep > wide || even < 4) continue;
    gone.add(r); const x = Math.abs(n[2]!) < 0.9 ? [n[1]!, -n[0]!, 0] : [0, n[2]!, -n[1]!], lx = Math.hypot(...x), X = x.map((v) => v / lx), Y = [n[1]! * X[2]! - n[2]! * X[1]!, n[2]! * X[0]! - n[0]! * X[2]!, n[0]! * X[1]! - n[1]! * X[0]!], R = wide * 0.85, from = list[0]!, pic = firsts.get(from) ?? 0, begin = at.length / 3, ofs = of.length, SIDES = 20;
    const put = (a: number, far: number, high: number) => { for (let k = 0; k < 3; k++) at.push(mid[k]! + (X[k]! * Math.cos(a) + Y[k]! * Math.sin(a)) * R * far + n[k]! * R * high); for (let k = 0; k < 4; k++) { bone.push(c.bone[from * 4 + k]!); hold.push(c.hold[from * 4 + k]!); } was.push(was[from]!); of.push(at.length / 3 - 1); uv.push(c.uv[pic * 2]!, c.uv[pic * 2 + 1]!); };
    // Its foot, its rim, and the hollow in its middle.
    const RINGS = [[1, -0.5], [1, 0.34], [0.9, 0.48], [0.72, 0.46], [0.6, 0.34]] as const; for (let k = 0; k < 3; k++) mid[k]! += n[k]! * deep * 0.4; for (const [far, high] of RINGS) for (let q = 0; q < SIDES; q++) put((q / SIDES) * 2 * Math.PI, far, high); put(0, 0, 0.32);
    const face = (a: number, b: number, d: number) => { const P = [a, b, d].map((i) => [0, 1, 2].map((k) => at[(begin + i) * 3 + k]! - mid[k]!)), e = P[1]!.map((v, k) => v - P[0]![k]!), g = P[2]!.map((v, k) => v - P[0]![k]!), m = [e[1]! * g[2]! - e[2]! * g[1]!, e[2]! * g[0]! - e[0]! * g[2]!, e[0]! * g[1]! - e[1]! * g[0]!], s_ = P[0]!.map((v, k) => v + n[k]! * R * 2).reduce((t, v, k) => t + v * m[k]!, 0); if (s_ >= 0) tri.push(ofs + a, ofs + b, ofs + d); else tri.push(ofs + a, ofs + d, ofs + b); };
    for (let k = 0; k < RINGS.length - 1; k++) for (let q = 0; q < SIDES; q++) { const a = k * SIDES + q, b = k * SIDES + ((q + 1) % SIDES); face(a, b, a + SIDES); face(b, b + SIDES, a + SIDES); }
    const last = (RINGS.length - 1) * SIDES; for (let q = 0; q < SIDES; q++) face(last + q, last + ((q + 1) % SIDES), last + SIDES);
  }
  if (gone.size) { let to = 0; for (let t = 0; t < tri.length; t += 3) { if (t < T && gone.has(root(here[t]!))) continue; tri[to++] = tri[t]!; tri[to++] = tri[t + 1]!; tri[to++] = tri[t + 2]!; } tri.length = to; }
  const rows = new Map<number, number>();
  for (const [v, w] of into) {
    if (turned(v)) continue;
    const l = Math.hypot(...w) || 1; rows.set(v, at.length / 3);
    for (const [down, along] of [[THICK, 0], [THICK * 1.3, TURNED]] as const) { for (let k = 0; k < 3; k++) at.push(c.at[v * 3 + k]! - faces[v * 3 + k]! * down + (w[k]! / l) * along); for (let k = 0; k < 4; k++) { bone.push(c.bone[v * 4 + k]!); hold.push(c.hold[v * 4 + k]!); } was.push(was[v]!); }
  }
  const pair = new Map<number, number>(), row = (i: number) => { let n = pair.get(i); if (n === undefined) { pair.set(i, (n = of.length)); const r = rows.get(c.of[i]!)!; of.push(r, r + 1); uv.push(c.uv[i * 2]!, c.uv[i * 2 + 1]!, c.uv[i * 2]!, c.uv[i * 2 + 1]!); } return n; };
  for (let e = 0; e < ends.length; e += 2) { const i = ends[e]!, j = ends[e + 1]!; if (turned(c.of[i]!)) continue; const a = row(i), b = row(j); tri.push(j, i, a, j, a, b, b, a, a + 1, b, a + 1, b + 1); }
  return { ...c, at: Float32Array.from(at), of, uv, tri, bone: Uint8Array.from(bone), hold: Float32Array.from(hold), was: Uint32Array.from(was) };
}
