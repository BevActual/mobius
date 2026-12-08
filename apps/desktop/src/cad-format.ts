/**
 * Model's part (docs/design/model.md, docs/agent/model.md): `cad/<folder>/<name>.json`, solid shapes in millimetres
 * applied in order: each adds to the part, cuts into it or keeps only where they overlap. The host builds it with
 * Manifold (crates/mobius-workspace/src/cad.rs); here it is read, changed and written, and each shape's box is worked
 * out so the view can pick it and draw it chosen.
 */

export type ShapeKind = 'box' | 'cylinder' | 'sphere' | 'torus' | 'prism' | 'turned';
export type ShapeOp = 'add' | 'cut' | 'keep';
export type Vec3 = [number, number, number];

export interface Shape {
  id: string;
  name: string;
  kind: ShapeKind;
  /** Box: width (x), depth (y), height (z). */
  size?: Vec3;
  /** Cylinder, sphere, torus: the radius (a torus's to the middle of its ring). */
  r?: number;
  /** Cylinder: the top's radius (0 for a cone); the same as `r` when left out. */
  r2?: number;
  /** Cylinder, prism: the height. */
  h?: number;
  /** Torus: the ring's own radius. */
  tube?: number;
  /** Prism: an outline [x, y]; turned: an outline [r, z]. */
  points?: [number, number][];
  /** Where the base centre sits. */
  at: Vec3;
  /** Degrees about x, then y, then z. */
  turn?: Vec3;
  op: ShapeOp;
  colour?: string;
  hidden?: boolean;
  sides?: number;
}

export interface Part { version: 1; shapes: Shape[] }

export const KINDS: readonly ShapeKind[] = ['box', 'cylinder', 'sphere', 'torus', 'prism', 'turned'];
export const MAX_SHAPES = 300;
const MAX_LEN = 1000;
export const PART_COLOUR = '#8a94ff';

const KIND_NAMES: Record<ShapeKind, string> = { box: 'Box', cylinder: 'Cylinder', sphere: 'Sphere', torus: 'Ring', prism: 'Prism', turned: 'Turned' };
export function kindName(s: Pick<Shape, 'kind' | 'r2'>): string {
  return s.kind === 'cylinder' && s.r2 === 0 ? 'Cone' : KIND_NAMES[s.kind];
}
export const OP_NAMES: Record<ShapeOp, string> = { add: 'Add', cut: 'Cut', keep: 'Keep' };

const num = (v: unknown, fallback: number, lo = 0.01, hi = MAX_LEN): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const triple = (v: unknown, fallback: Vec3, lo: number, hi: number): Vec3 => {
  const a = Array.isArray(v) ? v : [];
  return [0, 1, 2].map((i) => num(a[i], fallback[i]!, lo, hi)) as Vec3;
};
const round = (x: number) => Math.round(x * 1000) / 1000;

