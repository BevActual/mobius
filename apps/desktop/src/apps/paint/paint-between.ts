/**
 * In-between drawings (docs/design/paint.md, "Animation"): from the lines of two drawings, the drawings that go from one
 * to the other. Each line of the first is paired with the one it became; the whole is carried along a path, turned and
 * grown as it goes, while every line changes from its one shape into its other. No model: the same two drawings give
 * the same ones between, and a line stays a line. All pure; paint-replay.ts puts them into pixels.
 */
import { hexOf, hexToRgb } from './paint-doc';
import { moved, type FillMark, type LineMark, type Mark, type MarkPoint, type XY } from './paint-marks';

export type Ease = 'even' | 'in' | 'out';
export const EASES: readonly { value: Ease; label: string }[] = [{ value: 'even', label: 'Even' }, { value: 'in', label: 'Slow at the start' }, { value: 'out', label: 'Slow at the end' }];
export const MAX_BETWEEN = 12;
/** How far along `i` of `n` between is (1 is the first), 0 to 1. */
export const along = (i: number, n: number, ease: Ease): number => {
  const t = i / (n + 1);
  return ease === 'in' ? t ** 1.8 : ease === 'out' ? 1 - (1 - t) ** 1.8 : t;
};

/** How the whole goes from one drawing to the other: turned by `angle` and grown by `scale` about its middle. */
interface Whole { a: XY; b: XY; angle: number; scale: number }
interface Pair { i: number; j: number; /** The second's points from here on, and the other way round. */ shift: number; back: boolean }
export interface Motion {
  from: readonly Mark[]; to: readonly Mark[];
  whole: Whole;
  pairs: readonly Pair[];
  /** The lines and areas that only one of the two drawings has. */
  alone: number;
}

const COARSE = 16;
/** A pair further apart than this is no pair: the line is in one drawing only. */
const LIMIT = 0.9;

/** `n` points spread evenly along `points`; round again to the start when `closed`. */
export function spread<P extends readonly number[]>(points: readonly P[], n: number, closed = false): number[][] {
  const all = closed && points.length > 1 ? [...points, points[0]!] : points;
  const at = [0];
  for (let i = 1; i < all.length; i++) at.push(at[i - 1]! + Math.hypot(all[i]![0]! - all[i - 1]![0]!, all[i]![1]! - all[i - 1]![1]!));
  const long = at[at.length - 1]!;
  if (long === 0) return Array.from({ length: n }, () => [...all[0]!]);
  let k = 0;
  return Array.from({ length: n }, (_, i) => {
    const d = (long * i) / (closed ? n : Math.max(1, n - 1));
    while (k < all.length - 2 && at[k + 1]! < d) k++;
    const p = all[k]!, q = all[k + 1]!, t = Math.min(1, Math.max(0, (d - at[k]!) / (at[k + 1]! - at[k]! || 1)));
    return p.map((v, c) => v + (q[c]! - v) * t);
  });
}
const lengthOf = (points: readonly (readonly number[])[]) => points.reduce((s, p, i) => (i ? s + Math.hypot(p[0]! - points[i - 1]![0]!, p[1]! - points[i - 1]![1]!) : 0), 0);
const outline = (m: Mark): readonly (readonly number[])[] => (m.kind === 'fill' ? m.shape : m.points);
/** A line that ends where it began, or an area: its points may start anywhere round it. */
const isRound = (m: Mark) => {
  if (m.kind === 'fill') return true;
  const p = m.points[0]!, q = m.points[m.points.length - 1]!, long = lengthOf(m.points);
  return m.points.length > 4 && long > 0 && Math.hypot(p[0] - q[0], p[1] - q[1]) < Math.max(p[2], long * 0.06);
};
interface Seen { mark: Mark; round: boolean; long: number; points: number[][]; rgb: readonly [number, number, number]; weight: number }
const see = (m: Mark): Seen => {
  const round = isRound(m), long = lengthOf(outline(m)) || 1;
  return { mark: m, round, long, points: spread(outline(m).length ? outline(m) : [m.kind === 'fill' ? m.at : [0, 0]], COARSE, round), rgb: hexToRgb(m.color) ?? [0, 0, 0], weight: m.kind === 'line' && m.erase ? long * 0.1 : long };
};

