// Moving, turning and scaling with G, R and S: what the pointer and typed numbers make of it.
import type { SceneObject, Vec3 } from '../scene-format';
import { type Near, type Lined, lineUp } from '../scene-lineup';
import { type Camera, viewProj, rayAt, eyeOf } from '../../cad/cad-view';
import { moveCorners } from '../scene-edit';
import { turnAbout } from '../scene-turn';
import { UNIT, round, AXES } from './parts';

/** G, R or S as Blender has them: the chosen objects follow the pointer until a click or Enter keeps it, Escape puts them back. */
export interface Modal {
  kind: 'move' | 'turn' | 'scale' | 'inset' | 'bevel'; axis: 0 | 1 | 2 | null; x0: number; y0: number; x: number; y: number; snap: boolean; typed: string; start: SceneObject[]; pivot: Vec3; cam: Camera;
  /** A way to move along until X, Y or Z is pressed (an extrude's, along the faces' normal). */
  along?: Vec3;
  /** In Edit mode: the corners of the one object in `start` that change, rather than the objects themselves. */
  corners?: number[];
  /** The corners chosen before an extrude, given back if it is put back. */
  before?: number[];
  /** An inset's: for each of `corners`, which way it goes in the world for each metre of the ring's width. */
  ways?: Vec3[];
  /** A bevel's: how wide it may go (metres), how many faces across, and the bevel worked out again with another count. */
  limit?: number;
  segments?: number;
  remake?: (segments: number) => Pick<Modal, 'start' | 'corners' | 'ways' | 'limit' | 'segments'> | null;
  /** Dragged with a tool of the bar, and let go to keep: things move along the floor, turn about the upright and size with the drag. */
  drag?: boolean;
  /** What is near what moves, to line up with; `free` while Alt is held. */
  near?: Near;
  free?: boolean;
  /** A soft area: how much each corner round the chosen ones follows them, how far out, and that worked out again. */
  soft?: { at: Map<number, number>; reach: number; of: (reach: number) => Map<number, number> };
}
export type ModalChange = { kind: 'move'; d: Vec3; lines?: Lined[] } | { kind: 'turn'; axis: Vec3; deg: number } | { kind: 'scale'; by: Vec3; k: number } | { kind: 'inset'; t: number } | { kind: 'bevel'; t: number; segments: number };
export const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale3 = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];

/** Where a point of the world lands on the canvas, in CSS pixels from its top left. */
export function toScreen(p: Vec3, cam: Camera, w: number, h: number, fov: number): [number, number] {
  const m = viewProj(cam, w / Math.max(1, h), fov);
  const x = m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!, y = m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!, ww = m[3]! * p[0] + m[7]! * p[1] + m[11]! * p[2] + m[15]!;
  const k = Math.abs(ww) < 1e-9 ? 1e-9 : ww;
  return [((x / k + 1) / 2) * w, ((1 - y / k) / 2) * h];
}

/** How far a drag goes along the floor, level with the pivot; null where the view is too level to tell. */
export function onFloor(m: Modal, w: number, h: number, fov: number): Vec3 | null {
  const at = (x: number, y: number): Vec3 | null => {
    const ray = rayAt(m.cam, w / Math.max(1, h), (x / w) * 2 - 1, 1 - (y / h) * 2, fov);
    const t = (m.pivot[2] - ray.o[2]) / (ray.d[2] || 1e-9);
    return Math.abs(ray.d[2]) < 0.08 || t <= 0 ? null : add3(ray.o, scale3(ray.d, t));
  };
  const from = at(m.x0, m.y0), to = at(m.x, m.y);
  return from && to ? sub3(to, from) : null;
}

