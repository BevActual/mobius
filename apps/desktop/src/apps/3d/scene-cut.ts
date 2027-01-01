/**
 * More of 3D's Edit mode (scene-edit.ts has the rest), as Blender has it: a knife that cuts along a line drawn over the
 * view, whole loops chosen from one edge, holes filled and loops joined by walls, faces cut in four, edges taken away
 * with the surface left, and a soft area that follows what is moved. Every triangle keeps the number of its face.
 */
import { triangulateFace } from './scene-bevel';
import { chosenFaces, facesOf, trianglesOfFaces, visibleEdges, type MeshData, type Topology } from './scene-edit';
import type { Vec3 } from './scene-format';

const P = (p: ArrayLike<number>, i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
const roundTo = (v: number) => Math.round(v * 1e6) / 1e6;

type Cut = MeshData & { faces: number[] };
const withFaces = (m: MeshData): Cut => ({ positions: [...m.positions], indices: [...m.indices], faces: [...facesOf(m)] });
const nextFace = (m: Cut) => m.faces.reduce((n, f) => Math.max(n, f + 1), 0);
const trisBy = (m: Cut) => { const out = new Map<number, number[]>(); m.faces.forEach((f, t) => { const l = out.get(f); if (l) l.push(t); else out.set(f, [t]); }); return out; };
/** Corners nothing uses any more left out; `keep` are numbered anew with the rest. */
function tidy(m: Cut, keep: readonly number[] = []): { mesh: Cut; keep: number[] } {
  const map = new Map<number, number>(), positions: number[] = [];
  const indices = m.indices.map((v) => { let n = map.get(v); if (n === undefined) { n = positions.length / 3; map.set(v, n); positions.push(...P(m.positions, v)); } return n; });
  return { mesh: { positions, indices, faces: m.faces }, keep: keep.flatMap((v) => { const n = map.get(v); return n === undefined ? [] : [n]; }) };
}
/** The rims of some triangles, each in the order its triangles go round (outside in view: against the clock). */
function rims(m: MeshData, tris: Iterable<number>): number[][] {
  const next = new Map<number, number[]>(), has = new Set<string>(), all: [number, number][] = [];
  for (const t of tris) for (let k = 0; k < 3; k++) { const a = m.indices[t * 3 + k]!, b = m.indices[t * 3 + ((k + 1) % 3)]!; has.add(`${a}>${b}`); all.push([a, b]); }
  for (const [a, b] of all) if (!has.has(`${b}>${a}`)) next.set(a, [...(next.get(a) ?? []), b]);
  const out: number[][] = [];
  for (const start of [...next.keys()]) while (next.get(start)?.length) {
    const loop = [start];
    for (let at = next.get(start)!.pop(); at !== undefined && at !== start; at = next.get(at)?.pop()) loop.push(at);
    out.push(loop);
  }
  return out;
}

// ---- A soft area ----

/** How much each corner near the chosen ones follows them, 1 to 0 at `reach`: measured along the surface it hangs on. */
export function softly(world: readonly Vec3[], m: MeshData, picked: Iterable<number>, reach: number): Map<number, number> {
  const near = new Map<number, Set<number>>(), join = (a: number, b: number) => { const s = near.get(a); if (s) s.add(b); else near.set(a, new Set([b])); };
  for (let t = 0; t + 2 < m.indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = m.indices[t + k]!, b = m.indices[t + ((k + 1) % 3)]!; join(a, b); join(b, a); }
  // Each takes the nearest chosen corner its neighbours know of, until nothing gets nearer.
  const from = new Map<number, number>(), d = new Map<number, number>();
  let edge = [...picked];
  for (const i of edge) { from.set(i, i); d.set(i, 0); }
  while (edge.length) {
    const next = new Set<number>();
    for (const i of edge) for (const j of near.get(i) ?? []) {
      const l = far(world[j]!, world[from.get(i)!]!);
      if (l < reach && l < (d.get(j) ?? Infinity) - 1e-12) { d.set(j, l); from.set(j, from.get(i)!); next.add(j); }
    }
    edge = [...next];
  }
  return new Map([...d].map(([i, l]) => { const u = 1 - l / reach; return [i, u * u * (3 - 2 * u)]; }));
}

// ---- Choosing ----

const joinsOf = (topo: Topology) => { const at = new Map<number, number[]>(); topo.edges.forEach(([a, b], i) => { at.set(a, [...(at.get(a) ?? []), i]); at.set(b, [...(at.get(b) ?? []), i]); }); return at; };
const sidesOf = (m: MeshData, topo: Topology) => { const by = new Map<string, Set<number>>(); topo.faces.forEach((f, t) => { for (let k = 0; k < 3; k++) { const e = key(m.indices[t * 3 + k]!, m.indices[t * 3 + ((k + 1) % 3)]!), s = by.get(e); if (s) s.add(f); else by.set(e, new Set([f])); } }); return by; };

/** The whole line of edges one belongs to: straight on over every corner where four edges meet, or round a rim. */
export function edgeLoop(m: MeshData, topo: Topology, edge: number): number[] {
  const at = joinsOf(topo), sides = sidesOf(m, topo), side = (e: number) => sides.get(key(...topo.edges[e]!)) ?? new Set<number>(), out = new Set([edge]), rim = side(edge).size === 1;
  for (const start of topo.edges[edge]!) {
    let e = edge, corner = start;
    for (;;) {
      const all: number[] = at.get(corner)!, next: number[] = all.filter((x) => x !== e && (rim ? side(x).size === 1 : all.length === 4 && ![...side(x)].some((f) => side(e).has(f))));
      if (next.length !== 1 || out.has(next[0]!)) break;
      e = next[0]!; out.add(e);
      const [a, b] = topo.edges[e]!; corner = a === corner ? b : a;
    }
  }
  return [...new Set([...out].flatMap((e) => topo.edges[e]!))];
}
/** One edge further out all round what is chosen, or one further in. */
export function grown(topo: Topology, picked: ReadonlySet<number>, out: boolean): number[] {
  const beside = new Set<number>();
  for (const f of topo.faceCorners) { const some = f.some((c) => picked.has(c)), all = f.every((c) => picked.has(c)); if (some && !all) f.forEach((c) => beside.add(c)); }
  return out ? [...new Set([...picked, ...beside])] : [...picked].filter((c) => !beside.has(c));
}
/** Everything that hangs together with what is chosen. */
export function linked(m: MeshData, picked: Iterable<number>): number[] {
  const parent = Array.from({ length: m.positions.length / 3 }, (_, i) => i), find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]!; } return i; };
  for (let t = 0; t + 2 < m.indices.length; t += 3) { parent[find(m.indices[t]!)] = find(m.indices[t + 1]!); parent[find(m.indices[t + 1]!)] = find(m.indices[t + 2]!); }
  const want = new Set([...picked].map(find));
  return parent.flatMap((_, i) => (want.has(find(i)) ? [i] : []));
}