/** The middle of a drawing: of its lines, by their length. */
export function middleOf(marks: readonly Mark[]): XY | null {
  let x = 0, y = 0, n = 0;
  for (const s of marks.map(see)) for (const p of s.points) { x += p[0]! * s.weight; y += p[1]! * s.weight; n += s.weight; }
  return n ? [x / n, y / n] : null;
}
const sizeOf = (all: readonly Seen[], c: XY) => {
  let sum = 0, n = 0;
  for (const s of all) for (const p of s.points) { sum += ((p[0]! - c[0]) ** 2 + (p[1]! - c[1]) ** 2) * s.weight; n += s.weight; }
  return Math.max(1, Math.sqrt(sum / (n || 1)));
};

const place = (w: Whole, p: readonly number[]): XY => {
  const x = (p[0]! - w.a[0]) * w.scale, y = (p[1]! - w.a[1]) * w.scale, c = Math.cos(w.angle), s = Math.sin(w.angle);
  return [w.b[0] + x * c - y * s, w.b[1] + x * s + y * c];
};

/** How unlike two marks are once the first has gone with the whole, and the way their points go together best. */
function unlike(a: Seen, moved: readonly XY[], b: Seen, size: number): { cost: number; shift: number; back: boolean } {
  const x = a.mark, y = b.mark;
  if (x.kind !== y.kind || (x.kind === 'line' && y.kind === 'line' && x.erase !== y.erase)) return { cost: Infinity, shift: 0, back: false };
  let least = Infinity, shift = 0, back = false;
  const shifts = a.round && b.round ? COARSE : 1;
  for (let r = 0; r < (x.kind === 'fill' ? 1 : 2); r++) for (let s = 0; s < shifts; s++) {
    let sum = 0;
    for (let k = 0; k < COARSE && sum < least; k++) {
      const q = b.points[r ? (COARSE * 2 - 1 - k - s) % COARSE : (k + s) % COARSE]!, p = moved[k]!;
      sum += Math.hypot(p[0] - q[0]!, p[1] - q[1]!);
    }
    if (sum < least) { least = sum; shift = s; back = r === 1; }
  }
  const color = Math.hypot(a.rgb[0] - b.rgb[0], a.rgb[1] - b.rgb[1], a.rgb[2] - b.rgb[2]) / 441;
  return { cost: least / COARSE / size + 0.35 * Math.abs(Math.log(a.long / b.long)) + color * 0.8, shift, back };
}

/** The pairing of `n` rows with `m` columns (`n` <= `m`) of the least cost altogether (the Hungarian method). */
export function cheapest(cost: (i: number, j: number) => number, n: number, m: number): Int32Array {
  const u = new Float64Array(n + 1), v = new Float64Array(m + 1), row = new Int32Array(m + 1), way = new Int32Array(m + 1);
  for (let i = 1; i <= n; i++) {
    row[0] = i;
    const least = new Float64Array(m + 1).fill(Infinity), used = new Uint8Array(m + 1);
    let j0 = 0;
    do {
      used[j0] = 1;
      const i0 = row[j0]!;
      let by = Infinity, j1 = 0;
      for (let j = 1; j <= m; j++) if (!used[j]) {
        const c = cost(i0 - 1, j - 1) - u[i0]! - v[j]!;
        if (c < least[j]!) { least[j] = c; way[j] = j0; }
        if (least[j]! < by) { by = least[j]!; j1 = j; }
      }
      for (let j = 0; j <= m; j++) if (used[j]) { u[row[j]!]! += by; v[j]! -= by; } else least[j]! -= by;
      j0 = j1;
    } while (row[j0] !== 0);
    do { const j1 = way[j0]!; row[j0] = row[j1]!; j0 = j1; } while (j0);
  }
  const out = new Int32Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (row[j]) out[row[j]! - 1] = j - 1;
  return out;
}