/** What G, R or S comes to so far: how far, how many degrees about which way, or how many times. */
export function modalChange(m: Modal, w: number, h: number, fov: number): ModalChange {
  const typed = m.typed !== '' && m.typed !== '-' && Number.isFinite(Number(m.typed)) ? Number(m.typed) : null;
  const pivotAt = toScreen(m.pivot, m.cam, w, h, fov);
  if (m.kind === 'move') {
    const dir = m.axis !== null ? UNIT[m.axis]! : m.along ?? null;
    let d: Vec3;
    if (typed !== null) d = scale3(dir ?? UNIT[0]!, typed);
    else if (dir) {
      // Along one way: as far as the pointer goes along that way's line on the screen.
      const a = toScreen(add3(m.pivot, dir), m.cam, w, h, fov);
      const sx = a[0] - pivotAt[0], sy = a[1] - pivotAt[1];
      const len2 = sx * sx + sy * sy;
      const t = len2 < 1e-6 ? 0 : ((m.x - m.x0) * sx + (m.y - m.y0) * sy) / len2;
      d = scale3(dir, m.snap ? Math.round(t * 10) / 10 : t);
    } else if (m.drag && !m.corners && onFloor(m, w, h, fov)) {
      d = onFloor(m, w, h, fov)!;
      if (m.snap) d = d.map((v) => Math.round(v * 10) / 10) as Vec3;
    } else {
      // The pointer's move, in the plane facing the eye through the pivot.
      const eye = eyeOf(m.cam);
      const depth = Math.hypot(...sub3(m.pivot, eye));
      const per = (2 * depth * Math.tan(fov / 2)) / Math.max(1, h);
      const { yaw, pitch } = m.cam;
      const right: Vec3 = [-Math.sin(yaw), Math.cos(yaw), 0];
      const up: Vec3 = [-Math.sin(pitch) * Math.cos(yaw), -Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch)];
      d = add3(scale3(right, (m.x - m.x0) * per), scale3(up, -(m.y - m.y0) * per));
      if (m.snap) d = d.map((v) => Math.round(v * 10) / 10) as Vec3;
    }
    let lines: Lined[] = [];
    if (m.near && typed === null && !m.snap && !m.free) {
      // Eight pixels on the screen, in metres where it is.
      const within = (8 * 2 * Math.hypot(...sub3(m.pivot, eyeOf(m.cam))) * Math.tan(fov / 2)) / Math.max(1, h);
      ({ d, lines } = lineUp(m.near, d, m.axis !== null ? [m.axis] : m.drag ? [0, 1] : [0, 1, 2], within));
    }
    return { kind: 'move', d: d.map((v) => round(v)) as Vec3, ...(lines.length ? { lines } : {}) };
  }
  if (m.kind === 'inset') {
    // The ring widens as the pointer goes in towards the middle, as Blender's.
    const eye = eyeOf(m.cam);
    const per = (2 * Math.hypot(...sub3(m.pivot, eye)) * Math.tan(fov / 2)) / Math.max(1, h);
    const r0 = Math.hypot(m.x0 - pivotAt[0], m.y0 - pivotAt[1]), r1 = Math.hypot(m.x - pivotAt[0], m.y - pivotAt[1]);
    let t = typed ?? Math.max(0, (r0 - r1) * per);
    if (typed === null && m.snap) t = Math.round(t * 10) / 10;
    return { kind: 'inset', t: round(Math.max(0, t)) };
  }
  if (m.kind === 'bevel') {
    // The bevel widens as the pointer goes out from the edges, as Blender's, up to as wide as it can go.
    const eye = eyeOf(m.cam);
    const per = (2 * Math.hypot(...sub3(m.pivot, eye)) * Math.tan(fov / 2)) / Math.max(1, h);
    const r0 = Math.hypot(m.x0 - pivotAt[0], m.y0 - pivotAt[1]), r1 = Math.hypot(m.x - pivotAt[0], m.y - pivotAt[1]);
    let t = typed ?? Math.max(0, (r1 - r0) * per);
    if (typed === null && m.snap) t = Math.round(t * 100) / 100;
    return { kind: 'bevel', t: round(Math.max(0, Math.min(t, (m.limit ?? Infinity) * 0.999))), segments: m.segments ?? 1 };
  }
  if (m.kind === 'turn') {
    const a0 = Math.atan2(m.y0 - pivotAt[1], m.x0 - pivotAt[0]), a1 = Math.atan2(m.y - pivotAt[1], m.x - pivotAt[0]);
    let deg = typed ?? (m.drag ? (m.x - m.x0) * 0.5 : (-(a1 - a0) * 180) / Math.PI);
    if (typed === null && m.snap) deg = Math.round(deg / 5) * 5;
    const eye = eyeOf(m.cam);
    const look = sub3(m.cam.target, eye);
    const l = Math.hypot(...look) || 1;
    // About the chosen axis, or about the line of sight (turning as the pointer goes round).
    return { kind: 'turn', axis: m.axis !== null ? UNIT[m.axis]! : m.drag ? UNIT[2]! : scale3(look, -1 / l), deg };
  }
  const r0 = Math.hypot(m.x0 - pivotAt[0], m.y0 - pivotAt[1]) || 1, r1 = Math.hypot(m.x - pivotAt[0], m.y - pivotAt[1]);
  let k = typed ?? (m.drag ? Math.exp((m.x - m.x0 - (m.y - m.y0)) * 0.005) : r1 / r0);
  if (typed === null && m.snap) k = Math.round(k * 10) / 10;
  return { kind: 'scale', by: m.axis === null ? [k, k, k] : (UNIT[m.axis]!.map((u) => (u ? k : 1)) as Vec3), k };
}