function readShape(raw: unknown, i: number): Shape | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const kind = KINDS.includes(o.kind as ShapeKind) ? (o.kind as ShapeKind) : null;
  if (!kind) return null;
  const s: Shape = {
    id: typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `s${i + 1}`,
    name: typeof o.name === 'string' && o.name.trim() ? o.name.slice(0, 80) : KIND_NAMES[kind],
    kind,
    at: triple(o.at, [0, 0, 0], -MAX_LEN, MAX_LEN),
    op: o.op === 'cut' || o.op === 'keep' ? o.op : 'add',
  };
  if (kind === 'box') s.size = triple(o.size, [20, 20, 20], 0.01, MAX_LEN);
  if (kind === 'cylinder' || kind === 'sphere' || kind === 'torus') s.r = num(o.r, kind === 'torus' ? 15 : 10);
  if (kind === 'cylinder' && typeof o.r2 === 'number' && Number.isFinite(o.r2)) s.r2 = Math.min(MAX_LEN, Math.max(0, o.r2));
  if (kind === 'cylinder' || kind === 'prism') s.h = num(o.h, kind === 'prism' ? 10 : 20);
  if (kind === 'torus') s.tube = num(o.tube, 4);
  if (kind === 'prism' || kind === 'turned') {
    s.points = (Array.isArray(o.points) ? o.points : []).slice(0, 500).flatMap((p) => (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number' && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [[p[0], p[1]] as [number, number]] : []));
  }
  if (Array.isArray(o.turn)) {
    const t = triple(o.turn, [0, 0, 0], -3600, 3600);
    if (t.some((x) => x !== 0)) s.turn = t;
  }
  if (typeof o.colour === 'string' && /^#[0-9a-f]{6}$/i.test(o.colour)) s.colour = o.colour.toLowerCase();
  if (o.hidden === true) s.hidden = true;
  if (typeof o.sides === 'number' && Number.isFinite(o.sides)) s.sides = Math.round(Math.min(512, Math.max(3, o.sides)));
  return s;
}

export function parsePart(text: string): { part: Part } | { problem: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { problem: 'This part is not JSON any more, so it could not be read. Undo or fix it in a text editor.' }; }
  if (!raw || typeof raw !== 'object') return { problem: 'This part could not be read.' };
  const list = (raw as { shapes?: unknown }).shapes;
  const shapes = (Array.isArray(list) ? list : []).slice(0, MAX_SHAPES).map(readShape).filter((s): s is Shape => !!s);
  const seen = new Set<string>();
  for (const s of shapes) { while (seen.has(s.id)) s.id = `${s.id}x`; seen.add(s.id); }
  return { part: { version: 1, shapes } };
}

/** The file as it is kept: one shape a line, keys in a steady order, defaults left out. */
export function writePart(part: Part): string {
  const lines = part.shapes.map((s) => {
    const o: Record<string, unknown> = { id: s.id, name: s.name, kind: s.kind };
    if (s.size) o.size = s.size.map(round);
    if (s.r !== undefined) o.r = round(s.r);
    if (s.r2 !== undefined) o.r2 = round(s.r2);
    if (s.h !== undefined) o.h = round(s.h);
    if (s.tube !== undefined) o.tube = round(s.tube);
    if (s.points) o.points = s.points.map(([a, b]) => [round(a), round(b)]);
    o.at = s.at.map(round);
    if (s.turn && s.turn.some((x) => x !== 0)) o.turn = s.turn.map(round);
    if (s.op !== 'add') o.op = s.op;
    if (s.colour) o.colour = s.colour;
    if (s.hidden) o.hidden = true;
    if (s.sides !== undefined) o.sides = s.sides;
    return `    ${JSON.stringify(o)}`;
  });
  return `{\n  "version": 1,\n  "shapes": [${lines.length ? `\n${lines.join(',\n')}\n  ` : ''}]\n}\n`;
}

export function freshId(part: Part): string {
  const used = new Set(part.shapes.map((s) => s.id));
  let n = part.shapes.length + 1;
  while (used.has(`s${n}`)) n += 1;
  return `s${n}`;
}

/** A new shape of a kind, a sensible size, standing at `at`. */
export function newShape(part: Part, kind: ShapeKind | 'cone', at: Vec3 = [0, 0, 0]): Shape {
  const id = freshId(part);
  const base = { id, at, op: 'add' as const };
  switch (kind) {
    case 'box': return { ...base, name: 'Box', kind, size: [20, 20, 20] };
    case 'cylinder': return { ...base, name: 'Cylinder', kind, r: 10, h: 20 };
    case 'cone': return { ...base, name: 'Cone', kind: 'cylinder', r: 10, r2: 0, h: 20 };
    case 'sphere': return { ...base, name: 'Sphere', kind, r: 10 };
    case 'torus': return { ...base, name: 'Ring', kind, r: 15, tube: 4 };
    case 'prism': return { ...base, name: 'Prism', kind, points: [[-10, -10], [10, -10], [0, 10]], h: 10 };
    case 'turned': return { ...base, name: 'Turned', kind, points: [[0, 0], [10, 0], [6, 20], [0, 20]] };
  }
}

/** A shape's own box before it is turned and placed: base centre at the origin. */
export function localBox(s: Shape): { min: Vec3; max: Vec3 } {
  switch (s.kind) {
    case 'box': { const [w, d, h] = s.size ?? [20, 20, 20]; return { min: [-w / 2, -d / 2, 0], max: [w / 2, d / 2, h] }; }
    case 'cylinder': { const r = Math.max(s.r ?? 10, s.r2 ?? s.r ?? 10); return { min: [-r, -r, 0], max: [r, r, s.h ?? 20] }; }
    case 'sphere': { const r = s.r ?? 10; return { min: [-r, -r, 0], max: [r, r, 2 * r] }; }
    case 'torus': { const t = Math.min(s.tube ?? 4, s.r ?? 15); const r = (s.r ?? 15) + t; return { min: [-r, -r, 0], max: [r, r, 2 * t] }; }
    case 'prism': {
      const p = s.points?.length ? s.points : [[0, 0] as [number, number]];
      return { min: [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), 0], max: [Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1])), s.h ?? 10] };
    }
    case 'turned': {
      const p = s.points?.length ? s.points : [[0, 0] as [number, number]];
      const r = Math.max(0, ...p.map((q) => q[0]));
      return { min: [-r, -r, Math.min(...p.map((q) => q[1]))], max: [r, r, Math.max(...p.map((q) => q[1]))] };
    }
  }
}