function pairUp(A: readonly Seen[], B: readonly Seen[], w: Whole, size: number): { pairs: Pair[]; cost: number } {
  const turned = A.length > B.length, n = Math.min(A.length, B.length), m = Math.max(A.length, B.length);
  const went = A.map((a) => a.points.map((p) => place(w, p)));
  const all = A.map((a, i) => B.map((b, j) => { const u = unlike(a, went[i]!, b, size); return { ...u, cost: Math.min(LIMIT, u.cost + 0.12 * Math.abs(i / A.length - j / B.length)) }; }));
  const got = cheapest((i, j) => (turned ? all[j]![i]! : all[i]![j]!).cost, n, m);
  const pairs: Pair[] = [];
  let cost = 0;
  got.forEach((other, one) => {
    const i = turned ? other : one, j = turned ? one : other;
    if (other < 0) return;
    const u = all[i]![j]!;
    cost += u.cost * (A[i]!.weight + B[j]!.weight);
    if (u.cost < LIMIT) pairs.push({ i, j, shift: u.shift, back: u.back });
  });
  return { pairs, cost };
}

/** The point of `b` that goes with point `k` of the first in `pair`, of `n`. */
const mate = (pair: Pair, k: number, n: number) => { const s = Math.round((pair.shift * n) / COARSE); return pair.back ? (n * 2 - 1 - k - s) % n : (k + s) % n; };

/** The turn, growth and move that best take the paired marks of `A` on to those of `B`. */
function fit(A: readonly Seen[], B: readonly Seen[], pairs: readonly Pair[]): Whole {
  let ax = 0, ay = 0, bx = 0, by = 0, n = 0;
  const each = (f: (p: readonly number[], q: readonly number[], weight: number) => void) => {
    for (const p of pairs) for (let k = 0; k < COARSE; k++) f(A[p.i]!.points[k]!, B[p.j]!.points[mate(p, k, COARSE)]!, A[p.i]!.weight);
  };
  each((p, q, w) => { ax += p[0]! * w; ay += p[1]! * w; bx += q[0]! * w; by += q[1]! * w; n += w; });
  ax /= n; ay /= n; bx /= n; by /= n;
  let dot = 0, cross = 0, aa = 0;
  each((p, q, w) => {
    const px = p[0]! - ax, py = p[1]! - ay, qx = q[0]! - bx, qy = q[1]! - by;
    dot += (px * qx + py * qy) * w; cross += (px * qy - py * qx) * w; aa += (px * px + py * py) * w;
  });
  return { a: [ax, ay], b: [bx, by], angle: Math.atan2(cross, dot), scale: aa > 0 ? Math.min(3, Math.max(1 / 3, Math.hypot(dot, cross) / aa)) : 1 };
}

const TURNS = [0, 0.45, -0.45, 0.9, -0.9];
/** Works out how the drawing made of `from` becomes the one made of `to`; null when either is empty. */
export function motionBetween(from: readonly Mark[], to: readonly Mark[]): Motion | null {
  const A = from.map(see), B = to.map(see), a = middleOf(from), b = middleOf(to);
  if (!a || !b) return null;
  const size = sizeOf(B, b), scale = Math.min(2, Math.max(0.5, size / sizeOf(A, a)));
  let best: { pairs: Pair[]; cost: number; whole: Whole } | null = null;
  // The drawing may have turned as well as moved: the pairs found from each start are used to find the turn better.
  for (const angle of Math.max(A.length, B.length) > 80 ? [0] : TURNS) {
    let whole: Whole = { a, b, angle, scale }, got = pairUp(A, B, whole, size);
    for (let k = 0; k < 3 && got.pairs.length; k++) {
      const next = fit(A, B, got.pairs), again = pairUp(A, B, next, size);
      if (again.cost >= got.cost - 1e-6) { if (k === 0 && again.cost <= got.cost) whole = next; break; }
      whole = next; got = again;
    }
    const cost = got.cost + Math.abs(whole.angle) * 0.02 * A.reduce((s, x) => s + x.weight, 0);
    if (!best || cost < best.cost) best = { ...got, cost, whole };
  }
  const { pairs, whole } = best!;
  return { from, to, whole: pairs.length ? fit(A, B, pairs) : whole, pairs, alone: A.length + B.length - 2 * pairs.length };
}

