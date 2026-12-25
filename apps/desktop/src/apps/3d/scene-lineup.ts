/**
 * What is being moved in 3D lines up with what is near it: edge to edge, side against side, middle to middle, and its
 * foot on the floor. Boxes are in the world's metres.
 */
import type { Vec3 } from './scene-format';

export interface Box { min: Vec3; max: Vec3 }
export interface Near { own: Box; others: (Box & { name: string })[] }
/** One line shown while it lines up: along `axis` both are at the same place, from what moves to what it lines up with. */
export interface Lined { axis: 0 | 1 | 2; name: string; from: Vec3; to: Vec3 }

/** The most things looked at, the nearest first, so a full scene does not pull from everywhere. */
const MOST = 12;
const mid = (b: Box, k: number) => (b.min[k]! + b.max[k]!) / 2;
const gap = (a: Box, b: Box, d: Vec3) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, b.min[k]! - a.max[k]! - d[k]!, a.min[k]! + d[k]! - b.max[k]!)));

/** The move `d`, changed along the free `axes` by at most `within` metres so that it lines up, and what it lines up with. */
export function lineUp({ own, others }: Near, d: Vec3, axes: readonly (0 | 1 | 2)[], within: number): { d: Vec3; lines: Lined[] } {
  const near = others.map((b) => ({ b, far: gap(own, b, d) })).sort((a, b) => a.far - b.far).slice(0, MOST).map((x) => x.b);
  const out: Vec3 = [...d], found: { axis: 0 | 1 | 2; at: number; other: (typeof near)[number] | null }[] = [];
  for (const k of axes) {
    let best: { by: number; at: number; other: (typeof near)[number] | null } | null = null;
    const offer = (mine: number, theirs: number, other: (typeof near)[number] | null) => {
      const by = theirs - mine - d[k]!;
      if (Math.abs(by) <= within && (!best || Math.abs(by) < Math.abs(best.by) - 1e-9)) best = { by, at: theirs, other };
    };
    if (k === 2) offer(own.min[2], 0, null);
    for (const b of near) {
      offer(mid(own, k), mid(b, k), b);
      for (const mine of [own.min[k]!, own.max[k]!]) { offer(mine, b.min[k]!, b); offer(mine, b.max[k]!, b); }
    }
    const got = best as { by: number; at: number; other: (typeof near)[number] | null } | null;
    if (got) { out[k] = d[k]! + got.by; found.push({ axis: k, at: got.at, other: got.other }); }
  }
  const middle = (b: Box, by: Vec3, axis: number, at: number) => [0, 1, 2].map((k) => (k === axis ? at : mid(b, k) + by[k]!)) as Vec3;
  return { d: out, lines: found.flatMap(({ axis, at, other }) => (other ? [{ axis, name: other.name, from: middle(own, out, axis, at), to: middle(other, [0, 0, 0], axis, at) }] : [])) };
}
