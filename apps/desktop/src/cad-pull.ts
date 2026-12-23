/**
 * Pulling a face of the chosen CAD shape to size it: which faces can be pulled and where each one's handle stands on
 * screen, how far along its way out the pointer has gone, and the part with that size. The face across from the one
 * pulled stays where it is.
 */
import { copyBoxes, intoShape, isFinish, turnPoint, type Part, type Shape, type Vec3 } from './cad-format';
import { onScreen, type DimId } from './cad-dims';
import { applyExprs, isPlainNumber, resolveParams, setField, type ExprKey } from './cad-params';
import { eyeOf, viewProj, type Camera } from './cad-view';

export type PullId = 'right' | 'left' | 'back' | 'front' | 'top' | 'bottom' | 'side';
export interface Pull {
  id: PullId;
  /** The size it changes, as cad-dims names it. */
  dim: DimId; label: string;
  /** Where it stands on the shape, and the way out of it (unit length), in the part. */
  at: Vec3; out: Vec3;
  value: number;
  /** What one millimeter of pull adds to the size: 2 for a round side, which grows both ways. */
  rate: number;
  key?: ExprKey;
  /** The shape made this size. */
  set: (s: Shape, v: number) => void;
}
export interface DrawnPull extends Pull { x: number; y: number; /** Where its line starts, on the face. */ from: [number, number]; /** The way it goes, on screen, in degrees. */ turn: number }

const LEAST = 0.1, MOST = 1000;
const tidy = (v: number) => Math.round(v * 1e6) / 1e6;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Moves a shape along its own axes, however it is turned. */
function slide(s: Shape, by: Vec3): void {
  const d = turnPoint(by, s.turn);
  s.at = [tidy(s.at[0] + d[0]), tidy(s.at[1] + d[1]), tidy(s.at[2] + d[2])];
}

/** The faces of a shape that can be pulled. `eye` is where the person looks from: a round side is held where it shows best. */
export function pullsOf(s: Shape, eye: Vec3): Pull[] {
  if (isFinish(s)) return [];
  const face = (id: PullId, label: string, dim: DimId, at: Vec3, out: Vec3, value: number, set: Pull['set'], key?: ExprKey, rate = 1): Pull => {
    const p = turnPoint(at, s.turn);
    return { id, label, dim, at: [p[0] + s.at[0], p[1] + s.at[1], p[2] + s.at[2]], out: unit(turnPoint(out, s.turn)), value, rate, set, ...(key ? { key } : {}) };
  };
  /** The two ends of what stands on its base: the top grows up, and the bottom grows down. */
  const ends = (h: number, key: ExprKey | undefined, put: (x: Shape, v: number) => void, x = 0, y = 0): Pull[] => [
    face('top', 'top', key ? 'height' : 'across', [x, y, h], [0, 0, 1], h, put, key),
    face('bottom', 'bottom', key ? 'height' : 'across', [x, y, 0], [0, 0, -1], h, (q, v) => { put(q, v); slide(q, [0, 0, h - v]); }, key),
  ];
  const local = intoShape(s, eye);
  /** Round the side, an eighth of a turn right of the person. */
  const angle = Math.atan2(local[1], local[0]) + (s.op === 'cut' ? Math.PI * 0.75 : Math.PI / 4);
  const way: Vec3 = [Math.cos(angle), Math.sin(angle), 0];
  switch (s.kind) {
    case 'box': {
      const [w, d, h] = s.size ?? [20, 20, 20];
      const along = (i: 0 | 1, sign: 1 | -1): Pull => {
        const was = i ? d : w;
        const out: Vec3 = i ? [0, sign, 0] : [sign, 0, 0];
        return face(i ? (sign > 0 ? 'back' : 'front') : sign > 0 ? 'right' : 'left', i ? (sign > 0 ? 'back' : 'front') : sign > 0 ? 'right side' : 'left side', i ? 'depth' : 'width',
          [(out[0] * w) / 2, (out[1] * d) / 2, h / 2], out, was, (q, v) => { setField(q, i ? 'size.1' : 'size.0', v); const m = (v - was) / 2; slide(q, [out[0] * m, out[1] * m, 0]); }, i ? 'size.1' : 'size.0');
      };
      return [along(0, 1), along(0, -1), along(1, 1), along(1, -1), ...ends(h, 'size.2', (q, v) => setField(q, 'size.2', v))];
    }
    case 'cylinder': {
      const r = s.r ?? 10, h = s.h ?? 20;
      // A cone is held halfway up, and both its ends grow by as much; one that comes to a point keeps the point.
      const pointed = s.r2 !== undefined && s.r2 < 0.001;
      const mid = (r + (s.r2 ?? r)) / 2;
      return [
        face('side', 'side', 'across', [way[0] * mid, way[1] * mid, h / 2], way, 2 * r, (q, v) => { if (s.r2 !== undefined && !pointed) q.r2 = Math.max(0, tidy(s.r2 + (v / 2 - r))); q.r = v / 2; }, undefined, pointed ? 4 : 2),
        ...ends(h, 'h', (q, v) => { q.h = v; }),
      ];
    }
    case 'sphere': return ends(2 * (s.r ?? 10), undefined, (q, v) => { q.r = v / 2; });
    case 'prism': {
      const h = s.h ?? 10;
      const points = s.points ?? [];
      const x = points.length ? points.reduce((n, p) => n + p[0], 0) / points.length : 0, y = points.length ? points.reduce((n, p) => n + p[1], 0) / points.length : 0;
      const put = (q: Shape, v: number) => { q.h = v; };
      // Drawn on a face and going in: only its far end moves, so it stays on the face.
      return s.down ? [face('bottom', 'far end', 'height', [x, y, -h], [0, 0, -1], h, put, 'h')] : ends(h, 'h', put, x, y);
    }
    default: return [];
  }
}