/** The path the middle goes along: a curve from the first drawing's middle to the second's, through `mid` halfway. */
export function onPath(m: Motion, mid: XY | null, u: number): XY {
  const { a, b } = m.whole, c = mid ? [2 * mid[0] - (a[0] + b[0]) / 2, 2 * mid[1] - (a[1] + b[1]) / 2] : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const v = 1 - u;
  return [v * v * a[0] + 2 * u * v * c[0]! + u * u * b[0], v * v * a[1] + 2 * u * v * c[1]! + u * u * b[1]];
}
/** The halfway point that takes the path through `p` at `u`: what dragging one of the drawings on it does. */
export function midThrough(m: Motion, u: number, p: XY): XY {
  const { a, b } = m.whole, v = 1 - u, k = 2 * u * v;
  return [0, 1].map((i) => { const c = (p[i]! - v * v * a[i]! - u * u * b[i]!) / k; return (c + (a[i]! + b[i]!) / 2) / 2; }) as unknown as XY;
}
/** The halfway point that carries on the way the drawings before and after go, so a leap stays an arc; null: straight. */
export function midFrom(m: Motion, before: XY | null, after: XY | null): XY | null {
  const { a, b } = m.whole, p = before ?? [2 * a[0] - b[0], 2 * a[1] - b[1]], q = after ?? [2 * b[0] - a[0], 2 * b[1] - a[1]];
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let x = (a[0] + b[0]) / 16 - (p[0] + q[0]) / 16, y = (a[1] + b[1]) / 16 - (p[1] + q[1]) / 16;
  const off = Math.hypot(x, y);
  if (off < 1) return null;
  // Never bent by more than a quarter of the way there.
  const k = Math.min(1, (long * 0.25) / off);
  x *= k; y *= k;
  return [(a[0] + b[0]) / 2 + x, (a[1] + b[1]) / 2 + y];
}

const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const mixColor = (a: string, b: string, u: number): string => {
  const p = hexToRgb(a) ?? [0, 0, 0], q = hexToRgb(b) ?? [0, 0, 0];
  return a.toLowerCase() === b.toLowerCase() ? a : hexOf(mix(p[0], q[0], u), mix(p[1], q[1], u), mix(p[2], q[2], u));
};