/** Turns a point by degrees about x, then y, then z (as Manifold's rotate does). */
export function turnPoint(p: Vec3, turn?: Vec3): Vec3 {
  if (!turn) return p;
  let [x, y, z] = p;
  const [ax, ay, az] = turn.map((d) => (d * Math.PI) / 180) as Vec3;
  if (ax) { const c = Math.cos(ax), s = Math.sin(ax); [y, z] = [y * c - z * s, y * s + z * c]; }
  if (ay) { const c = Math.cos(ay), s = Math.sin(ay); [x, z] = [x * c + z * s, -x * s + z * c]; }
  if (az) { const c = Math.cos(az), s = Math.sin(az); [x, y] = [x * c - y * s, x * s + y * c]; }
  return [x, y, z];
}

/** The eight corners of a shape's box, turned and placed: what the view draws round the chosen shape. */
export function boxCorners(s: Shape): Vec3[] {
  const { min, max } = localBox(s);
  const out: Vec3[] = [];
  for (const z of [min[2], max[2]]) for (const y of [min[1], max[1]]) for (const x of [min[0], max[0]]) {
    const t = turnPoint([x, y, z], s.turn);
    out.push([t[0] + s.at[0], t[1] + s.at[1], t[2] + s.at[2]]);
  }
  return out;
}

/** Where a ray from `o` along `d` first meets a shape's (turned) box, as a distance along it, or null. */
export function hitShape(s: Shape, o: Vec3, d: Vec3): number | null {
  // Into the shape's own frame: take away its place, then turn back (z, then y, then x).
  const back = (p: Vec3): Vec3 => {
    if (!s.turn) return p;
    const [ax, ay, az] = s.turn.map((deg) => (-deg * Math.PI) / 180) as Vec3;
    let [x, y, z] = p;
    if (az) { const c = Math.cos(az), sn = Math.sin(az); [x, y] = [x * c - y * sn, x * sn + y * c]; }
    if (ay) { const c = Math.cos(ay), sn = Math.sin(ay); [x, z] = [x * c + z * sn, -x * sn + z * c]; }
    if (ax) { const c = Math.cos(ax), sn = Math.sin(ax); [y, z] = [y * c - z * sn, y * sn + z * c]; }
    return [x, y, z];
  };
  const lo = back([o[0] - s.at[0], o[1] - s.at[1], o[2] - s.at[2]]);
  const ld = back(d);
  const { min, max } = localBox(s);
  let t0 = -Infinity, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ld[i]!) < 1e-12) { if (lo[i]! < min[i]! || lo[i]! > max[i]!) return null; continue; }
    const a = (min[i]! - lo[i]!) / ld[i]!, b = (max[i]! - lo[i]!) / ld[i]!;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (t1 < Math.max(t0, 0)) return null;
  return Math.max(t0, 0);
}

/** The shape nearest the eye along a ray, if any; hidden ones are left out. */
export function pickShape(part: Part, o: Vec3, d: Vec3): string | null {
  let best: { id: string; t: number } | null = null;
  for (const s of part.shapes) {
    if (s.hidden) continue;
    const t = hitShape(s, o, d);
    if (t !== null && (!best || t < best.t)) best = { id: s.id, t };
  }
  return best?.id ?? null;
}

/** The part's colour: the first shape's. */
export function partColour(part: Part): string {
  return part.shapes[0]?.colour ?? PART_COLOUR;
}

/** What the host sends back for a built part. */
export interface PartMesh { positions: Float32Array; triangles: Uint32Array; volume: number; min: Vec3; max: Vec3; problems: { id: string; problem: string }[] }

function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
export function readMesh(raw: { positions: string; triangles: string; volume: number; min: number[]; max: number[]; problems?: { id: string; problem: string }[] }): PartMesh {
  return {
    positions: new Float32Array(fromBase64(raw.positions)),
    triangles: new Uint32Array(fromBase64(raw.triangles)),
    volume: raw.volume,
    min: [raw.min[0] ?? 0, raw.min[1] ?? 0, raw.min[2] ?? 0],
    max: [raw.max[0] ?? 0, raw.max[1] ?? 0, raw.max[2] ?? 0],
    problems: raw.problems ?? [],
  };
}

/** Millimetres for people: "12.5 mm", up to two places. */
export function mm(x: number): string {
  return `${Math.round(x * 100) / 100} mm`;
}
