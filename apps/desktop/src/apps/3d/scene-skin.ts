/**
 * What is on a person's skin besides its own color: moles, birthmarks, scars, bruises and tattoos, makeup, and polish on
 * the nails. In a person they are a few numbers each. Here each is laid on the skin's pictures: from where it is, the
 * skin round it is rolled out flat, corner by corner, so a tattoo goes round an arm and over the edges of the picture.
 */
import { TATTOOS } from './scene-tattoos';
import type { Vec3 } from './scene-format';

export type MarkKind = 'mole' | 'birthmark' | 'scar' | 'bruise' | 'tattoo';
export interface Mark {
  kind: MarkKind;
  on: 'face' | 'body';
  /** Where on that skin's picture, 0 to 1 from its left and its top. */
  at: [number, number];
  /** Across, in metres. */
  size: number;
  /** In degrees, the way a clock goes; 0 stands upright. */
  turn?: number;
  /** How strong it is, 0 to 1. */
  much?: number;
  colour?: string;
  /** Which tattoo (`TATTOOS`) or which scar (`SCARS`). */
  what?: string;
  /** A tattoo of words. */
  words?: string;
  /** Drawn by hand: lines of x, y after one another, in metres from `at`, y down. */
  lines?: number[][];
}
export const MOST_MARKS = 60;
export const MARKS: Record<MarkKind, { name: string; size: number; least: number; most: number; much: number; colour: string }> = {
  mole: { name: 'Mole', size: 0.0035, least: 0.001, most: 0.015, much: 0.85, colour: '#4a2a1c' },
  birthmark: { name: 'Birthmark', size: 0.03, least: 0.005, most: 0.2, much: 0.5, colour: '#8a4a3a' },
  scar: { name: 'Scar', size: 0.04, least: 0.005, most: 0.3, much: 0.7, colour: '' },
  bruise: { name: 'Bruise', size: 0.05, least: 0.01, most: 0.15, much: 0.5, colour: '#5a3a5e' },
  tattoo: { name: 'Tattoo', size: 0.09, least: 0.01, most: 0.5, much: 0.9, colour: '#1b2126' },
};
export const SCARS: Record<string, string> = { thin: 'Thin', raised: 'Raised', stitched: 'Stitched', burn: 'Burn' };
export const MAKEUP = { lips: 'Lips', lids: 'Eye shadow', line: 'Eyeliner', cheeks: 'Blush' } as const;
export type Made = { colour: string; much: number; /** Lips: how wet they look. */ gloss?: number };
export type Makeup = Partial<Record<keyof typeof MAKEUP, Made>>;
export const MAKEUP_START: Record<keyof typeof MAKEUP, Made> = { lips: { colour: '#9e2b33', much: 0.7, gloss: 0.3 }, lids: { colour: '#7a5147', much: 0.5 }, line: { colour: '#17110f', much: 0.85 }, cheeks: { colour: '#c8605c', much: 0.35 } };