/** What the drawing `u` of the way from the first to the second is made of (0 is the first, 1 the second). */
export function marksAt(m: Motion, mid: XY | null, u: number): Mark[] {
  const w = m.whole, c = onPath(m, mid, u), grow = w.scale ** u;
  const cu = Math.cos(w.angle * u) * grow, su = Math.sin(w.angle * u) * grow, cb = Math.cos(-w.angle) / w.scale, sb = Math.sin(-w.angle) / w.scale;
  /** The first's points about its middle, and the second's turned and grown back to match. */
  const ownA = (p: readonly number[]): XY => [p[0]! - w.a[0], p[1]! - w.a[1]];
  const ownB = (p: readonly number[]): XY => { const x = p[0]! - w.b[0], y = p[1]! - w.b[1]; return [x * cb - y * sb, x * sb + y * cb]; };
  const out = (p: XY): XY => [c[0] + p[0] * cu - p[1] * su, c[1] + p[0] * su + p[1] * cu];
  const first = u < 0.5;
  const blend = (pair: Pair): Mark => {
    const x = m.from[pair.i]!, y = m.to[pair.j]!, round = isRound(x) && isRound(y);
    const n = Math.min(400, Math.max(COARSE, Math.ceil(Math.max(lengthOf(outline(x)), lengthOf(outline(y))) / 4)));
    const P = spread(outline(x), n, round), Q = spread(outline(y), n, round);
    const at = (k: number): XY => { const p = ownA(P[k]!), q = ownB(Q[mate(pair, k, n)]!); return out([mix(p[0], q[0], u), mix(p[1], q[1], u)]); };
    const color = mixColor(x.color, y.color, u), alpha = mix(x.alpha, y.alpha, u);
    if (x.kind === 'fill' && y.kind === 'fill') {
      const p = ownA(x.at), q = ownB(y.at);
      return { ...(first ? x : y), color, alpha, at: out([mix(p[0], q[0], u), mix(p[1], q[1], u)]), shape: P.map((_, k) => at(k)), area: mix(Math.sqrt(x.area), Math.sqrt(y.area), u) ** 2 } satisfies FillMark;
    }
    const points = P.map((p, k): MarkPoint => { const q = Q[mate(pair, k, n)]!, [a, b] = at(k); return [a, b, mix(p[2]!, q[2]!, u), mix(p[3]!, q[3]!, u)]; });
    // Round again to where it began, as the lines it is made from do.
    return { ...((first ? x : y) as LineMark), color, alpha, points: round ? [...points, points[0]!] : points };
  };
  const mine = new Map(m.pairs.map((p) => [first ? p.i : p.j, p]));
  /** How far a pair's own middle has gone, apart from the whole. */
  const own = m.pairs.map((p) => {
    const mean = (all: readonly XY[]): XY => [all.reduce((s, q) => s + q[0], 0) / all.length, all.reduce((s, q) => s + q[1], 0) / all.length];
    return { a: mean(spread(outline(m.from[p.i]!), COARSE).map(ownA)), b: mean(spread(outline(m.to[p.j]!), COARSE).map(ownB)) };
  });
  // In the order of the drawing it is nearer to. A line only that one has goes along with the line nearest to it.
  return (first ? m.from : m.to).map((mark, i) => {
    const pair = mine.get(i);
    if (pair) return blend(pair);
    const back = first ? ownA : ownB, s = spread(outline(mark), 3)[1]!, p = back(s);
    let near = Infinity, by: XY = [0, 0];
    for (const o of own) {
      const here = first ? o.a : o.b, d = Math.hypot(here[0] - p[0], here[1] - p[1]);
      if (d < near) { near = d; by = [mix(o.a[0], o.b[0], u) - here[0], mix(o.a[1], o.b[1], u) - here[1]]; }
    }
    return moved(mark, (q) => { const o = back(q); return out([o[0] + by[0], o[1] + by[1]]); }, first ? grow : grow / w.scale);
  });
}

/**
 * Where `count` drawings go between two on a row: in the empty frames between them, and those the first is held for past
 * `hold`. Without the room for a frame each, the second and what follows are `push`ed along.
 */
export function betweenCels(a: { at: number; hold: number }, b: { at: number }, count: number, hold: number): { first: number; cels: { at: number; hold: number }[]; push: number } {
  const first = Math.min(a.hold, hold), start = a.at + first, free = b.at - start;
  const push = free >= count ? 0 : count * hold - free, room = free + push;
  const cels = Array.from({ length: count }, (_, i) => { const x = Math.floor((room * i) / count), y = Math.floor((room * (i + 1)) / count); return { at: start + x, hold: y - x }; });
  return { first, cels, push };
}
/** How many to begin with: as many as fit held for `hold` each, and one when there is no room. */
export const countFor = (a: { at: number; hold: number }, b: { at: number }, hold: number): number =>
  Math.min(MAX_BETWEEN, Math.max(1, Math.floor((b.at - a.at - Math.min(a.hold, hold)) / hold)));
