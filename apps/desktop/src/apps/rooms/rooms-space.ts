/**
 * Distances read off the plan: how much room is left to walk past a piece of furniture, and what the Measure tool takes
 * hold of. Everything is measured from what is drawn (a wall's face, a piece's side), never supposed.
 */
import type { Home, Vec2, Wall } from './rooms-format';
import { pieceFrame, type FurnitureKind, type Piece } from './rooms-furniture';
import { wallOutline } from './rooms-plan';
import { layStairs, levelAbove } from './rooms-stairs';
import { nearOnSegment, roomsOf } from './rooms-walls';

/** What lies flat, hangs over head height or on a wall: nobody walks round it, and it is in nobody's way. */
const NOT_IN_THE_WAY: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>(['rug', 'pendant', 'picture']);
const SEATS: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>(['chair', 'stool']);
/** Pieces that seats are drawn up to. */
const TABLES: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>(['table', 'round-table', 'desk', 'island', 'counter']);
/** Closer than this on a side, a piece stands against what is there: nobody passes between. */
const AGAINST = 0.3;
/** What one person needs to walk through without turning sideways. */
export const WALKS = 0.6;

/** A piece's four corners on the plan. */
export function footprint(p: Pick<Piece, 'at' | 'w' | 'd' | 'turn'>): Vec2[] {
  const { d, n } = pieceFrame(p), at = (s: number, t: number): Vec2 => [p.at[0] + d[0] * s + n[0] * t, p.at[1] + d[1] * s + n[1] * t];
  return [at(-p.w / 2, -p.d / 2), at(p.w / 2, -p.d / 2), at(p.w / 2, p.d / 2), at(-p.w / 2, p.d / 2)];
}

