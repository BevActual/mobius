/**
 * Paint's perspective guides (docs/design/paint.md, round 6): one, two or three vanishing points the person drags
 * where they want, drawn as faint lines fanning out of each, and strokes that snap to them. A stroke picks the guide
 * nearest its first few pixels of movement and keeps to it, so a line drawn towards a vanishing point stays exactly
 * on its way there, as with a ruler. Points are kept as fractions of the picture, so they suit any picture.
 */
export type PerspectiveKind = 'off' | 'one' | 'two' | 'three';

export interface Perspective {
  kind: PerspectiveKind;
  /** Vanishing points as fractions of the picture's width and height (they may lie past its edges). */
  points: readonly { x: number; y: number }[];
  /** Strokes keep to the nearest guide. */
  snap: boolean;
}

export const PERSPECTIVES: readonly { value: PerspectiveKind; label: string }[] = [
  { value: 'off', label: 'No perspective' },
  { value: 'one', label: '1-point perspective' },
  { value: 'two', label: '2-point perspective' },
  { value: 'three', label: '3-point perspective' },
];

/** Short words for the toolbar. */
export const PERSPECTIVE_WORDS: Record<PerspectiveKind, string> = { off: '', one: '1-point', two: '2-point', three: '3-point' };

/** Where each kind's points start: on a horizon a little above the middle, the third below. */
const START: Record<PerspectiveKind, { x: number; y: number }[]> = {
  off: [],
  one: [{ x: 0.5, y: 0.42 }],
  two: [{ x: 0.08, y: 0.42 }, { x: 0.92, y: 0.42 }],
  three: [{ x: 0.08, y: 0.3 }, { x: 0.92, y: 0.3 }, { x: 0.5, y: 0.95 }],
};

export const PERSPECTIVE_OFF: Perspective = { kind: 'off', points: [], snap: true };

/** A kind's starting points, keeping those already placed where it has room for them. */
export function withKind(p: Perspective, kind: PerspectiveKind): Perspective {
  const start = START[kind];
  return { ...p, kind, points: start.map((s, i) => p.points[i] ?? s) };
}

/** Read back from storage, with anything odd put right. */
export function readPerspective(raw: unknown): Perspective {
  if (!raw || typeof raw !== 'object') return PERSPECTIVE_OFF;
  const r = raw as Partial<Perspective>;
  const kind = PERSPECTIVES.some((k) => k.value === r.kind) ? r.kind! : 'off';
  const given = Array.isArray(r.points) ? r.points.filter((q) => q && Number.isFinite(q.x) && Number.isFinite(q.y)).map((q) => ({ x: Math.max(-2, Math.min(3, q.x)), y: Math.max(-2, Math.min(3, q.y)) })) : [];
  return withKind({ kind, points: given, snap: r.snap !== false }, kind);
}

/** The points in the picture's pixels. */
export function pointsIn(p: Perspective, w: number, h: number): { x: number; y: number }[] {
  return p.kind === 'off' ? [] : p.points.map((q) => ({ x: q.x * w, y: q.y * h }));
}

/** How many lines fan out of each point. */
const RAYS = 24;

/** The guide lines to show, in the picture's pixels: [x1, y1, x2, y2]; the horizon first when there is one. */
export function perspectiveGuides(p: Perspective, w: number, h: number): [number, number, number, number][] {
  const pts = pointsIn(p, w, h);
  if (pts.length === 0) return [];
  const reach = Math.hypot(w, h) * 4;
  const out: [number, number, number, number][] = [];
  // The horizon: through the first point, or the first two.
  const [a, b] = pts;
  if (a) {
    const angle = b && p.kind !== 'one' ? Math.atan2(b.y - a.y, b.x - a.x) : 0;
    out.push([a.x - Math.cos(angle) * reach, a.y - Math.sin(angle) * reach, a.x + Math.cos(angle) * reach, a.y + Math.sin(angle) * reach]);
  }
  for (const q of pts) {
    for (let k = 0; k < RAYS; k++) {
      const t = (2 * Math.PI * k) / RAYS;
      out.push([q.x, q.y, q.x + Math.cos(t) * reach, q.y + Math.sin(t) * reach]);
    }
  }
  return out;
}

/** A way a stroke can go: towards a point, or straight across or up (in 1-point and 2-point perspective). */
export type Guide = { kind: 'point'; x: number; y: number } | { kind: 'dir'; dx: number; dy: number };

/** The ways a stroke may keep to. */
export function guidesOf(p: Perspective, w: number, h: number): Guide[] {
  const out: Guide[] = pointsIn(p, w, h).map((q) => ({ kind: 'point' as const, ...q }));
  if (p.kind === 'one') out.push({ kind: 'dir', dx: 1, dy: 0 }, { kind: 'dir', dx: 0, dy: 1 });
  if (p.kind === 'two') out.push({ kind: 'dir', dx: 0, dy: 1 });
  return out;
}

/** A guide's direction from where a stroke starts, as a unit vector; null at the point itself. */
function directionAt(g: Guide, from: { x: number; y: number }): { dx: number; dy: number } | null {
  if (g.kind === 'dir') return { dx: g.dx, dy: g.dy };
  const dx = g.x - from.x, dy = g.y - from.y, n = Math.hypot(dx, dy);
  return n < 1e-6 ? null : { dx: dx / n, dy: dy / n };
}

/** The guide nearest the way a stroke has gone from `from` to `to` (either way along it). */
export function nearestGuide(guides: readonly Guide[], from: { x: number; y: number }, to: { x: number; y: number }): Guide | null {
  const mx = to.x - from.x, my = to.y - from.y, m = Math.hypot(mx, my);
  if (m < 1e-6) return null;
  let best: Guide | null = null;
  let bestCos = -1;
  for (const g of guides) {
    const d = directionAt(g, from);
    if (!d) continue;
    const cos = Math.abs((d.dx * mx + d.dy * my) / m);
    if (cos > bestCos) { bestCos = cos; best = g; }
  }
  return best;
}

/** `to` moved on to the guide's line through `from`. */
export function onGuide(g: Guide, from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number } {
  const d = directionAt(g, from);
  if (!d) return to;
  const t = (to.x - from.x) * d.dx + (to.y - from.y) * d.dy;
  return { x: from.x + d.dx * t, y: from.y + d.dy * t };
}

/** How far, in screen pixels, a stroke moves before it picks its guide. */
export const PICK_AFTER = 8;
