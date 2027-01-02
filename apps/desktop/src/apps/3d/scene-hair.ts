/**
 * Hair and fur in 3D: strands that grow out of any shape. The file has a few numbers (`hair` on the object); the strands
 * are worked out when the scene is drawn, the same ones every time, and drawn as thin ribbons beside the shape they grow
 * on. They go along when it moves and bends, and lag behind and swing as it does: a few guide strands are worked out
 * step by step from the scene's first frame, and the others follow the ones next to them.
 */
import type { SceneDoc, SceneObject, Vec3 } from './scene-format';
import { modifiedMesh } from './scene-modifiers';
import { bodyFor, coatsOf } from './scene-people';
import { chance } from './scene-places';
import { turnMatrix } from './scene-turn';

export interface Hair {
  /** How many strands there are. */
  many: number;
  /** How long and how thick they are, in metres. */
  long: number;
  thick: number;
  /** From 0 to 1: how much they curl, hold together in tufts, hang down, and differ from each other. */
  curl: number;
  tuft: number;
  hang: number;
  vary: number;
  /** From 0 to 1: how flat it lies from its roots on, and the way it is combed, seen from the object itself (the way it hangs, when missing). */
  flat: number;
  comb?: Vec3;
  colour: string;
  /** Only where the shape faces up, as grass on a hill or hair on a head. */
  top?: true;
  /** On a head: which way it is worn (`WAYS`), how long it is at the sides and the back next to the top (1 as long, 0 shaved), and where its parting is, from -1 at the right to 1 at the left. */
  way?: HairWay; sides?: number; part?: number;
}
/** The ways hair is worn on a head. Short hair with none of them grows away from its whorl. */
export const WAYS = { side: 'To a side', back: 'Back', up: 'Up', forward: 'Forward' } as const;
export type HairWay = keyof typeof WAYS;
export type HairKind = 'fur' | 'long' | 'curls' | 'bristles';
/** Hair to begin with; `long` is a share of the shape's size. */
export const HAIRS: Record<HairKind, { label: string; hair: Omit<Hair, 'colour'> }> = {
  fur: { label: 'Fur', hair: { many: 12_000, long: 0.09, thick: 0.004, curl: 0.12, tuft: 0.35, hang: 0.45, vary: 0.4, flat: 0.35 } },
  long: { label: 'Long hair', hair: { many: 9000, long: 0.45, thick: 0.004, curl: 0.12, tuft: 0.5, hang: 0.9, vary: 0.25, flat: 0.6, top: true } },
  curls: { label: 'Curls', hair: { many: 8000, long: 0.22, thick: 0.004, curl: 0.8, tuft: 0.7, hang: 0.4, vary: 0.35, flat: 0 } },
  bristles: { label: 'Bristles', hair: { many: 5000, long: 0.06, thick: 0.004, curl: 0, tuft: 0, hang: 0, vary: 0.1, flat: 0 } },
};
export const HAIR_KINDS = Object.keys(HAIRS) as HairKind[];
export const MOST_HAIR = 40_000;
/** The least and most each number can be. */
export const HAIR_LIMITS = { many: [100, MOST_HAIR], long: [0.001, 10], thick: [0.0001, 0.1], curl: [0, 1], tuft: [0, 1], hang: [0, 1], vary: [0, 1], flat: [0, 1] } as const;

/** Hair for a shape this large (metres, at its widest). */
export function newHair(kind: HairKind, size: number, colour = '#8a5a34'): Hair {
  const h = HAIRS[kind].hair, three = (v: number) => Number(v.toPrecision(2));
  return { ...h, long: three(Math.max(0.002, h.long * size)), thick: three(Math.max(0.0002, h.thick * size)), colour };
}
/** Hair as the file has it; nothing when it is not said. */
export function readHair(v: unknown): Hair | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const r = v as Record<string, unknown>, usual: Hair = { ...HAIRS.fur.hair, long: 0.05, thick: 0.002, colour: '#8a5a34' };
  const out = { ...usual, colour: typeof r.colour === 'string' && /^#[0-9a-f]{6}$/i.test(r.colour) ? r.colour.toLowerCase() : usual.colour };
  for (const k of Object.keys(HAIR_LIMITS) as (keyof typeof HAIR_LIMITS)[]) if (typeof r[k] === 'number' && Number.isFinite(r[k])) out[k] = Math.min(HAIR_LIMITS[k][1], Math.max(HAIR_LIMITS[k][0], r[k]));
  out.many = Math.round(out.many);
  if (Array.isArray(r.comb) && r.comb.length === 3 && r.comb.every((v) => typeof v === 'number' && Number.isFinite(v)) && r.comb.some((v) => v)) out.comb = r.comb.map((v: number) => Math.max(-1, Math.min(1, v))) as Vec3;
  if (r.top === true) out.top = true;
  if (typeof r.way === 'string' && Object.hasOwn(WAYS, r.way)) out.way = r.way as HairWay;
  if (typeof r.sides === 'number' && r.sides >= 0 && r.sides < 1) out.sides = r.sides;
  if (typeof r.part === 'number' && Number.isFinite(r.part)) out.part = Math.min(1, Math.max(-1, r.part));
  return out;
}