/** Places by name, for whoever has no picture to point at. */
export const PLACES: Record<string, readonly [on: 'face' | 'body', x: number, y: number]> = { forehead: ['face', 0.5, 0.2746], chin: ['face', 0.5, 0.5615], nose: ['face', 0.5, 0.4515], 'bridge of the nose': ['face', 0.5, 0.397], 'left cheek': ['face', 0.6101, 0.4695], 'left cheekbone': ['face', 0.6549, 0.4226], 'left temple': ['face', 0.6963, 0.3331], 'left eyebrow': ['face', 0.582, 0.3129], 'left jaw': ['face', 0.7129, 0.5716], 'left side of the lip': ['face', 0.5491, 0.4937], 'right cheek': ['face', 0.3898, 0.4695], 'right cheekbone': ['face', 0.3451, 0.4226], 'right temple': ['face', 0.3037, 0.3331], 'right eyebrow': ['face', 0.418, 0.3129], 'right jaw': ['face', 0.2871, 0.5716], 'right side of the lip': ['face', 0.4508, 0.4937], chest: ['body', 0.3805, 0.2238], belly: ['body', 0.3805, 0.4004], 'upper back': ['body', 0.2235, 0.0423], 'lower back': ['body', 0.1614, 0.4293], 'back of the neck': ['body', 0.2811, 0.0331], 'left chest': ['body', 0.4422, 0.2472], 'left shoulder blade': ['body', 0.5556, 0.0779], 'left ribs': ['body', 0.5389, 0.3479], 'left side of the neck': ['body', 0.4505, 0.0555], 'left shoulder': ['body', 0.5521, 0.1538], 'left upper arm': ['body', 0.5964, 0.1602], 'left inner arm': ['body', 0.6063, 0.211], 'left forearm': ['body', 0.6951, 0.1562], 'left inner forearm': ['body', 0.7018, 0.1973], 'left wrist': ['body', 0.7409, 0.1624], 'left hand': ['body', 0.6469, 0.9043], 'left thigh': ['body', 0.4765, 0.6174], 'left outer thigh': ['body', 0.535, 0.6028], 'left shin': ['body', 0.5369, 0.7842], 'left calf': ['body', 0.6022, 0.7557], 'left ankle': ['body', 0.5903, 0.8532], 'left foot': ['body', 0.3077, 0.8998], 'right chest': ['body', 0.3188, 0.2472], 'right shoulder blade': ['body', 0.2054, 0.0779], 'right ribs': ['body', 0.2222, 0.3479], 'right side of the neck': ['body', 0.3106, 0.0555], 'right shoulder': ['body', 0.209, 0.1538], 'right upper arm': ['body', 0.1647, 0.1602], 'right inner arm': ['body', 0.1548, 0.211], 'right forearm': ['body', 0.066, 0.1562], 'right inner forearm': ['body', 0.0592, 0.1973], 'right wrist': ['body', 0.0201, 0.1624], 'right hand': ['body', 0.4775, 0.9039], 'right thigh': ['body', 0.2845, 0.6174], 'right outer thigh': ['body', 0.2261, 0.6028], 'right shin': ['body', 0.2242, 0.7842], 'right calf': ['body', 0.1589, 0.7557], 'right ankle': ['body', 0.1707, 0.8532], 'right foot': ['body', 0.0817, 0.8998] };
/** The nails on the body's picture: middle, then half of one to its tip, then half across. In hundred-thousandths. */
const NAILS = [[58735, 94344, -179, 298, -269, -178], [62382, 98222, -119, 306, -265, -100], [67902, 98540, 150, 308, -269, 127], [71079, 95473, 280, 213, -165, 227], [71573, 91836, 251, 35, -29, 197], [28046, 97965, -144, 244, 240, 134], [31279, 98739, 9, 171, 172, -5], [33608, 97857, 50, 121, 132, -54], [35430, 96224, 91, 83, 110, -118], [36309, 94203, 145, 54, 53, -134], [53706, 94296, 179, 298, 269, -178], [50059, 98174, 119, 306, 265, -100], [44539, 98491, -150, 308, 269, 127], [41362, 95425, -280, 213, 165, 227], [40868, 91788, -251, 35, 29, 197], [10899, 97965, 144, 244, -240, 134], [7666, 98739, -9, 171, -172, -5], [5337, 97857, -50, 121, -132, -54], [3515, 96224, -91, 83, -110, -118], [2635, 94203, -145, 54, -53, -134]];

const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const hex = (v: unknown): string | undefined => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
export function readMarks(v: unknown): Mark[] | undefined {
  const out = (Array.isArray(v) ? v : []).slice(0, MOST_MARKS).flatMap((x: unknown): Mark[] => {
    const r = x as Record<string, unknown> | null; if (!r || typeof r !== 'object' || typeof r.kind !== 'string' || !(r.kind in MARKS)) return [];
    const kind = r.kind as MarkKind, of = MARKS[kind], named = typeof r.at === 'string' ? PLACES[r.at.toLowerCase()] : undefined, at = named ? [named[1], named[2]] : r.at;
    if (!Array.isArray(at) || at.length !== 2 || !at.every((n) => typeof n === 'number' && n >= 0 && n <= 1)) return [];
    const lines = Array.isArray(r.lines) ? r.lines.slice(0, 200).flatMap((l: unknown) => (Array.isArray(l) && l.length >= 2 && l.length <= 2000 && l.every((n) => typeof n === 'number' && Math.abs(n) < 1) ? [(l as number[]).slice(0, l.length - (l.length % 2))] : [])) : [];
    const turn = num(r.turn, 0, -360, 360), much = num(r.much, of.much, 0, 1), c = hex(r.colour), what = typeof r.what === 'string' && (kind === 'tattoo' ? r.what in TATTOOS : kind === 'scar' && r.what in SCARS) ? r.what : undefined, words = kind === 'tattoo' && typeof r.words === 'string' ? r.words.slice(0, 60).trim() : '';
    return [{ kind, on: named ? named[0] : r.on === 'body' ? 'body' : 'face', at: at as [number, number], size: num(r.size, of.size, of.least, of.most), ...(turn ? { turn } : {}), ...(much !== of.much ? { much } : {}), ...(c ? { colour: c } : {}), ...(what ? { what } : {}), ...(words ? { words } : {}), ...(lines.length ? { lines } : {}) }];
  });
  return out.length ? out : undefined;
}
export function readMakeup(v: unknown): Makeup | undefined {
  const r = (v ?? {}) as Record<string, { colour?: unknown; much?: unknown; gloss?: unknown } | undefined>, out: Makeup = {};
  for (const k of Object.keys(MAKEUP) as (keyof Makeup)[]) { const m = r[k], c = hex(m?.colour); if (m && c) { const much = num(m.much, MAKEUP_START[k].much, 0, 1); if (much) out[k] = { colour: c, much, ...(k === 'lips' && num(m.gloss, 0, 0, 1) ? { gloss: num(m.gloss, 0, 0, 1) } : {}) }; } }
  return Object.keys(out).length ? out : undefined;
}