/** A point of the world as the change leaves it, about `pivot`. */
export function changePoint(c: ModalChange, pivot: Vec3): (p: Vec3) => Vec3 {
  if (c.kind === 'inset' || c.kind === 'bevel') return (p) => p;
  if (c.kind === 'move') return (p) => add3(p, c.d);
  if (c.kind === 'scale') return (p) => add3(pivot, sub3(p, pivot).map((v, i) => v * c.by[i]!) as Vec3);
  const rad = (c.deg * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad), k = c.axis;
  return (p) => {
    const off = sub3(p, pivot);
    const dot = k[0] * off[0] + k[1] * off[1] + k[2] * off[2];
    const cross: Vec3 = [k[1] * off[2] - k[2] * off[1], k[2] * off[0] - k[0] * off[2], k[0] * off[1] - k[1] * off[0]];
    return add3(pivot, add3(add3(scale3(off, cos), scale3(cross, sin)), scale3(k, dot * (1 - cos))));
  };
}

/** The objects as the modal change leaves them, from where they started. */
export function applyModal(m: Modal, w: number, h: number, fov: number): SceneObject[] {
  const c = modalChange(m, w, h, fov);
  const at = changePoint(c, m.pivot);
  if (m.corners && (c.kind === 'inset' || c.kind === 'bevel') && m.ways) {
    const way = new Map(m.corners.map((corner, k) => [corner, m.ways![k]!]));
    return m.start.map((o) => moveCorners(o, new Set(m.corners), (p, corner) => add3(p, scale3(way.get(corner) ?? [0, 0, 0], c.t))));
  }
  if (m.soft) { const { at: how } = m.soft; return m.start.map((o) => moveCorners(o, new Set(how.keys()), (p, corner) => { const k = how.get(corner)!, q = at(p); return k === 1 ? q : add3(p, scale3(sub3(q, p), k)); })); }
  if (m.corners) { const set = new Set(m.corners); return m.start.map((o) => moveCorners(o, set, at)); }
  return m.start.map((o) => ({
    ...o,
    at: at(o.at).map((v) => round(v)) as Vec3,
    ...(c.kind === 'turn' ? { turn: turnAbout(o.turn, c.axis, c.deg).map((v) => round(v, 0.001)) as Vec3 } : {}),
    ...(c.kind === 'scale' ? { scale: o.scale.map((v, i) => round(v * c.by[i]!)) as Vec3 } : {}),
  }));
}

/** What the status line says while G, R or S is going on. */
export function modalWords(m: Modal, c: ModalChange): string {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const axis = m.axis !== null ? ` along ${AXES[m.axis]}` : m.along && c.kind === 'move' ? ' along the normal' : '';
  if (c.kind === 'move') return `${m.corners ? 'Move corners' : 'Move'}${axis}: ${c.d.map(r).join(', ')} m${c.lines ? ` · in line with ${[...new Set(c.lines.map((l) => l.name))].join(' and ')}` : ''}`;
  if (c.kind === 'inset') return `Inset: ${m.typed || r(c.t)} m`;
  if (c.kind === 'bevel') return `Bevel: ${r(c.t)} m · ${c.segments} segment${c.segments === 1 ? '' : 's'} (wheel for more)`;
  if (c.kind === 'turn') return `Turn${m.axis === null ? '' : ` about ${AXES[m.axis]}`}: ${m.typed || r(c.deg)}°`;
  return `Scale${axis}: ${r(c.k)}×`;
}