// ---- Cutting ----

/** Triangles with a new corner on an edge cut in two there, so nothing is left open. */
function splitAt(c: readonly [number, number, number], on: (a: number, b: number) => number | undefined, put: (a: number, b: number, c: number) => void) {
  for (let k = 0; k < 3; k++) {
    const p = c[k]!, q = c[(k + 1) % 3]!, r = c[(k + 2) % 3]!, x = on(p, q);
    if (x !== undefined) { splitAt([p, x, r], on, put); splitAt([x, q, r], on, put); return; }
  }
  put(...c);
}

/**
 * The knife: every face the line crosses from edge to edge cut in two along it. `line` is a plane through the eye
 * (its way and how far out), and `meets` says whether a place on it lies on the line as drawn, and may be cut there (it
 * is seen, unless the cut goes right through). Null when no face is crossed. `made` are the corners along the cut.
 */
export function knife(m: MeshData, world: readonly Vec3[], line: { way: Vec3; at: number }, meets: (p: Vec3) => boolean): { mesh: MeshData; made: number[] } | null {
  const out = withFaces(m), h = world.map((p) => dot(p, line.way) - line.at), size = Math.max(...h.map(Math.abs)) || 1, on = (i: number) => Math.abs(h[i]!) < size * 1e-7;
  const crossing = (a: number, b: number): { f: number; p: Vec3 } | null => {
    if (on(a) || on(b) || h[a]! > 0 === h[b]! > 0) return null;
    const f = h[a]! / (h[a]! - h[b]!), p = world[a]!, q = world[b]!;
    return { f, p: [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f] };
  };
  // The faces crossed from one edge (or corner) to another.
  const rim = new Set(visibleEdges(m, out.faces).map(([a, b]) => key(a, b))), hits = new Map<number, Set<string>>(), hit = (f: number, k: string) => { const s = hits.get(f); if (s) s.add(k); else hits.set(f, new Set([k])); };
  const met = new Map<string, boolean>(), ask = (k: string, p: () => Vec3) => { let v = met.get(k); if (v === undefined) { v = meets(p()); met.set(k, v); } return v; };
  for (let t = 0; t < out.faces.length; t++) for (let k = 0; k < 3; k++) {
    const a = m.indices[t * 3 + k]!, b = m.indices[t * 3 + ((k + 1) % 3)]!, e = key(a, b);
    if (on(a) && ask(`${a}`, () => world[a]!)) hit(out.faces[t]!, `${a}`);
    const x = rim.has(e) ? crossing(a, b) : null;
    if (x && ask(e, () => x.p)) hit(out.faces[t]!, e);
  }
  // A face touched at both ends of one of its own edges is not crossed.
  const cut = new Set([...hits].filter(([f, s]) => s.size > 1 && [1, -1].every((side) => out.faces.some((g, t) => g === f && [0, 1, 2].some((k) => { const v = m.indices[t * 3 + k]!; return !on(v) && Math.sign(h[v]!) === side; })))).map(([f]) => f));
  if (!cut.size) return null;
  const made = new Map<string, number>(), line_ = new Set<number>();
  for (let t = 0; t < out.faces.length; t++) if (cut.has(out.faces[t]!)) for (let k = 0; k < 3; k++) {
    const a = m.indices[t * 3 + k]!, b = m.indices[t * 3 + ((k + 1) % 3)]!, e = key(a, b), x = made.has(e) ? null : crossing(a, b);
    if (on(a)) line_.add(a);
    if (x) { const p = P(m.positions, a), q = P(m.positions, b); made.set(e, out.positions.length / 3); line_.add(out.positions.length / 3); out.positions.push(...[0, 1, 2].map((d) => roundTo(p[d]! + (q[d]! - p[d]!) * x.f))); }
  }
  const indices: number[] = [], faces: number[] = [];
  out.faces.forEach((f, t) => splitAt([m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!], (a, b) => made.get(key(a, b)), (a, b, c) => { indices.push(a, b, c); faces.push(f); }));
  // Each side of a face that was cut is a face of its own.
  let id = nextFace(out);
  const mesh: Cut = { positions: out.positions, indices, faces };
  for (const [f, tris] of trisBy(mesh)) {
    if (!cut.has(f)) continue;
    const by = new Map<string, number[]>(), left = new Set(tris);
    for (const t of tris) for (let k = 0; k < 3; k++) { const a = indices[t * 3 + k]!, b = indices[t * 3 + ((k + 1) % 3)]!; if (!(line_.has(a) && line_.has(b))) by.set(key(a, b), [...(by.get(key(a, b)) ?? []), t]); }
    for (let first = true; left.size; first = false) {
      const start = [...left][0]!, todo = [start]; left.delete(start);
      while (todo.length) { const t = todo.pop()!; if (!first) faces[t] = id; for (let k = 0; k < 3; k++) for (const u of by.get(key(indices[t * 3 + k]!, indices[t * 3 + ((k + 1) % 3)]!)) ?? []) if (left.delete(u)) todo.push(u); }
      if (!first) id++;
    }
  }
  // Where the cut met only the lines inside a face, no corner stays: the pieces are laid out anew without them.
  const extra = new Set([...made].filter(([e]) => !rim.has(e)).map(([, v]) => v)), from = new Map([...cut].map((f) => [f, [] as number[]]));
  { let t = 0; out.faces.forEach((f, was) => { let n = 1; for (let k = 0; k < 3; k++) if (made.has(key(m.indices[was * 3 + k]!, m.indices[was * 3 + ((k + 1) % 3)]!))) n++; for (; n > 0; n--, t++) from.get(f)?.push(t); }); }
  const drop = new Set<number>(), more: { loop: number[]; id: number }[] = [];
  for (const tris of from.values()) {
    const ids = [...new Set(tris.map((t) => faces[t]!))], loops = ids.map((i) => rims(mesh, tris.filter((t) => faces[t] === i)));
    if (loops.some((l) => l.length !== 1)) continue;
    tris.forEach((t) => drop.add(t)); ids.forEach((i, n) => more.push({ loop: loops[n]![0]!.filter((v) => !extra.has(v)), id: i }));
  }
  const last: Cut = { positions: mesh.positions, indices: [], faces: [] };
  faces.forEach((f, t) => { if (!drop.has(t)) { last.indices.push(indices[t * 3]!, indices[t * 3 + 1]!, indices[t * 3 + 2]!); last.faces.push(f); } });
  for (const { loop, id: i } of more) for (const t of triangulateFace((v) => P(mesh.positions, v), loop)) { last.indices.push(...t); last.faces.push(i); }
  const { mesh: done, keep } = tidy(last, [...line_]);
  return { mesh: done, made: keep };
}