// ---- Rolled out flat ----
export interface Surface { positions: ArrayLike<number>; indices: ArrayLike<number>; uvs: ArrayLike<number>; /** The corner each goes with where the picture's edge parts them. */ round?: ArrayLike<number> }
interface Known { weld: Uint32Array; next: number[][]; normals: Float32Array; at: number[][] }
const known = new WeakMap<object, Known>();
const unit = (v: Vec3): Vec3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function know(s: Surface): Known {
  const had = known.get(s.positions as object); if (had) return had;
  const n = s.positions.length / 3, weld = Uint32Array.from({ length: n }, (_, i) => s.round?.[i] ?? i), near = Array.from({ length: n }, () => new Set<number>()), normals = new Float32Array(n * 3), at: number[][] = Array.from({ length: n }, () => []), P = (i: number): Vec3 => [s.positions[i * 3]!, s.positions[i * 3 + 1]!, s.positions[i * 3 + 2]!];
  for (let t = 0; t < s.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => weld[s.indices[t + k]!]!) as [number, number, number], p = P(a), q = P(b), r = P(c), m = cross([q[0] - p[0], q[1] - p[1], q[2] - p[2]], [r[0] - p[0], r[1] - p[1], r[2] - p[2]]);
    for (const [i, j, k] of [[a, b, c], [b, c, a], [c, a, b]] as const) { near[i]!.add(j).add(k); at[i]!.push(t); for (let d = 0; d < 3; d++) normals[i * 3 + d]! += m[d]!; }
  }
  for (let i = 0; i < n; i++) { const u = unit([normals[i * 3]!, normals[i * 3 + 1]!, normals[i * 3 + 2]!]); normals.set(u, i * 3); }
  const out: Known = { weld, next: near.map((x) => [...x]), normals, at };
  known.set(s.positions as object, out); return out;
}
/** The triangle of the picture a place is in, and how much of each of its corners. */
export function findAt(s: Surface, at: readonly [number, number]): { tri: number; part: Vec3 } | null {
  let best: { tri: number; part: Vec3 } | null = null, off = 0.02;
  for (let t = 0; t < s.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => s.indices[t + k]! * 2) as [number, number, number], ax = s.uvs[a]!, ay = s.uvs[a + 1]!, bx = s.uvs[b]! - ax, by = s.uvs[b + 1]! - ay, cx = s.uvs[c]! - ax, cy = s.uvs[c + 1]! - ay, d = bx * cy - cx * by;
    if (Math.abs(d) < 1e-14) continue;
    const x = at[0] - ax, y = at[1] - ay, u = (x * cy - cx * y) / d, v = (bx * y - x * by) / d, w = 1 - u - v, low = Math.min(u, v, w);
    if (low >= 0) return { tri: t / 3, part: [w, u, v] };
    // Just beside the edge of the picture: the nearest it has.
    const far = Math.hypot(x - (bx + cx) / 3, y - (by + cy) / 3); if (far < off) { off = far; const k = [w, u, v].map((z) => Math.max(0, z)), sum = k[0]! + k[1]! + k[2]!; best = { tri: t / 3, part: k.map((z) => z / sum) as Vec3 }; }
  }
  return best;
}
export interface Flat { /** Each corner's place, x to the right and y down as one looks at the skin, in metres; not there when too far. */ places: Map<number, readonly [number, number]>; /** The triangles all of whose corners are there. */ tris: number[]; /** Right, down and out at the middle. */ side: Vec3; down: Vec3; out: Vec3 }
/** The corners within reach of a triangle, going along the skin. */
function near(s: Surface, k: Known, tri: number, reach: number): number[] {
  const P = s.positions, a = k.weld[s.indices[tri * 3]!]!, got = new Set([a]), list = [a];
  for (let i = 0; i < list.length; i++) for (const j of k.next[list[i]!]!) if (!got.has(j) && Math.hypot(P[j * 3]! - P[a * 3]!, P[j * 3 + 1]! - P[a * 3 + 1]!, P[j * 3 + 2]! - P[a * 3 + 2]!) < reach) { got.add(j); list.push(j); }
  return list;
}
/** Which way an arm, a leg, a finger or the neck goes here, its upper end first; null where the skin is no such thing. */
function limbAt(s: Surface, k: Known, tri: number): Vec3 | null {
  const list = near(s, k, tri, 0.13), m = new Float64Array(9); if (list.length < 12) return null;
  for (const i of list) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) m[a * 3 + b]! += (k.normals[i * 3 + a]! * k.normals[i * 3 + b]!) / list.length;
  // What faces every way but one goes along that one.
  const most = (take: (v: Vec3) => Vec3): Vec3 => { let v: Vec3 = [0.3, 0.5, 0.8]; for (let n = 0; n < 60; n++) v = unit(take(v)); return v; }, by = (v: Vec3): Vec3 => [0, 1, 2].map((a) => m[a * 3]! * v[0] + m[a * 3 + 1]! * v[1] + m[a * 3 + 2]! * v[2]) as Vec3;
  const along = most((v) => { const w = by(v); return [v[0] - w[0], v[1] - w[1], v[2] - w[2]]; }), least = dot(along, by(along)), first = most(by), middle = 1 - least - dot(first, by(first));
  if (least > 0.09 || middle < 0.25) return null;
  return along[2] < 0 ? [-along[0], -along[1], -along[2]] : along;
}
/** For what goes round a limb: how far round each corner is, as so many of `size` as fit, and how far along. Null where there is no limb. */
function roundLimb(s: Surface, from: { tri: number; part: Vec3 }, size: number, turn: number): { flat: Flat; whole: number } | null {
  const k = know(s), P = s.positions, limb = limbAt(s, k, from.tri); if (!limb) return null;
  const at = [0, 1, 2].map((d) => [0, 1, 2].reduce((t, c) => t + P[k.weld[s.indices[from.tri * 3 + c]!]! * 3 + d]! * from.part[c]!, 0)) as Vec3, list = near(s, k, from.tri, 0.2), h = (i: number) => dot([P[i * 3]! - at[0], P[i * 3 + 1]! - at[1], P[i * 3 + 2]! - at[2]], limb);
  const ring = list.filter((i) => Math.abs(h(i)) < 0.03); if (ring.length < 6) return null;
  const mid = [0, 1, 2].map((d) => { let lo = Infinity, hi = -Infinity; for (const i of ring) { const v = P[i * 3 + d]!; lo = Math.min(lo, v); hi = Math.max(hi, v); } return (lo + hi) / 2; }) as Vec3, l = dot([mid[0] - at[0], mid[1] - at[1], mid[2] - at[2]], limb), c: Vec3 = [mid[0] - limb[0] * l, mid[1] - limb[1] * l, mid[2] - limb[2] * l];
  const out = unit([at[0] - c[0], at[1] - c[1], at[2] - c[2]]), side = unit(cross(limb, out)), down: Vec3 = [-limb[0], -limb[1], -limb[2]], wide = ring.reduce((t, i) => { const q: Vec3 = [P[i * 3]! - c[0], P[i * 3 + 1]! - c[1], P[i * 3 + 2]! - c[2]]; return t + Math.hypot(dot(q, out), dot(q, side)); }, 0) / ring.length;
  const times = Math.max(1, Math.round((2 * Math.PI * wide) / size)), whole = times * size, places = new Map<number, readonly [number, number]>(), has = new Set(list), tris = new Set<number>(), lean = Math.tan((Math.max(-60, Math.min(60, turn)) * Math.PI) / 180);
  for (const i of list) { const q: Vec3 = [P[i * 3]! - c[0], P[i * 3 + 1]! - c[1], P[i * 3 + 2]! - c[2]], a = Math.atan2(dot(q, side), dot(q, out)); places.set(i, [(a / (2 * Math.PI)) * whole, -dot(q, limb) - Math.sin(a) * wide * lean]); for (const t of k.at[i]!) if ([0, 1, 2].every((n) => has.has(k.weld[s.indices[t + n]!]!))) tris.add(t / 3); }
  return { flat: { places, tris: [...tris], side, down, out }, whole };
}
/** The skin round a place rolled out flat, as far as `reach`. */
export function rolledOut(s: Surface, from: { tri: number; part: Vec3 }, reach: number): Flat {
  const k = know(s), P = (i: number): Vec3 => [s.positions[i * 3]!, s.positions[i * 3 + 1]!, s.positions[i * 3 + 2]!], N = (i: number): Vec3 => [k.normals[i * 3]!, k.normals[i * 3 + 1]!, k.normals[i * 3 + 2]!];
  const own = [0, 1, 2].map((c) => k.weld[s.indices[from.tri * 3 + c]!]!), mid = [0, 1, 2].map((d) => own.reduce((t, i, c) => t + P(i)[d]! * from.part[c]!, 0)) as Vec3, out = unit([0, 1, 2].map((d) => own.reduce((t, i, c) => t + N(i)[d]! * from.part[c]!, 0)) as Vec3);
  // Upright is along an arm or a leg; elsewhere up; where the skin lies flat, away from the one it faces.
  const limb = limbAt(s, k, from.tri), up0: Vec3 = limb ?? (Math.abs(out[2]) > 0.85 ? [0, 1, 0] : [0, 0, 1]), side = unit(cross(up0, out)), down = cross(side, out);
  const places = new Map<number, readonly [number, number]>(), sides = new Map<number, Vec3>(), far = new Map<number, number>(), wait: { i: number; d: number }[] = [];
  const turned = (v: Vec3, n: Vec3): Vec3 => { const l = dot(v, n); return unit([v[0] - n[0] * l, v[1] - n[1] * l, v[2] - n[2] * l]); };
  /** From a place whose own right is known to a corner, along the skin. */
  const step = (a: Vec3, n: Vec3, right: Vec3, b: Vec3): [number, number] => { const e: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...e), h = dot(e, n), f: Vec3 = [e[0] - n[0] * h, e[1] - n[1] * h, e[2] - n[2] * h], m = Math.hypot(...f) || 1, below = cross(right, n); return [(dot(f, right) * l) / m, (dot(f, below) * l) / m]; };
  for (const i of own) { const [x, y] = step(mid, out, side, P(i)); places.set(i, [x, y]); sides.set(i, turned(side, N(i))); far.set(i, Math.hypot(x, y)); wait.push({ i, d: Math.hypot(x, y) }); }
  const sure = new Set<number>();
  while (wait.length) {
    let low = 0; for (let j = 1; j < wait.length; j++) if (wait[j]!.d < wait[low]!.d) low = j;
    const { i, d } = wait[low]!; wait[low] = wait[wait.length - 1]!; wait.pop();
    if (sure.has(i) || d > far.get(i)!) continue;
    // From all that are sure round it, the nearer the more.
    if (!own.includes(i)) {
      let x = 0, y = 0, w = 0; const r: Vec3 = [0, 0, 0], p = P(i);
      for (const j of k.next[i]!) if (sure.has(j)) { const q = P(j), l = 1 / (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) + 1e-6), [a, b] = step(q, N(j), sides.get(j)!, p), at = places.get(j)!; x += (at[0] + a) * l; y += (at[1] + b) * l; w += l; for (let c = 0; c < 3; c++) r[c]! += sides.get(j)![c]! * l; }
      places.set(i, [x / w, y / w]); sides.set(i, turned(r, N(i)));
    }
    sure.add(i);
    const p = P(i); if (d > reach) continue;
    for (const j of k.next[i]!) { if (sure.has(j)) continue; const q = P(j), to = d + Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (to < (far.get(j) ?? Infinity)) { far.set(j, to); wait.push({ i: j, d: to }); } }
  }
  const tris = new Set<number>(), edge = new Map<number, readonly [number, number]>();
  for (const i of sure) for (const t of k.at[i]!) if ([0, 1, 2].every((c) => sure.has(k.weld[s.indices[t + c]!]!))) tris.add(t / 3);
  for (const i of sure) edge.set(i, places.get(i)!);
  return { places: edge, tris: [...tris], side, down, out };
}
/** Where a place of a triangle is, rolled out. */
export function placeOn(s: Surface, flat: Flat, tri: number, part: Vec3): [number, number] | null {
  const k = know(s), at = [0, 1, 2].map((c) => flat.places.get(k.weld[s.indices[tri * 3 + c]!]!)); if (at.some((a) => !a)) return null;
  return [0, 1].map((d) => at.reduce((t, a, c) => t + a![d]! * part[c]!, 0)) as [number, number];
}

