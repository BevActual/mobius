/**
 * A shot's own move: points along its clip, each saying how far in the picture is (`zoom`, 1 to 4) and which part of
 * it is in the middle (`x`, `y`, 0 to 1; 0.5, 0.5 is the centre). Between points the picture glides from one to the
 * next; before the first and after the last it stays. One point alone holds the shot at that framing. Points are at
 * times of the clip, so trimming, splitting or a new speed leaves each on the moment it was set at.
 */
export interface Framing { zoom: number; x: number; y: number }
export interface MovePoint extends Framing { at: number }
export const MAX_ZOOM = 4;
export const MAX_POINTS = 100;
/** Points closer than this (clip seconds) are the same point. */
const SAME = 0.1;

const round = (n: number, to: number) => Math.round(n * to) / to;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** A framing the picture's edge never shows in: the further in, the further its middle may go. */
export function framed({ zoom, x, y }: Framing): Framing {
  const z = clamp(zoom, 1, MAX_ZOOM);
  const half = 0.5 / z;
  return { zoom: z, x: clamp(x, half, 1 - half), y: clamp(y, half, 1 - half) };
}
const kept = (at: number, f: Framing): MovePoint => { const g = framed(f); return { at: round(Math.max(0, at), 100), zoom: round(g.zoom, 1000), x: round(g.x, 1000), y: round(g.y, 1000) }; };

/** Points as a file has them: sorted, in range, unusable ones dropped. */
export function readPoints(v: unknown): MovePoint[] {
  if (!Array.isArray(v)) return [];
  const num = (n: unknown, other: number) => (typeof n === 'number' && Number.isFinite(n) ? n : other);
  const all = v.slice(0, MAX_POINTS).flatMap((p: unknown): MovePoint[] => {
    if (typeof p !== 'object' || p === null) return [];
    const o = p as Record<string, unknown>;
    return typeof o.at === 'number' && Number.isFinite(o.at) ? [kept(o.at, { zoom: num(o.zoom, 1), x: num(o.x, 0.5), y: num(o.y, 0.5) })] : [];
  }).sort((a, b) => a.at - b.at);
  return all.filter((p, i) => i === 0 || p.at !== all[i - 1]!.at);
}

/** The slope through a point: none at the ends or where the move turns back, so it never swings past a point. */
function slope(points: readonly MovePoint[], i: number, key: keyof Framing): number {
  const a = points[i - 1], b = points[i]!, c = points[i + 1];
  if (!a || !c) return 0;
  const before = (b[key] - a[key]) / (b.at - a.at), after = (c[key] - b[key]) / (c.at - b.at);
  return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
}

/** How the picture is framed at `clipTime`. */
export function framingAt(points: readonly MovePoint[], clipTime: number): Framing {
  const first = points[0], last = points[points.length - 1];
  if (!first || !last) return { zoom: 1, x: 0.5, y: 0.5 };
  if (clipTime <= first.at) return framed(first);
  if (clipTime >= last.at) return framed(last);
  const i = points.findIndex((p) => p.at > clipTime) - 1;
  const a = points[i]!, b = points[i + 1]!;
  const span = b.at - a.at, p = (clipTime - a.at) / span;
  const along = (key: keyof Framing) => {
    const p2 = p * p, p3 = p2 * p;
    return (2 * p3 - 3 * p2 + 1) * a[key] + (p3 - 2 * p2 + p) * span * slope(points, i, key) + (3 * p2 - 2 * p3) * b[key] + (p3 - p2) * span * slope(points, i + 1, key);
  };
  return framed({ zoom: along('zoom'), x: along('x'), y: along('y') });
}

/** The point at `clipTime`, if there is one there. */
export const pointNear = (points: readonly MovePoint[], clipTime: number): MovePoint | null =>
  points.reduce<MovePoint | null>((best, p) => (Math.abs(p.at - clipTime) < Math.min(SAME, best ? Math.abs(best.at - clipTime) : SAME) ? p : best), null);

/** The points with the picture framed so at `clipTime`: the point there changed, or a new one. */
export function setFraming(points: readonly MovePoint[], clipTime: number, change: Partial<Framing>): MovePoint[] {
  const there = pointNear(points, clipTime);
  if (!there && points.length >= MAX_POINTS) return [...points];
  const point = kept(there?.at ?? clipTime, { ...framingAt(points, there?.at ?? clipTime), ...change });
  return [...points.filter((p) => p !== there), point].sort((a, b) => a.at - b.at);
}