/** The chosen faces each cut from its middle to the middle of every edge: a four-sided one in four. */
export function quarter(m: MeshData, want: Iterable<number>): { mesh: MeshData; made: number[] } {
  const out = withFaces(m), tris = trisBy(out), cut = new Map<number, number[]>(), mids = new Map<string, number>();
  for (const f of want) { const r = rims(m, tris.get(f) ?? []); if (r.length === 1) cut.set(f, r[0]!); }
  const add = (p: Vec3) => { out.positions.push(...p.map(roundTo)); return out.positions.length / 3 - 1; };
  for (const loop of cut.values()) loop.forEach((a, i) => { const b = loop[(i + 1) % loop.length]!, p = P(m.positions, a), q = P(m.positions, b); if (!mids.has(key(a, b))) mids.set(key(a, b), add([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2])); });
  const indices: number[] = [], faces: number[] = [], made = new Set<number>();
  out.faces.forEach((f, t) => { if (!cut.has(f)) splitAt([m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!], (a, b) => mids.get(key(a, b)), (a, b, c) => { indices.push(a, b, c); faces.push(f); }); });
  let id = nextFace(out);
  for (const loop of cut.values()) {
    const mid: Vec3 = [0, 0, 0];
    for (const v of loop) for (let d = 0; d < 3; d++) mid[d]! += m.positions[v * 3 + d]! / loop.length;
    const c = add(mid); made.add(c);
    loop.forEach((v, i) => { const a = mids.get(key(loop.at(i - 1)!, v))!, b = mids.get(key(v, loop[(i + 1) % loop.length]!))!; [v, a, b].forEach((x) => made.add(x)); indices.push(a, v, b, a, b, c); faces.push(id, id); id++; });
  }
  return { mesh: { positions: out.positions, indices, faces }, made: [...made] };
}