/** The part of a shape where `keep` is 0 or more; `keep` is straight across the plan. */
function cutBy(poly: readonly Vec2[], keep: (p: Vec2) => number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, ka = keep(a), kb = keep(b);
    if (ka >= 0) out.push(a);
    if ((ka >= 0) !== (kb >= 0)) { const t = ka / (ka - kb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}

export interface Clear { front: number; back: number; left: number; right: number }
/** How far it is from each side of a piece to the first wall, stairs or furniture there; Infinity when there is none. */
export function clearRound(home: Home, piece: Piece): Clear {
  const { d, n } = pieceFrame(piece);
  // In the piece's own frame: x along its width, y towards its back.
  const own = (q: Vec2): Vec2 => { const x = q[0] - piece.at[0], y = q[1] - piece.at[1]; return [x * d[0] + y * d[1], x * n[0] + y * n[1]]; };
  const things = [
    ...home.walls.filter((w) => w.level === piece.level).map((w) => ({ seat: false, shape: wallOutline(home, w) })),
    ...home.stairs.filter((s) => s.level === piece.level).map((s) => ({ seat: false, shape: layStairs(s, levelAbove(home, s.level).height).outline })),
    ...home.furniture.filter((f) => f.level === piece.level && f.id !== piece.id && !NOT_IN_THE_WAY.has(f.kind)).map((f) => ({ seat: SEATS.has(f.kind) && TABLES.has(piece.kind), shape: footprint(f) })),
  ].map((t) => ({ ...t, shape: t.shape.map(own) }));
  /** One side: `out` is how far beyond the piece a point is that way, `along` where it is along that side. */
  const side = (out: (p: Vec2) => number, along: (p: Vec2) => number, half: number): number => {
    // A little in from the corners, so what only touches a corner is not in front.
    const reach = Math.max(half - 0.03, half / 2);
    const met = things.flatMap((t) => {
      const there = cutBy(cutBy(cutBy(t.shape, (p) => reach - along(p)), (p) => reach + along(p)), out);
      return there.length ? [{ seat: t.seat, from: Math.min(...there.map(out)), to: Math.max(...there.map(out)) }] : [];
    });
    // Seats drawn up to a table are part of it: the way past starts behind them.
    const seats = met.filter((m) => m.seat && m.from < AGAINST), edge = Math.max(0, ...seats.map((m) => m.to));
    return Math.max(0, Math.min(Infinity, ...met.filter((m) => !seats.includes(m)).map((m) => m.from)) - edge);
  };
  const x = (p: Vec2) => p[0], y = (p: Vec2) => p[1];
  return {
    front: side((p) => -p[1] - piece.d / 2, x, piece.w / 2), back: side((p) => p[1] - piece.d / 2, x, piece.w / 2),
    left: side((p) => -p[0] - piece.w / 2, y, piece.d / 2), right: side((p) => p[0] - piece.w / 2, y, piece.d / 2),
  };
}

/**
 * The room left to walk past a piece, in metres: past its front or back, whichever is wider, and past its ends. Against a
 * wall there is only one way past, so only that one counts. Null where nothing says how much there is (outside, with no
 * wall that side) and for what nobody walks round.
 */
export function roomToPass(home: Home, piece: Piece): number | null {
  if (NOT_IN_THE_WAY.has(piece.kind)) return null;
  const c = clearRound(home, piece), long = Math.max(c.front, c.back), ends = Math.max(c.left, c.right);
  const stopsLong = Math.min(c.left, c.right) < AGAINST, stopsEnds = Math.min(c.front, c.back) < AGAINST;
  const way = stopsEnds ? long : stopsLong ? ends : Math.min(long, ends);
  return Number.isFinite(way) ? way : null;
}

/**
 * What the Measure tool takes hold of at `p`: a corner within `near`, else the closest side (a wall's face, a piece, a
 * room's edge), else just that point. From `from`, a way that is nearly level or upright is made so.
 */
export function measureAt(home: Home, level: string, p: Vec2, near: number, from: Vec2 | null = null, free = false): { at: Vec2; on: 'corner' | 'side' | null } {
  if (free) return { at: p, on: null };
  const shapes = [...roomsOf(home, level).map((r) => r.floor), ...home.walls.filter((w) => w.level === level).map((w) => wallOutline(home, w)), ...home.furniture.filter((f) => f.level === level).map(footprint)];
  let best: Vec2 | null = null, d = near;
  for (const s of shapes) for (const c of s) { const far = Math.hypot(c[0] - p[0], c[1] - p[1]); if (far < d) { best = c; d = far; } }
  if (best) return { at: best, on: 'corner' };
  let q = p;
  if (from) {
    const dx = p[0] - from[0], dy = p[1] - from[1];
    if (Math.abs(dy) < Math.abs(dx) * 0.1) q = [p[0], from[1]];
    else if (Math.abs(dx) < Math.abs(dy) * 0.1) q = [from[0], p[1]];
  }
  d = near;
  for (const s of shapes) for (let i = 0; i < s.length; i++) {
    const a = s[i]!, b = s[(i + 1) % s.length]!, on = nearOnSegment(q, a, b);
    if (on.d < d) { best = [a[0] + (b[0] - a[0]) * on.t, a[1] + (b[1] - a[1]) * on.t]; d = on.d; }
  }
  return best ? { at: best, on: 'side' } : { at: q, on: null };
}

/** SVG path data for a shape with its corners rounded by up to `r` metres (y flipped for the page). */
export function softPath(poly: readonly Vec2[], r: number): string {
  const at = (p: Vec2) => `${Math.round(p[0] * 1e4) / 1e4} ${Math.round(-p[1] * 1e4) / 1e4}`;
  return `${poly.map((b, i) => {
    const a = poly[(i + poly.length - 1) % poly.length]!, c = poly[(i + 1) % poly.length]!;
    const to = (e: Vec2): Vec2 => { const l = Math.hypot(e[0] - b[0], e[1] - b[1]), k = l ? Math.min(r / l, 0.45) : 0; return [b[0] + (e[0] - b[0]) * k, b[1] + (e[1] - b[1]) * k]; };
    return `${i ? 'L' : 'M'}${at(to(a))}Q${at(b)} ${at(to(c))}`;
  }).join('')}Z`;
}

/** Whether a wall's length is written already at the wall straight across from it, above or to its left, that is just as long and starts level with it. */
export function saidAcross(w: Wall, walls: readonly Wall[]): boolean {
  const ends = (x: Wall, k: 0 | 1) => [Math.min(x.a[k], x.b[k]), Math.max(x.a[k], x.b[k])] as const;
  const level = Math.abs(w.a[1] - w.b[1]) < 0.01, upright = Math.abs(w.a[0] - w.b[0]) < 0.01;
  if (level === upright) return false;
  const along = level ? 0 : 1, over = level ? 1 : 0, [lo, hi] = ends(w, along);
  return walls.some((x) => {
    const [a, b] = ends(x, along), [c, d] = ends(x, over);
    return x.id !== w.id && d - c < 0.01 && Math.abs(a - lo) < 0.01 && Math.abs(b - hi) < 0.01 && (level ? c > w.a[1] + 0.01 : c < w.a[0] - 0.01);
  });
}