/** How far off the face its handle stands, in pixels. */
const OFF = 22;
/**
 * The handles to draw: on the faces turned to the person, or seen edge on. What cuts is seen from inside, so there it
 * is the walls turned away. A face that points straight at the person cannot be pulled from here and has none.
 */
export function drawPulls(s: Shape, cam: Camera, w: number, h: number, held: PullId | null = null): DrawnPull[] {
  if (w < 1 || h < 1) return [];
  const m = viewProj(cam, w / h);
  const eye = eyeOf(cam);
  const look = unit(minus(eye, cam.target)), inward = s.op === 'cut' ? -1 : 1;
  return pullsOf(s, eye).flatMap((p) => {
    const facing = dot(p.out, unit(minus(eye, p.at))), turned = Math.max(facing * inward, dot(p.out, look) * inward);
    if (p.id !== held && (turned < -0.2 || Math.abs(facing) > 0.95)) return [];
    const from = onScreen(m, w, h, p.at);
    const step = cam.dist * 0.02;
    const to = onScreen(m, w, h, [p.at[0] + p.out[0] * step, p.at[1] + p.out[1] * step, p.at[2] + p.out[2] * step]);
    if (!from || !to) return [];
    const dx = to[0] - from[0], dy = to[1] - from[1], long = Math.hypot(dx, dy) || 1;
    return [{ ...p, from, x: from[0] + (dx / long) * OFF, y: from[1] + (dy / long) * OFF, turn: (Math.atan2(dy, dx) * 180) / Math.PI }];
  });
}

/** How far along the line from `at` going `out` the ray passes nearest it; null when they run side by side. */
export function alongLine(at: Vec3, out: Vec3, o: Vec3, d: Vec3): number | null {
  const b = dot(out, d);
  const den = 1 - b * b;
  if (den < 0.01) return null;
  const r = minus(at, o);
  return (b * dot(d, r) - dot(out, r)) / den;
}

/** The other shapes' ends that a face pulled along one of the part's own axes can come level with. */
export function levelsFor(part: Part, id: string, out: Vec3): { name: string; at: number }[] {
  const axis = out.findIndex((v) => Math.abs(v) > 0.9999);
  if (axis < 0) return [];
  return part.shapes.filter((s) => s.id !== id && !s.hidden && !isFinish(s)).flatMap((s) => copyBoxes(s).flatMap((box) => {
    const on = box.map((c) => c[axis]!);
    return [Math.min(...on), Math.max(...on)].map((v) => ({ name: s.name, at: v }));
  }));
}