/** The chosen edges, or corners, taken away and the surface left: the faces on either side become one. Null when nothing could go. */
export function dissolve(m: MeshData, topo: Topology, picked: ReadonlySet<number>, corners: boolean): MeshData | null {
  let out = withFaces(m), any = false;
  if (!corners) {
    const into = new Map<number, number>(), find = (f: number): number => { while (into.has(f)) f = into.get(f)!; return f; }, sides = sidesOf(m, topo);
    for (const [a, b] of topo.edges) if (picked.has(a) && picked.has(b)) { const s = [...(sides.get(key(a, b)) ?? [])]; if (s.length === 2 && find(s[0]!) !== find(s[1]!)) { into.set(find(s[1]!), find(s[0]!)); any = true; } }
    out.faces = topo.faces.map(find);
    return any ? out : null;
  }
  for (const v of picked) {
    const near = new Set(out.faces.filter((_, t) => [0, 1, 2].some((k) => out.indices[t * 3 + k] === v))), round = out.faces.flatMap((f, t) => (near.has(f) ? [t] : [])), r = rims(out, round);
    // On a rim, or where the surface touches itself, it stays.
    if (r.length !== 1 || r[0]!.includes(v) || r[0]!.length < 3) continue;
    const gone = new Set(round), id = nextFace(out), indices: number[] = [], faces: number[] = [];
    out.faces.forEach((f, t) => { if (!gone.has(t)) { indices.push(out.indices[t * 3]!, out.indices[t * 3 + 1]!, out.indices[t * 3 + 2]!); faces.push(f); } });
    for (const t of triangulateFace((i) => P(out.positions, i), r[0]!)) { indices.push(...t); faces.push(id); }
    out = { positions: out.positions, indices, faces }; any = true;
  }
  return any ? tidy(out).mesh : null;
}

// ---- Filling and joining ----

/** Walls between two loops of corners that go round the same way as seen from one side: the nearest corners joined first. */
function walls(at: (i: number) => Vec3, a: readonly number[], b: readonly number[]): number[][] {
  // Where on the second to begin, and which way round it goes, so that the two lie best against each other.
  let best = { cost: Infinity, order: [...b], back: false };
  const mid = (l: readonly number[]): Vec3 => { const s: Vec3 = [0, 0, 0]; for (const i of l) { const p = at(i); for (let d = 0; d < 3; d++) s[d]! += p[d]! / l.length; } return s; }, ma = mid(a), mb = mid(b), A = a.map((i) => sub(at(i), ma));
  for (const back of [false, true]) {
    const l = back ? [...b].reverse() : [...b];
    for (let s = 0; s < l.length; s++) { let cost = 0; for (let i = 0; i < A.length; i++) cost += far(A[i]!, sub(at(l[(s + Math.floor((i * l.length) / A.length)) % l.length]!), mb)) ** 2; if (cost < best.cost) best = { cost, order: [...l.slice(s), ...l.slice(0, s)], back }; }
  }
  const B = best.order, out: number[][] = [];
  if (a.length === B.length) { a.forEach((v, i) => out.push([v, a[(i + 1) % a.length]!, B[(i + 1) % B.length]!, B[i]!])); return out; }
  for (let i = 0, j = 0; i < a.length || j < B.length;) {
    const p = a[i % a.length]!, q = B[j % B.length]!, p2 = a[(i + 1) % a.length]!, q2 = B[(j + 1) % B.length]!;
    if (j >= B.length || (i < a.length && far(at(p2), at(q)) <= far(at(p), at(q2)))) { out.push([p, p2, q]); i++; } else { out.push([p, q2, q]); j++; }
  }
  return out;
}

