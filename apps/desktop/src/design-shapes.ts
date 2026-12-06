/**
 * Polygons and stars, and corners rounded one by one. A polygon or star is a closed path layer that also keeps
 * `"shape": { "sides": 5 }` (a polygon) or `{ "sides": 5, "inner": 0.38 }` (a star, `inner` its inner points' reach as
 * a fraction of the outer), so its sides and points can be changed later; every export already draws paths. A
 * rectangle's `"corners": [topLeft, topRight, bottomRight, bottomLeft]` rounds each corner on its own in place of `radius`.
 */
import type { PathPoint } from './design-path';

export interface PolyShape { sides: number; inner?: number }
export type Corners = [number, number, number, number];

export const MIN_SIDES = 3;
export const MAX_SIDES = 60;
/** A five-pointed star's inner points, as most apps draw one. */
export const STAR_INNER = 0.38;

const round = (v: number) => Math.round(v * 10_000) / 10_000;

/**
 * The points of a polygon (or a star, with `inner`), the first at the top, as fractions of a box they fill: the
 * outline is stretched to touch all four sides, as Figma draws a triangle filling its box.
 */
export function polyPoints(s: PolyShape): PathPoint[] {
  const sides = Math.max(MIN_SIDES, Math.min(MAX_SIDES, Math.round(s.sides)));
  const inner = s.inner === undefined ? undefined : Math.max(0.05, Math.min(1, s.inner));
  const raw: [number, number][] = [];
  const count = inner === undefined ? sides : sides * 2;
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / count;
    const r = inner !== undefined && i % 2 === 1 ? inner : 1;
    raw.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1;
  return raw.map(([x, y]) => [round((x - x0) / w), round((y - y0) / h)]);
}

/** A shape read from a file: sides kept in range, `inner` only for a star. */
export function readShape(v: unknown): PolyShape | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.sides !== 'number' || !Number.isFinite(o.sides)) return undefined;
  const sides = Math.max(MIN_SIDES, Math.min(MAX_SIDES, Math.round(o.sides)));
  return typeof o.inner === 'number' && Number.isFinite(o.inner) ? { sides, inner: round(Math.max(0.05, Math.min(1, o.inner))) } : { sides };
}

/** Four corner radii read from a file, or nothing when they are missing or all the same (then `radius` says it). */
export function readCorners(v: unknown): Corners | undefined {
  if (!Array.isArray(v) || v.length !== 4 || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) return undefined;
  const c = v.map((x: number) => Math.max(0, Math.min(10_000, Math.round(x * 100) / 100))) as Corners;
  return c.every((x) => x === c[0]) ? undefined : c;
}

/** Each corner's radius, kept small enough that two on one side never overlap (as CSS shrinks them). */
export function cornerRadii(n: { w: number; h: number; radius: number; corners?: Corners }): Corners {
  const c: Corners = n.corners ? [...n.corners] : [n.radius, n.radius, n.radius, n.radius];
  const sides = [c[0] + c[1], c[1] + c[2], c[2] + c[3], c[3] + c[0]];
  const room = [n.w, n.h, n.w, n.h];
  let k = 1;
  for (let i = 0; i < 4; i++) if (sides[i]! > room[i]!) k = Math.min(k, room[i]! / sides[i]!);
  return c.map((r) => Math.max(0, r * k)) as Corners;
}

/** The CSS for the corners: one length when they match, four otherwise. */
export function cornersCss(n: { radius: number; corners?: Corners }): string | number {
  return n.corners ? n.corners.map((r) => `${r}px`).join(' ') : n.radius;
}

/** The corners a field shows: the radius when they match, otherwise "Mixed" (null). */
export function sameCorner(n: { radius: number; corners?: Corners }): number | null {
  return n.corners ? null : n.radius;
}

/** The corners of the outline pulled in by `inset` (an inside border, or a shadow's spread), each kept to its room. */
export function insetRadii(n: { w: number; h: number; radius: number; corners?: Corners }, inset: number): Corners {
  const w = Math.max(0, n.w - inset * 2), h = Math.max(0, n.h - inset * 2);
  const c = (n.corners ?? [n.radius, n.radius, n.radius, n.radius]).map((r) => Math.max(0, r - inset)) as Corners;
  return cornerRadii({ w, h, radius: 0, corners: c });
}