// ---- The strands, once for a shape. ----
/** Places along a strand after its root, and rows of corners. */
const STEPS = 8;
/** How often a curly strand goes round. It has more pieces for it, and there are fewer of them. */
const turnsOf = (h: Hair): number => Math.min(4, h.curl * (2 + h.long * 12));
const ROWS = STEPS + 1;
/** How many places a strand of this has, its root with them. */
export const rowsOf = (m: { positions: ArrayLike<number>; roots?: ArrayLike<number> }): number => (m.roots?.length ? Math.round(m.positions.length / 6 / m.roots.length) : ROWS);
/** How many strands are worked out as they swing. */
const GUIDES = 240;
/** Each strand goes with this many guides, the nearer the more. */
const BESIDE = 3;
/** Spots over the shape that hair is kept outside of. */
const SPOTS = 2500;
/** Shades of the color, so that it does not look like one lump. */
const SHADES = [0.78, 1, 1.18];
/** The picture of a lock of hair (scripts/people/hair.py): eight across, 0 to 4 full, 5 thin, 6 one fine hair, 7 a lash. */
export const LOCKS = 'people:hair-lock';
/** How much wider than one strand a lock is. */
const LOCK_WIDE = 2.5;
/** How long a long strand's first pieces are at most, in metres: short where it turns, or they cut through the head. */
const BENDS = [0.014, 0.03, 0.045, 0.055];
/** About how round a head is: a straight piece as long as that dips under it by so much. */
const HEAD = 0.09;
interface Skin { positions: ArrayLike<number>; indices: ArrayLike<number> }
interface Coat {
  /** Pieces along each strand, and how much wider each is where they are fewer. */
  steps: number; wide: number;
  /** Which way was down for each guide, seen from its own triangle. */
  falls: Float32Array;
  count: number;
  /** How many corners' numbers its shape's triangles have: another shape has another coat. */
  of: number;
  /** The triangle each root is on, and where in it. */
  on: Uint32Array; u: Float32Array; v: Float32Array;
  /** Where each strand's places are from its root, in its triangle's own frame (along its first edge, across it, out of it). */
  shape: Float32Array;
  /** Which way the ribbon lies across, an angle in that frame. */
  turn: Float32Array;
  /** On a person each ribbon shows a lock of fine hairs: which of the eight in the picture (`LOCKS`). */
  lock: Uint8Array | null;
  /** How much light reaches each strand: those that lie under others get less. */
  lit: Float32Array;
  /** The guides each strand follows, how much each, and the strands that are guides. */
  near: Uint16Array; share: Float32Array; guides: Uint32Array;
  /** For each guide's places the triangle that is under it as it stands: it is kept outside of that. */
  under: Uint32Array;
}
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec3): Vec3 => { const l = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const corner = (p: ArrayLike<number>, i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
/** A triangle's own three ways, and twice its size. */
function frame(m: Skin, t: number): { a: Vec3; e1: Vec3; e2: Vec3; x: Vec3; y: Vec3; z: Vec3; twice: number } {
  const a = corner(m.positions, m.indices[t * 3]!), b = corner(m.positions, m.indices[t * 3 + 1]!), c = corner(m.positions, m.indices[t * 3 + 2]!);
  const e1: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = cross(e1, e2), twice = Math.sqrt(dot(n, n)), x = unit(e1), z = unit(n);
  return { a, e1, e2, x, y: cross(z, x), z, twice };
}

/** The strands of a shape standing as it does at the start, `down` being the way things fall. `masked` keeps them off, corner by corner. */
export function coatOf(m: Skin, h: Hair, down: Vec3, masked?: ArrayLike<number>, combed?: (root: Vec3, n: Vec3) => Vec3, locks = false, worn?: (root: Vec3, n: Vec3) => Worn): Coat {
  const T = Math.floor(m.indices.length / 3), sum = new Float64Array(T + 1), rnd = chance(7919 + T), head = locks && h.thick >= 0.0006, turns = locks && h.curl >= 0.3 ? turnsOf(h) : 0, steps = turns ? Math.min(24, Math.max(STEPS, Math.ceil((turns * 6.5) / 8) * 8)) : STEPS;
  for (let t = 0; t < T; t++) {
    const f = frame(m, t), kept = masked ? 1 - (masked[m.indices[t * 3]!]! + masked[m.indices[t * 3 + 1]!]! + masked[m.indices[t * 3 + 2]!]!) / 3 : 1;
    const up = h.top ? Math.min(1, Math.max(0, (-dot(f.z, down) - 0.05) / 0.35)) : 1;
    // Where a head's hair begins it is not fewer hairs but finer ones, and single: so more of them.
    sum[t + 1] = sum[t]! + f.twice * kept * up * (head ? 1 + 6 * (1 - kept) : 1);
  }
  const all = sum[T]!, many = Math.round(h.many * Math.min(1, (STEPS / steps) * 1.3)), count = all > 0 ? many : 0, on = new Uint32Array(count), u = new Float32Array(count), v = new Float32Array(count), roots = new Float32Array(count * 3), ways = new Float32Array(count * 3);
  // Evenly over the shape: one in each equal share of it.
  for (let i = 0, t = 0; i < count; i++) {
    const at = ((i + rnd()) / count) * all;
    while (t < T - 1 && sum[t + 1]! <= at) t++;
    let a = rnd(), b = rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
    on[i] = t; u[i] = a; v[i] = b;
    const f = frame(m, t);
    for (let k = 0; k < 3; k++) { roots[i * 3 + k] = f.a[k]! + f.e1[k]! * a + f.e2[k]! * b; ways[i * 3 + k] = f.z[k]!; }
  }
  // Tufts: every so many strands one that those next to it lean towards. Guides: as few as the swing needs.
  const some = (n: number) => Uint32Array.from({ length: Math.min(count, n) }, (_, i) => Math.floor(((i + 0.5) * count) / Math.min(count, n)));
  const tufts = some(Math.max(1, Math.round(count / 28))), guides = some(GUIDES), tuftOf = nearest(roots, count, tufts, 1).ones, beside = nearest(roots, count, guides, BESIDE), near = Uint16Array.from(beside.ones), skin = spotsOn(m, rnd), share = new Float32Array(count * BESIDE);
  for (let i = 0; i < count; i++) { let all_ = 0; for (let b = 0; b < BESIDE; b++) all_ += share[i * BESIDE + b] = 1 / (beside.far[i * BESIDE + b]! + 1e-7); for (let b = 0; b < BESIDE; b++) share[i * BESIDE + b]! /= all_; }
  const places = new Float32Array(count * steps * 3), turn = new Float32Array(count), lock = locks ? new Uint8Array(count) : null, lit = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // Where hair begins to grow it is thin and short; here and there one stands off the others.
    const T_ = on[i]! * 3, thin = lock && masked ? masked[m.indices[T_]!]! * (1 - u[i]! - v[i]!) + masked[m.indices[T_ + 1]!]! * u[i]! + masked[m.indices[T_ + 2]!]! * v[i]! : 0, stray = !!lock && h.long > 0.02 && rnd() < 0.05 * (1 - thin) ** 2, kind = rnd();
    if (lock) lock[i] = stray ? 6 : !head ? 5 : thin < 0.1 + 0.15 * kind ? Math.floor(rnd() * 5) : thin < 0.25 + 0.3 * kind ? 5 : 6;
    const high_ = rnd(); lit[i] = lock ? (stray ? 1 : 0.5 + 0.5 * high_) : 1;
    const n = corner(ways, i), root = corner(roots, i), less = rnd(), w_ = worn?.(root, n), flat = w_?.flat ?? h.flat, grown_ = h.long * (w_?.long ?? 1) * (1 - h.vary * 0.7 * (lock ? less * less : less)) * (1 - 0.55 * thin), long = head && lock![i]! > 4 && !stray ? Math.min(grown_, mix(0.035, 0.008, thin) * (0.6 + 0.8 * less)) : grown_, lean = (h.vary * 0.55 + 0.04) * (stray ? (h.long > 0.07 ? 1.4 : 2.2) : 1), to = w_?.to ?? combed?.(root, n) ?? h.comb ?? down, over_ = dot(to, n), lies = unit([to[0] - n[0] * over_, to[1] - n[1] * over_, to[2] - n[2] * over_]), stand = 1 - flat * 0.9, lift = lock ? Math.min(long * 0.22, 0.013) * (0.4 + high_) * (stray && h.long <= 0.07 ? 1.8 : 1) : long * (0.02 + 0.05 * rnd());
    // Where short hair ends, hairs stand by themselves or a few together.
    if (lock && long < 0.035 && thin > 0.15) lock[i] = lit[i]! % 0.01 < (thin - 0.15) * 0.016 ? 6 : 5;
    const wild = unit([0, 1, 2].map((k) => n[k]! * stand + lies[k]! * flat * 1.2 + (rnd() * 2 - 1) * lean) as Vec3);
    turn[i] = lock ? (rnd() - 0.5) * 1.7 : rnd() * Math.PI * 2;
    const side = unit(cross(wild, Math.abs(wild[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), over = cross(wild, side), mine = tuftOf[i]!, apart = soft(h.curl, 0.4, 0.9), phase = turns ? root[0] * 30 + root[1] * 18 + mine * 2.4 * apart + (rnd() - 0.5) * 0.9 : rnd() * 6.283, round = turns ? turns * (1 + 0.3 * apart * (((mine * 0.618) % 1) - 0.5)) * Math.min(1, long / h.long) : 1.5 + h.curl * 2.5 + rnd(), wide = turns ? (Math.min(0.22, 0.28 * h.curl ** 2) * long) / Math.max(0.5, round) : h.curl * 0.16 * long;
    // Long hair bends most near its roots, over what it grows on.
    const firsts = BENDS.map((b) => Math.min(long / steps, b)), rest = (long - firsts.reduce((a, b) => a + b, 0)) / (steps - BENDS.length), piece = (s: number) => firsts[s - 1] ?? rest;
    const path: Vec3[] = [root]; let p = root, gone = 0, went = wild;
    for (let s = 1; s <= steps; s++) {
      const far = piece(s); gone += far;
      const t = gone / long, pull = ((h.hang * 0.4 + h.hang ** 2 * 7 * Math.max(t, gone / 0.25) ** 2) * STEPS) / steps;
      // On a head a lock goes on the way it went, round the head and then down, and not back to the way its root points.
      const by_ = lock && h.long > 0.07 ? (s > 1 ? h.hang * 1.6 * (far / Math.min(0.05, long / 6)) * Math.min(1, gone / 0.06) : 0) : pull;
      let d = unit([went[0] + down[0] * by_, went[1] + down[1] * by_, went[2] + down[2] * by_]);
      // Hair that is brushed up bends over to where it goes.
      if (w_?.then) { const a = t * t * (3 - 2 * t); d = unit([0, 1, 2].map((k) => d[k]! * (1 - a) + w_.then![k]! * a) as Vec3); }
      // Along the shape, not into it.
      const into = dot(d, n), up = 0.12 * (1 - t) * stand; if (s === 1 && into < up) { const by = up - into; d = unit([d[0] + n[0] * by, d[1] + n[1] * by, d[2] + n[2] * by]); }
      const from = p; p = [0, 1, 2].map((k) => p[k]! + d[k]! * far) as Vec3;
      // Laid over the shape where it would go into it, as far on as it is long.
      const spot = skin.near(p); if (spot >= 0) { const high = skin.high(spot, p), least = lift * (0.4 + t) + (turns ? wide * 0.8 * Math.min(1, t * 3) : 0) + (lock && s > 1 ? (far * far) / (8 * HEAD) : 0); if (high < least) { const z = skin.way(spot); p = [0, 1, 2].map((k) => p[k]! + z[k]! * (least - high)) as Vec3; const e = unit([0, 1, 2].map((k) => p[k]! - from[k]!) as Vec3); p = [0, 1, 2].map((k) => from[k]! + e[k]! * far) as Vec3; } }
      if (lock && h.long > 0.07) went = unit([0, 1, 2].map((k) => p[k]! - from[k]!) as Vec3);
      if (turns) { path.push(p); continue; }
      const c = Math.cos(phase + t * round * 6.283) * wide * Math.min(1, t * 2), w = Math.sin(phase + t * round * 6.283) * wide * Math.min(1, t * 2);
      for (let k = 0; k < 3; k++) places[(i * steps + s - 1) * 3 + k] = p[k]! + side[k]! * c + over[k]! * w;
    }
    // A curl goes round the way its lock goes at each place, and that way is made smooth first.
    if (turns) {
      for (let pass = 0; pass < 6; pass++) for (let s = 1, was = path[0]!; s < steps; s++) { const now = path[s]!, on_ = path[s + 1]!; path[s] = [0, 1, 2].map((k) => (was[k]! + 2 * now[k]! + on_[k]!) / 4) as Vec3; was = now; }
      let across = side;
      for (let s = 1; s <= steps; s++) {
        const on_ = unit([0, 1, 2].map((k) => path[Math.min(steps, s + 1)]![k]! - path[s - 1]![k]!) as Vec3), al = dot(across, on_), t = s / steps, r_ = wide * Math.min(1, t * 2), at = phase + t * round * 6.283;
        across = unit([across[0] - on_[0] * al, across[1] - on_[1] * al, across[2] - on_[2] * al]); const up = cross(on_, across);
        for (let k = 0; k < 3; k++) places[(i * steps + s - 1) * 3 + k] = path[s]![k]! + (across[k]! * Math.cos(at) + up[k]! * Math.sin(at)) * r_;
      }
    }
  }
  // A lock has no corners in it.
  if (lock && !turns) for (let i = 0; i < count; i++) for (let pass = 0; pass < 2; pass++) { let a0 = roots[i * 3]!, a1 = roots[i * 3 + 1]!, a2 = roots[i * 3 + 2]!; for (let s = 0; s < steps - 1; s++) { const q = (i * steps + s) * 3, b0 = places[q]!, b1 = places[q + 1]!, b2 = places[q + 2]!; places[q] = (a0 + 2 * b0 + places[q + 3]!) / 4; places[q + 1] = (a1 + 2 * b1 + places[q + 4]!) / 4; places[q + 2] = (a2 + 2 * b2 + places[q + 5]!) / 4; a0 = b0; a1 = b1; a2 = b2; } }
  if (h.tuft > 0) {
    const was = places.slice();
    for (let i = 0; i < count; i++) { const c = tufts[tuftOf[i]!]!; if (c !== i) for (let s = 0; s < steps; s++) { const t = h.tuft * 0.85 * ((s + 1) / steps) ** 1.3; for (let k = 0; k < 3; k++) { const q = (i * steps + s) * 3 + k; places[q] = mix(was[q]!, was[(c * steps + s) * 3 + k]!, t); } } }
  }
  // Kept by each root's own triangle, so that they go along however the shape bends.
  for (let i = 0; i < count; i++) {
    const f = frame(m, on[i]!), root = corner(roots, i);
    for (let s = 0; s < steps; s++) { const q = (i * steps + s) * 3, d: Vec3 = [places[q]! - root[0], places[q + 1]! - root[1], places[q + 2]! - root[2]]; places[q] = dot(d, f.x); places[q + 1] = dot(d, f.y); places[q + 2] = dot(d, f.z); }
  }
  const under = new Uint32Array(guides.length * steps), spot: Vec3 = [0, 0, 0], tip = new Float32Array((steps + 1) * 3), c: Coat = { steps, wide: count ? (h.many / count) ** 0.6 : 1, count, of: m.indices.length, on, u, v, shape: places, turn, lock, lit, near, share, guides, under, falls: new Float32Array(guides.length * 3) };
  guides.forEach((i, g) => { const f = frame(m, on[i]!); c.falls.set([dot(down, f.x), dot(down, f.y), dot(down, f.z)], g * 3); strandOn(m, c, i, tip); for (let s = 0; s < steps; s++) { for (let k = 0; k < 3; k++) spot[k] = tip[s * 3 + 3 + k]!; const at = skin.near(spot); under[g * steps + s] = at < 0 ? NONE : skin.on[at]!; } });
  return c;
}
const NONE = 0xffffffff;
/** Spots evenly over the whole shape, and which of them is nearest to a place, as far as one is near at all. */
function spotsOn(m: Skin, rnd: () => number) {
  const T = Math.floor(m.indices.length / 3), sum = new Float64Array(T + 1);
  for (let t = 0; t < T; t++) sum[t + 1] = sum[t]! + frame(m, t).twice;
  const n = sum[T]! > 0 ? SPOTS : 0, on = new Uint32Array(n), at = new Float32Array(n * 3), ways = new Float32Array(n * 3), cell = Math.sqrt(sum[T]! / 2 / Math.max(1, n)) * 2.2, cells = new Map<string, number[]>();
  for (let i = 0, t = 0; i < n; i++) {
    const want = ((i + 0.5) / n) * sum[T]!;
    while (t < T - 1 && sum[t + 1]! <= want) t++;
    let a = rnd(), b = rnd(); if (a + b > 1) { a = 1 - a; b = 1 - b; }
    const f = frame(m, t); on[i] = t;
    for (let k = 0; k < 3; k++) { at[i * 3 + k] = f.a[k]! + f.e1[k]! * a + f.e2[k]! * b; ways[i * 3 + k] = f.z[k]!; }
    const key = [0, 1, 2].map((k) => Math.floor(at[i * 3 + k]! / cell)).join(), l = cells.get(key); if (l) l.push(i); else cells.set(key, [i]);
  }
  return {
    on, way: (i: number) => corner(ways, i),
    high: (i: number, p: Vec3) => (p[0] - at[i * 3]!) * ways[i * 3]! + (p[1] - at[i * 3 + 1]!) * ways[i * 3 + 1]! + (p[2] - at[i * 3 + 2]!) * ways[i * 3 + 2]!,
    near: (p: Vec3): number => {
      const [x, y, z] = p.map((v) => Math.floor(v / cell)) as Vec3; let best = Infinity, out = -1;
      for (let a = x - 1; a <= x + 1; a++) for (let b = y - 1; b <= y + 1; b++) for (let c = z - 1; c <= z + 1; c++) for (const i of cells.get(`${a},${b},${c}`) ?? []) { const d = (at[i * 3]! - p[0]) ** 2 + (at[i * 3 + 1]! - p[1]) ** 2 + (at[i * 3 + 2]! - p[2]) ** 2; if (d < best) { best = d; out = i; } }
      return out;
    },
  };
}
/** For each point, which `want` of `ones` are nearest to it (their places in that list), and how far off, squared. */
function nearest(p: Float32Array, count: number, ones: Uint32Array, want: number): { ones: Uint32Array; far: Float32Array } {
  const out = new Uint32Array(count * want), far = new Float32Array(count * want).fill(1e12);
  if (!ones.length) return { ones: out, far };
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < count * 3; i++) { min[i % 3] = Math.min(min[i % 3]!, p[i]!); max[i % 3] = Math.max(max[i % 3]!, p[i]!); }
  const size = Math.max(...max.map((v, k) => v - min[k]!), 1e-6), cell = size / Math.max(1, Math.round(Math.sqrt(ones.length / 3))), N = Math.ceil(size / cell) + 1, cells = new Map<number, number[]>();
  const at = (i: number) => [0, 1, 2].map((k) => Math.floor((p[i * 3 + k]! - min[k]!) / cell)) as Vec3, key = (x: number, y: number, z: number) => (x * N + y) * N + z;
  ones.forEach((i, n) => { const k = key(...at(i)), l = cells.get(k); if (l) l.push(n); else cells.set(k, [n]); });
  for (let i = 0; i < count; i++) {
    const [x, y, z] = at(i), mine = i * want;
    for (let r = 1, more = true; more && r <= N; r *= 2) { more = false; far.fill(1e12, mine, mine + want); for (let a = x - r; a <= x + r; a++) for (let b = y - r; b <= y + r; b++) for (let c = z - r; c <= z + r; c++) {
      if (a < 0 || b < 0 || c < 0 || a >= N || b >= N || c >= N) continue;
      for (const n of cells.get(key(a, b, c)) ?? []) { const o = ones[n]!, d = (p[o * 3]! - p[i * 3]!) ** 2 + (p[o * 3 + 1]! - p[i * 3 + 1]!) ** 2 + (p[o * 3 + 2]! - p[i * 3 + 2]!) ** 2; for (let w = 0; w < want; w++) if (d < far[mine + w]!) { for (let q = want - 1; q > w; q--) { far[mine + q] = far[mine + q - 1]!; out[mine + q] = out[mine + q - 1]!; } far[mine + w] = d; out[mine + w] = n; break; } }
    }
    more = far[mine + Math.min(want, ones.length) - 1]! >= 1e12; }
  }
  return { ones: out, far };
}

/** Where a strand's root and places are on the shape as it is now. */
function strandOn(m: Skin, c: Coat, i: number, out: Float32Array, at = 0): Vec3 {
  const f = frame(m, c.on[i]!), u = c.u[i]!, v = c.v[i]!;
  for (let k = 0; k < 3; k++) out[at + k] = f.a[k]! + f.e1[k]! * u + f.e2[k]! * v;
  for (let s = 0; s < c.steps; s++) { const q = (i * c.steps + s) * 3, a = c.shape[q]!, b = c.shape[q + 1]!, d = c.shape[q + 2]!; for (let k = 0; k < 3; k++) out[at + (s + 1) * 3 + k] = out[at + k]! + f.x[k]! * a + f.y[k]! * b + f.z[k]! * d; }
  return f.z;
}

/** How thick a strand is at each of its places, next to its root. */
const taper = (t: number): number => 1 - 0.85 * t ** 1.5;
/** How much light there is at each place of a lock: its roots are under the others. A normal's length says it, as the view reads it. */
const rootLight = (t: number): number => 0.5 + 0.5 * Math.min(1, t * 1.8);
export interface Strands { positions: Float32Array; normals: Float32Array; indices: Uint32Array; /** Across a strand, and down it from its root. */ uvs: Float32Array; /** The triangle each strand grows from. */ roots: Uint32Array; /** Which way a strand runs at each corner, for its shine. */ ways: Float32Array }
/** Ribbons for every `SHADES.length`th strand from `first`, moved by how far the guides are from where they would stand (`swing`: a place for each of a guide's). */
export function ribbons(m: Skin, c: Coat, h: Hair, first: number, swing: Float32Array | null): Strands {
  const steps = c.steps, rows = steps + 1, by = SHADES.length, n = Math.max(0, Math.ceil((c.count - first) / by)), positions = new Float32Array(n * rows * 6), normals = new Float32Array(n * rows * 6), uvs = new Float32Array(n * rows * 4), indices = new Uint32Array(n * (steps * 2 - 1) * 3), ways = new Float32Array(n * rows * 6), p = new Float32Array(rows * 3);
  let q = 0, x = 0, uv = 0; const wide = (h.thick / 2) * (c.lock ? LOCK_WIDE * (h.long < 0.05 ? 1.35 : 1) * c.wide : 1);
  for (let i = first; i < c.count; i += by) {
    const z = strandOn(m, c, i, p);
    if (swing) {
      const g = [0, 1, 2].map((b) => c.near[i * BESIDE + b]! * steps * 3), sh = [0, 1, 2].map((b) => c.share[i * BESIDE + b]!), off = (k: number) => swing[g[0]! + k]! * sh[0]! + swing[g[1]! + k]! * sh[1]! + swing[g[2]! + k]! * sh[2]!; let bx = p[0]!, by_ = p[1]!, bz = p[2]!, wx = bx, wy = by_, wz = bz;
      // Moved as its guide is, each piece as long as it was.
      for (let s = 1; s < rows; s++) {
        const k = s * 3, l = Math.sqrt((p[k]! - bx) ** 2 + (p[k + 1]! - by_) ** 2 + (p[k + 2]! - bz) ** 2); bx = p[k]!; by_ = p[k + 1]!; bz = p[k + 2]!;
        const dx = bx + off(k - 3) - wx, dy = by_ + off(k - 2) - wy, dz = bz + off(k - 1) - wz, r = l / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1);
        wx += dx * r; wy += dy * r; wz += dz * r; p[k] = wx; p[k + 1] = wy; p[k + 2] = wz;
      }
    }
    // In plain numbers: a head has a hundred thousand of these places, and they are worked out again at every frame.
    const start = q / 3, a = c.turn[i]!, ca = Math.cos(a), sa = Math.sin(a), zx = z[0], zy = z[1], zz = z[2];
    let ox = p[3]! - p[0]!, oy = p[4]! - p[1]!, oz = p[5]! - p[2]!, l = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1; ox /= l; oy /= l; oz /= l;
    // A lock lies along what it grows on, tipped a little this way or that.
    let ax = c.lock ? oy * zz - oz * zy : Math.abs(oz) < 0.9 ? oy : 0, ay = c.lock ? oz * zx - ox * zz : Math.abs(oz) < 0.9 ? -ox : oz, az = c.lock ? ox * zy - oy * zx : Math.abs(oz) < 0.9 ? 0 : -oy; l = Math.sqrt(ax * ax + ay * ay + az * az) || 1; ax /= l; ay /= l; az /= l;
    let sx = ax * ca + (oy * az - oz * ay) * sa, sy = ay * ca + (oz * ax - ox * az) * sa, sz = az * ca + (ox * ay - oy * ax) * sa;
    const from = c.lock ? c.lock[i]! / 8 : 0, over = c.lock ? 1 / 8 : 1, lit = c.lit[i]!;
    const broad = c.lock?.[i] === 5 && Math.hypot(p[3 * steps]! - p[0]!, p[3 * steps + 1]! - p[1]!, p[3 * steps + 2]! - p[2]!) < 0.03 ? wide * (0.3 + (lit - 0.5) * 0.8) : wide;   // No two such few are as wide.
    for (let s = 0; s < rows; s++) {
      const k = s * 3;
      const bx = ox, by_ = oy, bz = oz;
      if (s < rows - 1) { ox = p[k + 3]! - p[k]!; oy = p[k + 4]! - p[k + 1]!; oz = p[k + 5]! - p[k + 2]!; l = Math.sqrt(ox * ox + oy * oy + oz * oz) || 1; ox /= l; oy /= l; oz /= l; }
      l = sx * ox + sy * oy + sz * oz; sx -= ox * l; sy -= oy * l; sz -= oz * l; l = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1; sx /= l; sy /= l; sz /= l;
      const fx = sy * oz - sz * oy, fy = sz * ox - sx * oz, fz = sx * oy - sy * ox, f = fx * zx + fy * zy + fz * zz < 0 ? -0.55 : 0.55;
      // Lit partly as what it grows on is: a coat has one light side and one in the shade.
      const nx = fx * f + zx, ny = fy * f + zy, nz = fz * f + zz, n_ = (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1) / (c.lock ? lit * rootLight(s / steps) : 1), w = c.lock ? (s ? broad : broad * (c.lock[i]! > 4 ? 0.3 : 0.55)) : wide * taper(s / steps);
      uvs[uv] = from; uvs[uv + 1] = s / steps; uvs[uv + 2] = from + over; uvs[uv + 3] = s / steps; uv += 4;
      ways[q] = ways[q + 3] = ox + bx; ways[q + 1] = ways[q + 4] = oy + by_; ways[q + 2] = ways[q + 5] = oz + bz;
      positions[q] = p[k]! - sx * w; positions[q + 1] = p[k + 1]! - sy * w; positions[q + 2] = p[k + 2]! - sz * w; positions[q + 3] = p[k]! + sx * w; positions[q + 4] = p[k + 1]! + sy * w; positions[q + 5] = p[k + 2]! + sz * w;
      normals[q] = normals[q + 3] = nx / n_; normals[q + 1] = normals[q + 4] = ny / n_; normals[q + 2] = normals[q + 5] = nz / n_; q += 6;
      if (s) { const b = start + (s - 1) * 2; indices[x++] = b; indices[x++] = b + 1; indices[x++] = b + 3; if (s < steps) { indices[x++] = b; indices[x++] = b + 3; indices[x++] = b + 2; } }
    }
  }
  return { positions, normals, indices, uvs, ways, roots: Uint32Array.from({ length: n }, (_, i) => c.on[first + i * by]!) };
}

/** How many places a brow's ribbon has along it. */
export const BROW_ROWS = 5;
/** The same ribbons with fewer corners along them, for a game: short hair hardly bends. `keeps` says which of the corners it had they are. */
export function lighterHair(g: { positions: ArrayLike<number> }, of = ROWS, keep?: readonly number[]): { keeps: Uint32Array; indices: Uint32Array } {
  const P = g.positions, strand = of * 6, all = Math.floor(P.length / strand), some = Math.min(40, all); let long = 0;
  for (let i = 0; i < some; i++) { const q = Math.floor((i * all) / some) * strand; for (let s = 1; s < of; s++) long += Math.hypot(P[q + s * 6]! - P[q + s * 6 - 6]!, P[q + s * 6 + 1]! - P[q + s * 6 - 5]!, P[q + s * 6 + 2]! - P[q + s * 6 - 4]!) / some; }
  const rows = keep ?? (of > ROWS ? Array.from({ length: of }, (_, s) => s) : long < 0.07 ? [0, 2, 5, STEPS] : [0, 1, 2, 3, 4, 6, STEPS]), each = rows.length * 2, n = all, keeps = new Uint32Array(n * each), indices = new Uint32Array(n * (each - 2) * 3);
  let x = 0;
  for (let i = 0; i < n; i++) rows.forEach((row, r) => {
    const b = i * each + r * 2; keeps[b] = (i * of + row) * 2; keeps[b + 1] = keeps[b]! + 1;
    if (r) { indices.set([b - 2, b - 1, b + 1, b - 2, b + 1, b], x); x += 6; }
  });
  return { keeps, indices };
}

// ---- In a scene ----
const numbers = new WeakMap<object, number>();
let next = 1;
/** A number for a list that stays its own while it is the same list. */
const listed = (o: object | undefined): number => { if (!o) return 0; let n = numbers.get(o); if (!n) numbers.set(o, (n = next++)); return n; };
const kept = <T>(map: Map<string, T>, key: string, make: () => T, most = 12): T => { let v = map.get(key); if (v !== undefined) { map.delete(key); map.set(key, v); return v; } v = make(); while (map.size >= most) map.delete(map.keys().next().value!); map.set(key, v); return v; };
const skins = new Map<string, Skin | null>(), coats = new Map<string, Coat | null>(), drawn = new Map<string, Strands>();
const same = (o: SceneObject) => JSON.stringify([o.kind, listed(o.mesh?.positions), listed(o.mesh?.indices), o.scale, o.modifiers, o.line, o.letters, o.person && [o.person.part, o.person.who]]);
/** An object's shape in metres round its own middle, its corners welded. */
const skinOf = (o: SceneObject): Skin | null => kept(skins, same(o), () => { const m = o.kind === 'mesh' && !o.modifiers?.length && o.mesh ? o.mesh : modifiedMesh(o); return m?.indices.length ? { positions: Float32Array.from(m.positions as ArrayLike<number>, (v, i) => v * o.scale[i % 3]!), indices: m.indices } : null; }, 6);
const downFor = (o: SceneObject): Vec3 => { const m = turnMatrix(o.turn); return [-m[6], -m[7], -m[8]]; };
/** The shape in the scene. */
function standing(o: SceneObject, s: Skin): Skin {
  const m = turnMatrix(o.turn), P = s.positions, positions = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) positions[i + k] = o.at[k]! + m[k * 3]! * P[i]! + m[k * 3 + 1]! * P[i + 1]! + m[k * 3 + 2]! * P[i + 2]!;
  return { positions, indices: s.indices };
}

/** A person's hair as built, facing down y: from a parting a little to one side, to the sides and back over the ears. */
const combedHead = (p: Vec3, n: Vec3, part = 0.018): Vec3 => { const back = Math.max(0, Math.min(1, n[1] * 1.6 - 0.2)); const side = Math.max(-1, Math.min(1, (p[0] - part + Math.sin(p[1] * 310) * 0.0025 + Math.sin(p[1] * 97 + p[2] * 530) * 0.002) / 0.006)); const front = Math.max(0, -n[1] - 0.15); return [side * 1.1 * (1 - back) * (1 - front * 0.5), 0.8 * (1 - back) + front * 1.6, -0.4 - back + front * 1.3]; };

/** Short hair lies as it grows: away from a whorl at the back of the crown, swept a little to one side in front. */
const cropped = (p: Vec3, n: Vec3): Vec3 => { const x = p[0] + 0.012, y = p[1] - 0.045, l = Math.hypot(x, y) || 1e-6, front = Math.max(0, Math.min(1, -n[1] * 1.2 + n[2] * 0.3)); return [x / l + (y / l) * 0.35 + front * 0.55, y / l - (x / l) * 0.35, -0.55 * (1 - Math.max(0, n[2]))]; };

const topOf = (m: { positions: ArrayLike<number> }): number => { let z = -Infinity; for (let i = 2; i < m.positions.length; i += 3) z = Math.max(z, m.positions[i]!); return z; };
/** How one strand of a head is worn: where it is combed to, where its end goes, how long it is next to the longest, and how flat it lies. */
interface Worn { to: Vec3; then?: Vec3; long: number; flat: number }
const soft = (v: number, a: number, b: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How a head's hair is worn, when that is said. `top` is how high its highest hair grows. */
function wornAs(h: Hair, top: number): ((p: Vec3, n: Vec3) => Worn) | undefined {
  if (!h.way && h.sides === undefined && h.part === undefined) return undefined;
  const short = h.long < 0.07, part = (h.part ?? 0.3) * 0.055, sides = h.sides ?? 1;
  return (p, n) => {
    // From the top over the temples and the crown to the sides and the nape: cut shorter the lower it is.
    const low = top - p[2], side = soft(low, 0.03, 0.075) * soft(Math.max(Math.abs(n[0]), n[1]), 0.45, 0.8), nape = soft(low, 0.07, 0.15), long = mix(1, Math.max(0.05, sides * (1 - (1 - sides) * 0.6 * nape)), Math.max(side, 0.55 * soft(low, 0.008, 0.045) * soft(Math.max(Math.abs(n[0]), n[1]), 0.2, 0.6)));
    const front = soft(-n[1], 0.05, 0.6) * (1 - side), rough = Math.sin(p[1] * 310) * 0.0025 + Math.sin(p[1] * 97 + p[2] * 530) * 0.002, over = Math.max(-1, Math.min(1, (p[0] - part + rough) / 0.006)) || 1, down: Vec3 = [0, 0.35 + 0.5 * soft(n[1], 0, 0.7), -1];
    const lay = (to: Vec3, flat: number, then?: Vec3): Worn => ({ to: [0, 1, 2].map((k) => mix(to[k]!, down[k]!, side)) as Vec3, long, flat: mix(flat, Math.max(h.flat, 0.85), side), ...(then && side < 0.5 ? { then } : {}) });
    if (h.way === 'up') return lay([p[0] * 4, 0.5 - front * 0.3, 0.6 + front], h.flat * (1 - 0.65 * front), [p[0] * 5, 1, 0.25 - 0.5 * (1 - front)]);
    if (h.way === 'back') return lay([p[0] * 6, 1, front * 0.9], h.flat * (1 - 0.3 * front), short ? [p[0] * 4, 1, -0.3] : undefined);
    if (h.way === 'forward') return lay([p[0] * 5, -1, 0], h.flat, [p[0] * 4, -0.8, -0.5]);
    if (!short && !h.way) return lay(combedHead(p, n, part), h.flat);
    return lay([over, 0.35 + front * 0.15, front * 0.9], h.flat * (1 - 0.4 * front), short ? [over * 0.7, 0.45, -0.9] : undefined);
  };
}
/** How the guides of one coat swing, a frame after another from the first. */
interface Swing { p: Float32Array; v: Float32Array; /** Where they would stand, a frame ago. */ goals: Float32Array; frames: Float32Array[] }
const swings = new Map<string, Swing>();
const PARTS = 4;
/** Metres a second, every second: how fast things fall. */
const FALL = 9.8;
/** One frame on: every place is drawn to where it would stand, and has its own weight. */
function swung(w: Swing, m: Skin, c: Coat, fps: number, stiff: number, long: number, flat: number): void {
  const steps = c.steps, rows = steps + 1, G = c.guides.length, goal = new Float32Array(rows * 3), end = new Float32Array(rows * 3), dt = 1 / (fps * PARTS), off = new Float32Array(G * steps * 3), first = !w.frames.length;
  for (let g = 0; g < G; g++) {
    const at = g * steps * 3; strandOn(m, c, c.guides[g]!, end);
    if (first) { w.p.set(end.subarray(3), at); w.goals.set(end, g * rows * 3); }
    const was = w.goals.subarray(g * rows * 3, (g + 1) * rows * 3), go = [0, 1, 2].map((k) => (end[k]! - was[k]!) * fps) as Vec3;
    // It is under way already where the scene begins.
    if (w.frames.length === 1) w.v.fill(0, at, at + steps * 3);
    if (w.frames.length === 1) for (let k = 0; k < steps * 3; k++) w.v[at + k] = (end[k + 3]! - was[k + 3]!) * fps;
    // A head that leans has its hair hang another way than it was combed, less so where it is combed flat.
    const f0 = frame(m, c.on[c.guides[g]!]!), fa = c.falls[g * 3]!, fb = c.falls[g * 3 + 1]!, fc = c.falls[g * 3 + 2]!, tip = [0, 1, 2].map((k) => ((k === 2 ? -1 : 0) - (f0.x[k]! * fa + f0.y[k]! * fb + f0.z[k]! * fc)) * FALL * (1 - 0.6 * flat)) as Vec3;
    const under = Array.from({ length: steps }, (_, s) => { const t = c.under[g * steps + s]!; return t === NONE ? null : frame(m, t); });
    // Where the scene begins it has hung a while already.
    const parts = first ? fps * PARTS : PARTS;
    for (let part = 0; part < parts; part++) {
      for (let k = 0; k < rows * 3; k++) goal[k] = mix(was[k]!, end[k]!, (part + 1) / parts);
      let bx = goal[0]!, by = goal[1]!, bz = goal[2]!;
      // What it lies on is under way too.
      const lx = bx - end[0]!, ly = by - end[1]!, lz = bz - end[2]!;
      for (let s = 0; s < steps; s++) {
        const q = at + s * 3, k = s * 3 + 3, pull = stiff / (1 + (s * STEPS * 0.9) / steps) + (FALL * steps) / (long * (s + 1)), slow = Math.exp(-9 * dt), air = Math.exp(-4 * dt), x0 = w.p[q]!, y0 = w.p[q + 1]!, z0 = w.p[q + 2]!;
        for (let d = 0; d < 3; d++) { w.v[q + d] = (go[d]! + (w.v[q + d]! - go[d]! + ((goal[k + d]! - w.p[q + d]!) * pull + tip[d]!) * dt) * slow) * air; w.p[q + d]! += w.v[q + d]! * dt; }
        // As long as it is, and not through what it grows on.
        const l = Math.hypot(goal[k]! - goal[k - 3]!, goal[k + 1]! - goal[k - 2]!, goal[k + 2]! - goal[k - 1]!);
        let dx = w.p[q]! - bx, dy = w.p[q + 1]! - by, dz = w.p[q + 2]! - bz; const r = l / (Math.hypot(dx, dy, dz) || 1); dx *= r; dy *= r; dz *= r;
        w.p[q] = bx + dx; w.p[q + 1] = by + dy; w.p[q + 2] = bz + dz;
        const f = under[s];
        if (f) {
          const hx = w.p[q]! - lx - f.a[0], hy = w.p[q + 1]! - ly - f.a[1], hz = w.p[q + 2]! - lz - f.a[2], high = hx * f.z[0] + hy * f.z[1] + hz * f.z[2];
          // Only while it is still beside that bit of the shape: a shoulder goes its own way under long hair.
          if (high > -l && hx * hx + hy * hy + hz * hz < l * l * 4) {
            const least = Math.min(l * 0.3, Math.max(0, (goal[k]! - lx - f.a[0]) * f.z[0] + (goal[k + 1]! - ly - f.a[1]) * f.z[1] + (goal[k + 2]! - lz - f.a[2]) * f.z[2])), up = Math.max(0, least - high);
            for (let d = 0; d < 3; d++) w.p[q + d]! += f.z[d]! * up;
          }
        }
        w.v[q] = (w.p[q]! - x0) / dt; w.v[q + 1] = (w.p[q + 1]! - y0) / dt; w.v[q + 2] = (w.p[q + 2]! - z0) / dt;
        bx = w.p[q]!; by = w.p[q + 1]!; bz = w.p[q + 2]!;
      }
    }
    for (let k = 0; k < steps * 3; k++) off[at + k] = w.p[at + k]! - end[k + 3]!;
    was.set(end);
  }
  w.frames.push(off);
}

/** What a thing's movement goes by, said in full, and whether its hair swings with it or only goes along. */
export interface Moves { key: string; swings: boolean }
export const hasHair = (doc: SceneDoc): boolean => doc.objects.some((o) => !o.hidden && (o.hair || (o.person && coatsOf(o.person.who, o.person.part).length > 0)));
const shade = (hex: string, by: number) => `#${[1, 3, 5].map((i) => Math.round(Math.min(255, parseInt(hex.slice(i, i + 2), 16) * by)).toString(16).padStart(2, '0')).join('')}`;
/**
 * The scene with its hair: beside each shape that has some, its strands. `at` gives the scene as it is at another frame,
 * for hair that swings as its shape moves; without it hair stands still.
 */
export function withHair(now: SceneDoc, frame: number, run: { start: number; fps: number; at: (frame: number) => SceneDoc; moves: (o: SceneObject) => Moves | null } | null): SceneDoc {
  if (!hasHair(now)) return now;
  return { ...now, objects: now.objects.flatMap((o) => {
    const more = o.person ? coatsOf(o.person.who, o.person.part) : [];
    if (!(o.hair || more.length) || o.hidden || o.copies || o.kind === 'light' || o.kind === 'camera') return [o];
    return [o, ...(o.hair ? grownOn(o, o.hair, null) : []), ...more.flatMap((m) => grownOn(o, m.hair, m))];
  }) };
  function grownOn(o: SceneObject, h: Hair, more: ReturnType<typeof coatsOf>[number] | null): SceneObject[] {
    const moves = run?.moves(o) ?? null, numbers_ = `${more?.id ?? ''} ${JSON.stringify({ ...h, colour: 0, thick: 0 })}`, mine = skinOf(o), first = (): SceneObject => (moves && run ? run.at(run.start).objects.find((x) => x.id === o.id) : null) ?? o;
    if (!mine) return [];
    // Down is where it is at the start; hair that stands still is combed afresh as its shape is turned.
    const id = moves ? `${moves.key} ${numbers_}` : `${same(o)} ${numbers_} ${downFor(o).map((v) => Math.round(v * 100)).join()} ${listed(o.mesh?.masked)}`;
    const coat = kept(coats, id, () => { const built = o.person && bodyFor(o.person.who)?.parts.get(o.person.part)?.mesh; if (built) return more ? ((to) => (to ? coatOf(built, { ...h, many: to.many }, [0, 0, -1], to.off, more.combed, true) : null))(more.masked()) : coatOf(built, h, [0, 0, -1], built.masked, h.long < 0.07 ? cropped : (p, n) => combedHead(p, n), true, wornAs(h, topOf(built))); const begin = first(), own = skinOf(begin); return own ? coatOf(own, h, downFor(begin), begin.mesh?.masked) : null; });
    if (!coat || mine.indices.length !== coat.of) return [];
    let swing: Float32Array | null = null, skin = mine, key = `${id} ${h.thick}`, place: Pick<SceneObject, 'at' | 'turn'> = { at: o.at, turn: o.turn };
    if (moves && run) {
      if (moves.swings && coat.count) {
        const w = kept(swings, id, (): Swing => { const n = coat.guides.length * coat.steps * 3; return { p: new Float32Array(n), v: new Float32Array(n), goals: new Float32Array(coat.guides.length * (coat.steps + 1) * 3), frames: [] }; }), f = Math.max(0, frame - run.start), low = Math.floor(f), t = f - low;
        // Longer hair is slower to follow; bristles hardly bend.
        const stiff = Math.min(6000, (440 * (1 - h.hang) ** 2) / Math.max(0.03, h.long) ** 0.7);
        while (w.frames.length <= Math.ceil(f)) { const then = run.at(run.start + w.frames.length).objects.find((x) => x.id === o.id), s = then && skinOf(then); if (!then || !s || s.indices.length !== coat.of) return []; swung(w, standing(then, s), coat, run.fps, stiff, Math.max(0.02, h.long), h.flat); }
        const a = w.frames[low]!, b = w.frames[Math.ceil(f)]!;
        swing = t ? a.map((v, i) => mix(v, b[i]!, t)) : a;
      }
      skin = standing(o, mine); key += ` ${frame} ${moves.swings ? '' : `${same(o)} ${o.at.join()} ${o.turn.join()}`}`; place = { at: [0, 0, 0], turn: [0, 0, 0] };
    }
    return SHADES.map((by, i): SceneObject => {
      const s = kept(drawn, `${i} ${key}`, () => ribbons(skin, coat, h, i, swing), 24);
      return { id: `${o.id}/${more?.id ?? 'hair'}${i}`, name: o.person ? (more ? more.id[0]!.toUpperCase() + more.id.slice(1) : 'Hair') : o.name, kind: 'mesh', ...place, scale: [1, 1, 1], smooth: true, hairOf: o.id, material: { colour: shade(h.colour, by), metal: 0, rough: coat.lock ? 0.38 : 0.55, ...(coat.lock ? { texture: LOCKS, cut: true as const } : {}) }, mesh: { positions: s.positions as unknown as number[], indices: s.indices as unknown as number[], normals: s.normals, uvs: s.uvs as unknown as number[], roots: s.roots, ...(coat.lock ? { rest: s.ways } : {}), key: `${i} ${key}` } };
    });
  }
}