// ---- Drawn ----
/** Dots a metre a mark is drawn with, before it is laid on the skin. */
const FINE = 6000, WIDEST = 1400;
const chance = (seed: number) => { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const canvas = (n: number) => { const c = new OffscreenCanvas(n, n), x = c.getContext('2d', { willReadFrequently: true })!; x.translate(n / 2, n / 2); return x; };
/** An edge no two of which are alike. */
function blob(x: OffscreenCanvasRenderingContext2D, r: number, seed: number, rough: number): void {
  const go = chance(seed), waves = Array.from({ length: 6 }, (_, k) => [go() * 7, (rough * go()) / (1 + k * 0.5)] as const); x.beginPath();
  for (let i = 0; i <= 72; i++) { const a = (i / 72) * Math.PI * 2, d = r * (1 + waves.reduce((t, [p, h], k) => t + h * Math.sin(a * (k + 1) + p), 0)); x.lineTo(Math.cos(a) * d, Math.sin(a) * d * (1 - rough * 0.5)); }
  x.closePath(); x.fill();
}
interface Drawn { ink: Uint8ClampedArray; /** Its height in millimetres, when it is not level with the skin. */ high: Float32Array | null; across: number; /** Dots a metre. */ fine: number }
/** How far from its middle a mark goes, in metres. */
export const reachOf = (m: Mark): number => Math.max(m.size * (m.words ? 0.55 : m.what && TATTOOS[m.what]?.round ? 1 : 0.72), ...(m.lines ?? []).flatMap((l) => l.map((v) => Math.abs(v) * 1.45 + 0.006)));
function drawn(m: Mark, skin: string): Drawn {
  const reach = reachOf(m), fine = Math.min(Math.max(FINE, 90 / m.size), WIDEST / (reach * 2)), n = Math.max(8, Math.ceil(reach * 2 * fine)), x = canvas(n), of = MARKS[m.kind], much = m.much ?? of.much, seed = Math.round((m.at[0] * 7919 + m.at[1] * 104729) * 1000), go = chance(seed), px = m.size * fine;
  const mix = (a: string, b: string, t: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('')}`, a8 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
  let high: Float32Array | null = null; x.lineCap = 'round'; x.lineJoin = 'round';
  const lineOf = (l: readonly number[]) => { x.beginPath(); for (let i = 0; i < l.length; i += 2) { const px_ = l[i]! * fine, py = l[i + 1]! * fine; if (!i) x.moveTo(px_, py); else if (i + 3 < l.length) x.quadraticCurveTo(px_, py, ((l[i]! + l[i + 2]!) / 2) * fine, ((l[i + 1]! + l[i + 3]!) / 2) * fine); else x.lineTo(px_, py); } if (l.length === 2) x.lineTo(l[0]! * fine + 0.1, l[1]! * fine); };
  const heights = (mm: number, blur: number) => { const h = new OffscreenCanvas(n, n), y = h.getContext('2d', { willReadFrequently: true })!; y.filter = `blur(${Math.max(0.5, blur)}px)`; y.drawImage(x.canvas, 0, 0); const d = y.getImageData(0, 0, n, n).data; return Float32Array.from({ length: n * n }, (_, i) => (d[i * 4 + 3]! / 255) * mm); };
  x.save(); x.rotate(((m.turn ?? 0) * Math.PI) / 180);
  const colour = m.colour ?? of.colour;
  if (m.kind === 'mole') { x.filter = `blur(${Math.max(0.6, px * 0.07)}px)`; x.fillStyle = `${colour}${a8(much)}`; blob(x, px * 0.42, seed, 0.1); x.fillStyle = `${mix(colour, '#000000', 0.45)}${a8(much * 0.5)}`; blob(x, px * 0.2, seed + 1, 0.3); high = heights(Math.min(0.5, m.size * 90), px * 0.12); }
  if (m.kind === 'birthmark') { x.filter = `blur(${px * 0.012}px)`; x.fillStyle = `${colour}${a8(much)}`; blob(x, px * 0.38, seed, 0.32); x.filter = `blur(${px * 0.03}px)`; x.globalCompositeOperation = 'source-atop'; for (let i = 0; i < 24; i++) { x.fillStyle = `${mix(colour, i % 2 ? '#000000' : skin, 0.35)}50`; x.beginPath(); x.ellipse((go() - 0.5) * px, (go() - 0.5) * px, px * 0.08 * (0.4 + go()), px * 0.06, go() * 3, 0, 7); x.fill(); } }
  if (m.kind === 'bruise') { for (const [r, c, t] of [[0.42, '#8a7a3a', 0.4], [0.32, colour, 0.75], [0.17, mix(colour, '#3a1020', 0.5), 0.6]] as const) { x.filter = `blur(${px * 0.07}px)`; x.fillStyle = `${c}${a8(much * t)}`; blob(x, px * r, seed + r * 100, 0.22); } }
  if (m.kind === 'scar') {
    const what = m.what ?? 'thin', pale = m.colour ?? mix(skin, '#ffd9cf', 0.55), red = mix(skin, '#a8323a', 0.4), lines = m.lines ?? [Array.from({ length: 24 }, (_, i) => { const t = Math.floor(i / 2) / 11 - 0.5; return i % 2 ? (Math.sin(t * 5 + seed) * 0.035 + (go() - 0.5) * 0.012) * m.size : t * m.size * 0.96; })];
    if (what === 'burn') { x.filter = `blur(${px * 0.02}px)`; x.fillStyle = `${red}${a8(much * 0.8)}`; blob(x, px * 0.42, seed, 0.24); x.globalCompositeOperation = 'source-atop'; x.filter = `blur(${px * 0.008}px)`; for (let i = 0; i < 90; i++) { x.fillStyle = `${i % 3 ? pale : mix(red, '#5a1a1a', 0.4)}${a8(much * 0.55)}`; x.beginPath(); x.ellipse((go() - 0.5) * px * 0.9, (go() - 0.5) * px * 0.9, px * 0.05 * (0.3 + go()), px * 0.02, go() * 3, 0, 7); x.fill(); }
      const c = heights(0.35, 1); for (let i = 0; i < c.length; i++) c[i]! *= 0.55 + 0.45 * Math.sin(i * 0.19 + Math.sin(i * 0.0031) * 5); high = c;
    } else {
      const w = Math.max(1.6, (what === 'raised' ? 0.0042 : 0.0022) * fine * Math.min(1.6, Math.max(0.5, m.size / 0.05)));
      for (const [k, c, t] of [[2.6, red, 0.35], [1, pale, 0.95]] as const) { x.filter = `blur(${w * (k > 1 ? 0.5 : 0.16)}px)`; x.strokeStyle = `${c}${a8(much * t)}`; for (const l of lines) for (let part = 0; part < 1; part++) { x.lineWidth = w * k; lineOf(l); x.stroke(); } }
      if (what === 'stitched') { x.filter = `blur(${w * 0.14}px)`; x.strokeStyle = `${pale}${a8(much * 0.85)}`; x.lineWidth = w * 0.55; for (const l of lines) { let gone = 0; const every = 0.0065 * fine * Math.max(0.6, Math.min(1.4, m.size / 0.05)); for (let i = 2; i < l.length; i += 2) { const ax = l[i - 2]! * fine, ay = l[i - 1]! * fine, dx = l[i]! * fine - ax, dy = l[i + 1]! * fine - ay, d = Math.hypot(dx, dy); for (; gone < d; gone += every) { const px_ = ax + (dx * gone) / d, py = ay + (dy * gone) / d, s = (w * 2.6) / d; x.beginPath(); x.moveTo(px_ - dy * s, py + dx * s); x.lineTo(px_ + dy * s, py - dx * s); x.stroke(); } gone -= d; } } }
      high = heights(what === 'raised' ? 0.9 : -0.22, w * 0.25);
    }
  }
  if (m.kind === 'tattoo') {
    x.filter = `blur(${Math.max(0.3, 0.00016 * fine)}px)`; x.strokeStyle = x.fillStyle = `${colour}${a8(much)}`;
    if (m.lines) { x.lineWidth = Math.max(1, 0.0013 * fine); for (const l of m.lines) { lineOf(l); x.stroke(); } }
    else if (m.words) { let t = px; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `italic 600 ${t}px "Snell Roundhand", "Segoe Script", "Brush Script MT", Georgia, serif`; t *= (px * 0.98) / x.measureText(m.words).width; x.font = x.font.replace(/[\d.]+px/, `${Math.min(t, px * 0.6)}px`); x.fillText(m.words, 0, 0); }
    else { const t = TATTOOS[m.what ?? 'rose'] ?? TATTOOS.rose!; x.scale(px / 100, px / 100); x.lineWidth = Math.max(1.5, 0.0007 * (100 / m.size)); if (t.round) for (const i of [-1, 0, 1]) { x.save(); x.beginPath(); x.rect(-50 + i * 100 - 0.2, -60, 100.4, 120); x.clip(); x.translate(i * 100, 0); t.draw(x); x.restore(); } else t.draw(x); }
  }
  x.restore();
  return { ink: x.getImageData(0, 0, n, n).data, high, across: n, fine };
}

/** Lays marks on a skin's picture `size` dots across: on its colors, or what they raise on its bumps (where each dot faces). */
export function layMarks(marks: readonly Mark[], s: Surface, to: Uint8ClampedArray, size: number, skin: string, what: 'colour' | 'bumps'): void {
  const weld = know(s).weld;
  for (const m of marks) {
    if (what === 'bumps' && !raises(m)) continue;
    const from = findAt(s, m.at); if (!from) continue;
    const ring = m.kind === 'tattoo' && !m.words && !m.lines && TATTOOS[m.what ?? '']?.round ? roundLimb(s, from, m.size, m.turn ?? 0) : null, flat = ring?.flat ?? rolledOut(s, from, reachOf(m) + 0.012), d = drawn(ring ? { ...m, turn: 0 } : m, skin), done = new Set<number>(), half = d.across / 2; if (what === 'bumps' && !d.high) continue;
    for (const t of flat.tris) {
      const c = [0, 1, 2].map((k) => s.indices[t * 3 + k]!), u = c.map((i) => s.uvs[i * 2]! * size - 0.5), v = c.map((i) => s.uvs[i * 2 + 1]! * size - 0.5), p = c.map((i) => flat.places.get(weld[i]!)!);
      if (ring) { for (const k of [1, 2]) { const o = Math.round((p[k]![0] - p[0]![0]) / ring.whole); if (o) p[k] = [p[k]![0] - o * ring.whole, p[k]![1]]; } const back = Math.round((p[0]![0] + p[1]![0] + p[2]![0]) / 3 / m.size) * m.size; for (const k of [0, 1, 2]) p[k] = [p[k]![0] - back, p[k]![1]]; }
      // Where it has come round from both sides the two don't meet: nothing is laid there.
      else if ([[0, 1], [1, 2], [2, 0]].some(([a, b]) => { const P = s.positions, i = c[a!]! * 3, j = c[b!]! * 3; return Math.hypot(p[a!]![0] - p[b!]![0], p[a!]![1] - p[b!]![1]) > 1.7 * Math.hypot(P[i]! - P[j]!, P[i + 1]! - P[j + 1]!, P[i + 2]! - P[j + 2]!) + 0.0005; })) continue;
      const bx = u[1]! - u[0]!, by = v[1]! - v[0]!, cx = u[2]! - u[0]!, cy = v[2]! - v[0]!, det = bx * cy - cx * by; if (Math.abs(det) < 1e-9) continue;
      if (p.every((q) => q[0] * d.fine < -half) || p.every((q) => q[0] * d.fine > half) || p.every((q) => q[1] * d.fine < -half) || p.every((q) => q[1] * d.fine > half)) continue;
      // A step of one dot to the right and one down, in metres on the skin.
      const ux = ((p[1]![0] - p[0]![0]) * cy - (p[2]![0] - p[0]![0]) * by) / det, uy = ((p[1]![1] - p[0]![1]) * cy - (p[2]![1] - p[0]![1]) * by) / det, vx = ((p[2]![0] - p[0]![0]) * bx - (p[1]![0] - p[0]![0]) * cx) / det, vy = ((p[2]![1] - p[0]![1]) * bx - (p[1]![1] - p[0]![1]) * cx) / det;
      // A little past its edges, so that no line is left between two, nor at the edge of the picture.
      const long = Math.max(Math.hypot(bx, by), Math.hypot(cx, cy), Math.hypot(cx - bx, cy - by)), edge = (1.1 * long) / Math.abs(det);
      const x0 = Math.max(0, Math.floor(Math.min(...u)) - 1), x1 = Math.min(size - 1, Math.ceil(Math.max(...u)) + 1), y0 = Math.max(0, Math.floor(Math.min(...v)) - 1), y1 = Math.min(size - 1, Math.ceil(Math.max(...v)) + 1);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dx = x - u[0]!, dy = y - v[0]!, k1 = (dx * cy - cx * dy) / det, k2 = (bx * dy - dx * by) / det, low = Math.min(k1, k2, 1 - k1 - k2), dot_ = y * size + x;
        if (low < -edge || done.has(dot_)) continue;
        const px = (p[0]![0] + dx * ux + dy * vx) * d.fine + half - 0.5, py = (p[0]![1] + dx * uy + dy * vy) * d.fine + half - 0.5, i = Math.floor(px), j = Math.floor(py);
        if (i < 1 || j < 1 || i >= d.across - 2 || j >= d.across - 2) continue;
        if (low >= 0) done.add(dot_);
        const fx = px - i, fy = py - j, w = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy], q = [j * d.across + i, j * d.across + i + 1, (j + 1) * d.across + i, (j + 1) * d.across + i + 1], o = dot_ * 4;
        if (what === 'colour') {
          let a = 0, r = 0, g = 0, b = 0; for (let k = 0; k < 4; k++) { const e = q[k]! * 4, al = (d.ink[e + 3]! / 255) * w[k]!; a += al; r += d.ink[e]! * al; g += d.ink[e + 1]! * al; b += d.ink[e + 2]! * al; }
          if (a < 0.004) continue; if (low < 0) done.add(dot_);
          // It lies in the skin, not on it: what the skin has shows through a little.
          const thin = a * 0.94; to[o] = to[o]! * (1 - thin) + (r / a) * thin; to[o + 1] = to[o + 1]! * (1 - thin) + (g / a) * thin; to[o + 2] = to[o + 2]! * (1 - thin) + (b / a) * thin;
        } else {
          const h = d.high!, hx = ((h[q[1]!]! - h[q[0]!]!) * (1 - fy) + (h[q[3]!]! - h[q[2]!]!) * fy) * d.fine * 0.001, hy = ((h[q[2]!]! - h[q[0]!]!) * (1 - fx) + (h[q[3]!]! - h[q[1]!]!) * fx) * d.fine * 0.001; if (!hx && !hy) continue; if (low < 0) done.add(dot_);
          const su = (hx * ux + hy * uy) / Math.hypot(ux, uy), sv = (hx * vx + hy * vy) / Math.hypot(vx, vy), nz = Math.max(0.1, to[o + 2]! / 127.5 - 1), nx = (to[o]! / 127.5 - 1) / nz - su, ny = (to[o + 1]! / 127.5 - 1) / nz + sv, l = Math.hypot(nx, ny, 1);
          to[o] = (nx / l) * 127.5 + 127.5; to[o + 1] = (ny / l) * 127.5 + 127.5; to[o + 2] = (1 / l) * 127.5 + 127.5;
        }
      }
    }
  }
}
export const raises = (m: Mark): boolean => m.kind === 'mole' || m.kind === 'scar';

/** The nails, as they grow or with polish on them. */
export function layNails(to: Uint8ClampedArray, size: number, skin: Vec3, polish: Made | undefined): void {
  const c = polish ? ([1, 3, 5].map((i) => parseInt(polish.colour.slice(i, i + 2), 16)) as Vec3) : null, pink = [Math.min(255, skin[0] * 1.06 + 12), skin[1] * 1 + 10, skin[2] * 1 + 14];
  for (const [u, v, ax, ay, bx, by] of NAILS as readonly (readonly number[])[]) {
    const k = size / 1e5, det = (ax! * by! - bx! * ay!) * k * k, w = (Math.abs(ax!) + Math.abs(bx!)) * k * 1.3, h = (Math.abs(ay!) + Math.abs(by!)) * k * 1.3, soft = 1 / Math.sqrt(Math.abs(det));
    for (let y = Math.floor(v! * k - h); y <= v! * k + h; y++) for (let x = Math.floor(u! * k - w); x <= u! * k + w; x++) {
      const dx = x + 0.5 - u! * k, dy = y + 0.5 - v! * k, t = (dx * by! - bx! * dy) * k / det, s = (ax! * dy - dx * ay!) * k / det, far = (Math.abs(t) ** 2.6 + Math.abs(s) ** 2.6) ** (1 / 2.6), on = Math.min(1, Math.max(0, (1 - far) / soft + 0.5)), o = (y * size + x) * 4; if (on <= 0 || x < 0 || y < 0 || x >= size || y >= size) continue;
      const moon = Math.min(1, Math.max(0, (-0.52 - t - s * s * 0.5) / 0.12)), tip = Math.min(1, Math.max(0, (t - 0.74 + s * s * 0.25) / 0.06)), much = polish?.much ?? 0;
      for (let d = 0; d < 3; d++) { let to_ = pink[d]!; to_ += ([250, 240, 228][d]! - to_) * (moon * 0.3 + tip * 0.6); if (c) to_ += (c[d]! - to_) * (much ? 0.35 + 0.63 * much : 0); to[o + d] = to[o + d]! * (1 - on * 0.9) + to_ * on * 0.9; }
    }
  }
}