/**
 * Fill: two chosen faces, or two chosen rims, joined by walls (a tunnel, a neck); one chosen rim closed by a face; or
 * three or more loose corners made into one. Null when what is chosen is none of these.
 */
export function fill(m: MeshData, topo: Topology, picked: ReadonlySet<number>): { mesh: MeshData; did: 'joined' | 'filled'; made: number[] } | null {
  const out = withFaces(m), at = (i: number) => P(out.positions, i);
  const put = (polys: readonly (readonly number[])[], did: 'joined' | 'filled') => {
    // A new face goes round against its neighbours, so that both show their outsides.
    const has = new Set<string>(); for (let t = 0; t + 2 < out.indices.length; t += 3) for (let k = 0; k < 3; k++) has.add(`${out.indices[t + k]}>${out.indices[t + ((k + 1) % 3)]}`);
    let same = 0; for (const p of polys) p.forEach((a, i) => { const b = p[(i + 1) % p.length]!; if (has.has(`${a}>${b}`)) same++; if (has.has(`${b}>${a}`)) same--; });
    let id = nextFace(out);
    for (const p of polys) { for (const t of triangulateFace(at, same > 0 ? [...p].reverse() : [...p])) { out.indices.push(...t); out.faces.push(id); } id++; }
    const { mesh, keep } = tidy(out, [...new Set(polys.flat())]);
    return { mesh, did, made: keep };
  };
  const faces = chosenFaces(topo, picked);
  if (faces.length > 1) {
    const tris = trianglesOfFaces(topo, faces), loops = rims(m, tris);
    if (loops.length !== 2 || loops[0]!.some((v) => loops[1]!.includes(v))) return null;
    const indices: number[] = [], ids: number[] = [];
    out.faces.forEach((f, t) => { if (!tris.has(t)) { indices.push(m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!); ids.push(f); } });
    out.indices = indices; out.faces = ids;
    return put(walls(at, loops[0]!, loops[1]!), 'joined');
  }
  const open = rims(m, topo.faces.keys()).filter((l) => l.length > 2 && l.every((v) => picked.has(v)));
  if (open.length === 2) return put(walls(at, open[0]!, open[1]!), 'joined');
  if (open.length) return put(open, 'filled');
  if (picked.size < 3 || faces.length) return null;
  // Loose corners: in the order they stand round their middle.
  const l = [...picked], mid: Vec3 = [0, 0, 0]; for (const i of l) for (let d = 0; d < 3; d++) mid[d]! += at(i)[d]! / l.length;
  const u = sub(at(l[0]!), mid), n: Vec3 = [0, 0, 0];
  for (const i of l) for (const j of l) { const p = sub(at(i), mid), q = sub(at(j), mid), c: Vec3 = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; if (Math.hypot(...c) > Math.hypot(...n)) for (let d = 0; d < 3; d++) n[d] = c[d]!; }
  const w: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], uu = Math.hypot(...u) || 1, ww = Math.hypot(...w) || 1, turn = (i: number) => { const p = sub(at(i), mid); return Math.atan2(dot(p, w) / ww, dot(p, u) / uu); };
  if (Math.hypot(...n) < 1e-12) return null;
  return put([l.sort((a, b) => turn(a) - turn(b))], 'filled');
}

/** The chosen faces taken out into a mesh of their own, and what stays. */
export function parted(m: MeshData, topo: Topology, faces: readonly number[]): { out: MeshData; rest: MeshData } {
  const tris = trianglesOfFaces(topo, faces), side = (want: boolean) => { const indices: number[] = [], ids: number[] = []; topo.faces.forEach((f, t) => { if (tris.has(t) === want) { indices.push(m.indices[t * 3]!, m.indices[t * 3 + 1]!, m.indices[t * 3 + 2]!); ids.push(f); } }); return tidy({ positions: m.positions, indices, faces: ids }).mesh; };
  return { out: side(true), rest: side(false) };
}