/** The size a pull comes to: level with another shape when it is near one, else on the step (whole millimeters). */
export function pulledTo(p: Pull, by: number, step: number, levels: readonly { name: string; at: number }[], near: number): { value: number; level: string | null } {
  const fits = (v: number) => Math.min(MOST, Math.max(LEAST, v));
  const axis = p.out.findIndex((v) => Math.abs(v) > 0.9999);
  if (axis >= 0 && near > 0) {
    const here = p.at[axis]! + by * p.out[axis]!;
    const best = levels.map((l) => ({ ...l, off: Math.abs(l.at - here) })).filter((l) => l.off <= near).sort((a, b) => a.off - b.off)[0];
    if (best) {
      const v = tidy(p.value + (best.at - p.at[axis]!) * p.out[axis]! * p.rate);
      if (v >= LEAST && v <= MOST) return { value: v, level: best.name };
    }
  }
  return { value: tidy(fits(Math.round((p.value + by * p.rate) / step) * step)), level: null };
}

/**
 * The shape in `part` made that size, in place. A size that is one named size alone, itself a plain number, changes
 * the named size, and everything made from it follows; its name comes back.
 */
export function pullTo(part: Part, id: string, p: Pull, value: number): string | null {
  const s = part.shapes.find((x) => x.id === id);
  if (!s) return null;
  p.set(s, value);
  const sum = p.key && s.exprs?.[p.key]?.trim().replace(/^=\s*/, '');
  const named = sum ? part.params?.find((x) => x.name === sum) : undefined;
  if (!named || !isPlainNumber(named.expr) || resolveParams(part.params ?? []).problems[named.name]) return null;
  named.expr = String(value);
  applyExprs(part.shapes, part.params!);
  return named.name;
}

/** The box round a shape and its copies, along the part's own axes. */
function boundsOf(s: Shape): { min: Vec3; max: Vec3 } {
  const all = copyBoxes(s).flat();
  const of = (pick: (...v: number[]) => number) => [0, 1, 2].map((i) => all.reduce((n, p) => pick(n, p[i]!), all[0]![i]!)) as Vec3;
  return { min: of(Math.min), max: of(Math.max) };
}
const upright = (s: Shape) => !s.turn?.[0] && !s.turn?.[1];
/**
 * A hole that went right through a shape still does once the shape is taller, in place. Only one standing straight,
 * not changed itself, and not made from a named size.
 */
export function keepThrough(before: Part, after: Part): void {
  const was = new Map(before.shapes.map((s) => [s.id, s]));
  const E = 1e-6;
  after.shapes.forEach((s, i) => {
    const old = was.get(s.id);
    if (!old || s.op === 'cut' || isFinish(s)) return;
    const a = boundsOf(old), b = boundsOf(s);
    if (b.min[2] > a.min[2] - E && b.max[2] < a.max[2] + E) return;
    // Lifted or lowered as it was, it is not taller.
    if (Math.abs(b.max[2] - b.min[2] - (a.max[2] - a.min[2])) < E) return;
    for (const cut of after.shapes.slice(i + 1)) {
      const same = was.get(cut.id);
      const key = cut.kind === 'box' ? 'size.2' : 'h';
      if (!same || cut.in !== s.in || cut.op !== 'cut' || !['box', 'cylinder', 'prism'].includes(cut.kind) || !upright(cut) || cut.down || cut.repeat?.step[2] || cut.exprs?.[key] || cut.exprs?.['at.2']) continue;
      // A cone would lean another way if it were longer.
      if (cut.kind === 'cylinder' && cut.r2 !== undefined && cut.r2 !== cut.r) continue;
      const c = boundsOf(same), now = boundsOf(cut);
      if (Math.abs(now.min[2] - c.min[2]) > E || Math.abs(now.max[2] - c.max[2]) > E) continue;
      if (c.min[2] > a.min[2] + E || c.max[2] < a.max[2] - E) continue;
      if (c.max[0] <= a.min[0] || c.min[0] >= a.max[0] || c.max[1] <= a.min[1] || c.min[1] >= a.max[1]) continue;
      const lo = Math.min(c.min[2], b.min[2]), hi = Math.max(c.max[2], b.max[2]);
      setField(cut, key, tidy(hi - lo));
      cut.at = [cut.at[0], cut.at[1], tidy(cut.at[2] + lo - c.min[2])];
    }
  });
}
