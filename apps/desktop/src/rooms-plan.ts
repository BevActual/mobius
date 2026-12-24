/**
 * What Rooms works out from a home's walls (rooms-format.ts): where walls meet, the rooms they close round and their
 * floor areas, each wall's outline on the plan, doors and windows drawn in their walls, and the home in 3D as a Scene
 * (walls with holes where the openings are, floors, glass and door leaves), so the same renderer, glTF and "Open in
 * Scene" all work from one place. Plan coordinates are metres, x right and y up the page; `Y` in SVG is -y.
 */
import { FLOOR_DEFAULT, wallLength, type Home, type Opening, type RoomLabel, type Vec2, type Wall, usualUnits, type RoomsUnits } from './rooms-format';
import { floorSurface, surfaceRef } from './rooms-surfaces';
import { modelOf, type Stuff } from './rooms-models';
import { DEFAULT_MATERIAL, type Material, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { FURNITURE, planParts, toneColour, type FurnitureKind, type Piece } from './rooms-furniture';

/** Walls closer than this (a millimetre) meet. */
export const EPS = 1e-3;
/** The smallest floor counted as a room, square metres. */
export const LEAST_ROOM = 0.1;
/** The floor's own thickness, under the level. */
export const FLOOR_DEPTH = 0.1;

const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Vec2, k: number): Vec2 => [a[0] * k, a[1] * k];
const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A wall's own frame: its start, the way along it, the way to its left, and its length. */
export function frameOf(w: Pick<Wall, 'a' | 'b'>): { o: Vec2; d: Vec2; n: Vec2; len: number } {
  const len = wallLength(w) || 1;
  const d: Vec2 = [(w.b[0] - w.a[0]) / len, (w.b[1] - w.a[1]) / len];
  return { o: w.a, d, n: [-d[1], d[0]], len };
}
/** The point `s` along a wall and `t` to its left. */
export const along = (f: ReturnType<typeof frameOf>, s: number, t = 0): Vec2 => [f.o[0] + f.d[0] * s + f.n[0] * t, f.o[1] + f.d[1] * s + f.n[1] * t];

/** How far `p` is from the segment a-b, and where along it (0 to 1) the nearest point is. */
export function nearOnSegment(p: Vec2, a: Vec2, b: Vec2): { d: number; t: number } {
  const ab = sub(b, a), l2 = dot(ab, ab);
  const t = l2 ? Math.min(1, Math.max(0, dot(sub(p, a), ab) / l2)) : 0;
  return { d: dist(p, add(a, mul(ab, t))), t };
}

/** Signed area: more than 0 when the corners go round anticlockwise. */
export function signedArea(poly: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) s += cross(poly[i]!, poly[(i + 1) % poly.length]!);
  return s / 2;
}

export function inside(p: Vec2, poly: readonly Vec2[]): boolean {
  let yes = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!, b = poly[j]!;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) yes = !yes;
  }
  return yes;
}

/** Triangles (corner numbers) covering an anticlockwise polygon without holes, by cutting off ears. */
export function earClip(poly: readonly Vec2[]): number[] {
  const left = poly.map((_, i) => i);
  const out: number[] = [];
  const isEar = (k: number) => {
    const n = left.length;
    const ia = left[(k + n - 1) % n]!, ib = left[k]!, ic = left[(k + 1) % n]!;
    const a = poly[ia]!, b = poly[ib]!, c = poly[ic]!;
    if (cross(sub(b, a), sub(c, b)) <= 1e-12) return false;
    for (const j of left) {
      if (j === ia || j === ib || j === ic) continue;
      const p = poly[j]!;
      if (cross(sub(b, a), sub(p, a)) >= 0 && cross(sub(c, b), sub(p, b)) >= 0 && cross(sub(a, c), sub(p, c)) >= 0) return false;
    }
    return true;
  };
  let guard = poly.length * poly.length + 10;
  while (left.length > 3 && guard-- > 0) {
    let cut = -1;
    for (let k = 0; k < left.length; k++) if (isEar(k)) { cut = k; break; }
    if (cut < 0) cut = 0; // not quite simple: cut anyway rather than stop
    const n = left.length;
    out.push(left[(cut + n - 1) % n]!, left[cut]!, left[(cut + 1) % n]!);
    left.splice(cut, 1);
  }
  if (left.length === 3) out.push(left[0]!, left[1]!, left[2]!);
  return out;
}

// ---- Where walls meet ----

export interface Segment { a: number; b: number; wall: string }
/** Walls' middle lines cut wherever they meet or cross: points (`nodes`) and the pieces between them. */
export interface Graph { nodes: Vec2[]; segments: Segment[] }

export function graphOf(walls: readonly Wall[]): Graph {
  const cuts = walls.map(() => [0, 1]);
  for (let i = 0; i < walls.length; i++) {
    const wi = walls[i]!, di = sub(wi.b, wi.a), li = wallLength(wi);
    for (let j = i + 1; j < walls.length; j++) {
      const wj = walls[j]!, dj = sub(wj.b, wj.a), lj = wallLength(wj);
      const den = cross(di, dj);
      if (Math.abs(den) < 1e-9 * li * lj) {
        // Side by side: where one's ends lie on the other.
        for (const [p, onto, list] of [[wj.a, wi, cuts[i]!], [wj.b, wi, cuts[i]!], [wi.a, wj, cuts[j]!], [wi.b, wj, cuts[j]!]] as const) {
          const near = nearOnSegment(p, onto.a, onto.b);
          if (near.d < EPS) list.push(near.t);
        }
        continue;
      }
      const w = sub(wj.a, wi.a);
      const t = cross(w, dj) / den, u = cross(w, di) / den;
      const ei = EPS / li, ej = EPS / lj;
      if (t >= -ei && t <= 1 + ei && u >= -ej && u <= 1 + ej) {
        cuts[i]!.push(Math.min(1, Math.max(0, t)));
        cuts[j]!.push(Math.min(1, Math.max(0, u)));
      }
    }
  }
  const nodes: Vec2[] = [];
  const grid = new Map<string, number[]>();
  const nodeAt = (p: Vec2): number => {
    const gx = Math.round(p[0] / EPS), gy = Math.round(p[1] / EPS);
    for (let x = gx - 1; x <= gx + 1; x++) for (let y = gy - 1; y <= gy + 1; y++) {
      for (const k of grid.get(`${x},${y}`) ?? []) if (dist(nodes[k]!, p) < EPS) return k;
    }
    nodes.push(p);
    const key = `${gx},${gy}`;
    grid.set(key, [...(grid.get(key) ?? []), nodes.length - 1]);
    return nodes.length - 1;
  };
  const segments: Segment[] = [];
  const seen = new Set<string>();
  walls.forEach((w, i) => {
    const ts = [...new Set(cuts[i]!.map((t) => Math.round(t * 1e9) / 1e9))].sort((x, y) => x - y);
    const ids = ts.map((t) => nodeAt(add(w.a, mul(sub(w.b, w.a), t))));
    for (let k = 0; k + 1 < ids.length; k++) {
      const a = ids[k]!, b = ids[k + 1]!;
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (a === b || seen.has(key)) continue;
      seen.add(key);
      segments.push({ a, b, wall: w.id });
    }
  });
  return { nodes, segments };
}

// ---- Rooms ----

export interface Room {
  /** Round the walls' middle lines, anticlockwise. */
  outline: Vec2[];
  /** Round the walls' inner faces: the floor. */
  floor: Vec2[];
  /** The floor's area, square metres. */
  area: number;
  /** The walls round it. */
  walls: string[];
  /** Its name and floor, when it has been named. */
  label?: RoomLabel;
  /** Where its name is written. */
  at: Vec2;
}

/** The rooms the walls of a level close round, largest first; each named by the label that falls inside it. */
export function roomsOf(home: Home, level: string): Room[] {
  const walls = home.walls.filter((w) => w.level === level);
  const thick = new Map(walls.map((w) => [w.id, w.thickness]));
  const g = graphOf(walls);
  // Walls that end in the open close nothing: take them away, again and again.
  let segs = g.segments.slice();
  for (;;) {
    const degree = new Map<number, number>();
    for (const s of segs) { degree.set(s.a, (degree.get(s.a) ?? 0) + 1); degree.set(s.b, (degree.get(s.b) ?? 0) + 1); }
    const kept = segs.filter((s) => degree.get(s.a)! > 1 && degree.get(s.b)! > 1);
    if (kept.length === segs.length) break;
    segs = kept;
  }
  // Half-edges 2s (a to b) and 2s+1 (b to a); each node's going-out half-edges by angle.
  const from = (h: number) => (h % 2 ? segs[h >> 1]!.b : segs[h >> 1]!.a);
  const to = (h: number) => (h % 2 ? segs[h >> 1]!.a : segs[h >> 1]!.b);
  const out = new Map<number, number[]>();
  for (let h = 0; h < segs.length * 2; h++) out.set(from(h), [...(out.get(from(h)) ?? []), h]);
  const angle = (h: number) => { const d = sub(g.nodes[to(h)]!, g.nodes[from(h)]!); return Math.atan2(d[1], d[0]); };
  for (const list of out.values()) list.sort((x, y) => angle(x) - angle(y));
  // The next half-edge round a face keeps the face on its left: the one just clockwise of the way back.
  const next = (h: number) => {
    const list = out.get(to(h))!;
    const back = list.indexOf(h ^ 1);
    return list[(back - 1 + list.length) % list.length]!;
  };
  const used = new Set<number>();
  const rooms: Room[] = [];
  for (let start = 0; start < segs.length * 2; start++) {
    if (used.has(start)) continue;
    const loop: number[] = [];
    for (let h = start, guard = 0; !used.has(h) && guard < segs.length * 2 + 1; h = next(h), guard++) { used.add(h); loop.push(h); }
    const outline = loop.map((h) => g.nodes[from(h)]!);
    if (outline.length < 3 || signedArea(outline) <= 1e-6) continue;
    const half = loop.map((h) => (thick.get(segs[h >> 1]!.wall) ?? 0) / 2);
    const floor = offsetInward(outline, half);
    const area = signedArea(floor);
    if (area < LEAST_ROOM) continue;
    rooms.push({ outline, floor, area, walls: [...new Set(loop.map((h) => segs[h >> 1]!.wall))], at: pointInside(floor) });
  }
  rooms.sort((x, y) => y.area - x.area);
  // A label names the smallest room it falls in.
  for (const label of home.rooms.filter((r) => r.level === level)) {
    const hit = rooms.filter((r) => !r.label && inside(label.at, r.outline)).sort((x, y) => x.area - y.area)[0];
    if (hit) { hit.label = label; hit.at = label.at; }
  }
  return rooms;
}

/** Each side of an anticlockwise polygon moved in (to its left) by its own distance, corners where the moved sides meet. */
export function offsetInward(poly: readonly Vec2[], by: readonly number[]): Vec2[] {
  const n = poly.length;
  const lines = poly.map((p, i) => {
    const q = poly[(i + 1) % n]!;
    const len = dist(p, q) || 1;
    const d: Vec2 = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
    const left: Vec2 = [-d[1], d[0]];
    return { p: add(p, mul(left, by[i]!)), d };
  });
  return poly.map((p, i) => {
    const l0 = lines[(i - 1 + n) % n]!, l1 = lines[i]!;
    const den = cross(l0.d, l1.d);
    if (Math.abs(den) < 1e-9) return l1.p; // straight on: the side's own start, moved in
    const t = cross(sub(l1.p, l0.p), l1.d) / den;
    return add(l0.p, mul(l0.d, t));
  });
}

/** A point well inside a polygon, for its name: its middle when that is inside, else the middle of its biggest triangle. */
export function pointInside(poly: readonly Vec2[]): Vec2 {
  const a = signedArea(poly);
  let cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!, c = cross(p, q);
    cx += (p[0] + q[0]) * c; cy += (p[1] + q[1]) * c;
  }
  const mid: Vec2 = a ? [cx / (6 * a), cy / (6 * a)] : poly[0] ?? [0, 0];
  if (inside(mid, poly)) return mid;
  const tris = earClip(poly);
  let best: Vec2 = mid, most = -1;
  for (let k = 0; k < tris.length; k += 3) {
    const p = poly[tris[k]!]!, q = poly[tris[k + 1]!]!, r = poly[tris[k + 2]!]!;
    const area = Math.abs(cross(sub(q, p), sub(r, p)));
    if (area > most) { most = area; best = [(p[0] + q[0] + r[0]) / 3, (p[1] + q[1] + r[1]) / 3]; }
  }
  return best;
}

// ---- Walls on the plan ----

/** How far each end of a wall reaches past its end point, to meet the faces of the walls it joins (half their thickness). */
export function reachOf(home: Home, w: Wall): [number, number] {
  const others = home.walls.filter((o) => o.level === w.level && o.id !== w.id);
  const at = (p: Vec2) => others.reduce((most, o) => (nearOnSegment(p, o.a, o.b).d < EPS ? Math.max(most, o.thickness / 2) : most), 0);
  return [at(w.a), at(w.b)];
}

/** A wall's outline on the plan: four corners, with its ends reaching into the walls it joins. */
export function wallOutline(home: Home, w: Wall): Vec2[] {
  const f = frameOf(w), [r0, r1] = reachOf(home, w), h = w.thickness / 2;
  return [along(f, -r0, -h), along(f, f.len + r1, -h), along(f, f.len + r1, h), along(f, -r0, h)];
}

/** Where an opening's sides are along its wall. */
export const spanOf = (o: Pick<Opening, 'at' | 'width'>): [number, number] => [o.at - o.width / 2, o.at + o.width / 2];

/** What a door or window looks like on the plan: the gap it leaves, and lines (a door's leaf and swing, a window's panes). */
export interface OpeningMarks { gap: Vec2[]; lines: Vec2[][]; arc?: { centre: Vec2; from: Vec2; to: Vec2; r: number; sweep: 0 | 1 } }
export function openingMarks(w: Wall, o: Opening): OpeningMarks {
  const f = frameOf(w), h = w.thickness / 2;
  const [s0, s1] = spanOf(o);
  const gap = [along(f, s0, -h), along(f, s1, -h), along(f, s1, h), along(f, s0, h)];
  if (o.kind === 'window') {
    const k = h / 3;
    return { gap, lines: [[along(f, s0, -h), along(f, s1, -h)], [along(f, s0, -k), along(f, s1, -k)], [along(f, s0, k), along(f, s1, k)], [along(f, s0, h), along(f, s1, h)]] };
  }
  const { hinge, leafEnd, closed, side, way } = doorOf(f, h, o);
  // The swing goes a quarter turn from the open leaf to where the door shuts: clockwise on the page (SVG's sweep 1)
  // when the side it opens to and the way it shuts agree.
  const sweep: 0 | 1 = side * way > 0 ? 1 : 0;
  return { gap, lines: [[hinge, leafEnd]], arc: { centre: hinge, from: leafEnd, to: closed, r: o.width, sweep } };
}
/** A door standing open square to its wall: the hinge, the leaf's far edge, where that edge is when shut, and which side (1 left, -1 right). */
function doorOf(f: ReturnType<typeof frameOf>, h: number, o: Opening) {
  const side = o.swing === 1 || o.swing === 3 ? -1 : 1;
  const atEnd = o.swing === 2 || o.swing === 3;
  const [s0, s1] = spanOf(o);
  const hs = atEnd ? s1 : s0, shut = atEnd ? s0 : s1;
  const hinge = along(f, hs, side * h);
  return { hinge, leafEnd: along(f, hs, side * (h + o.width)), closed: along(f, shut, side * h), side, hs, way: atEnd ? -1 : 1 };
}

/** SVG path data for a polygon in plan metres (y flipped for the page). */
export const pathOf = (poly: readonly Vec2[], close = true) => poly.map((p, i) => `${i ? 'L' : 'M'}${r4(p[0])} ${r4(-p[1])}`).join('') + (close ? 'Z' : '');
export const arcPath = (a: NonNullable<OpeningMarks['arc']>) => `M${r4(a.from[0])} ${r4(-a.from[1])}A${r4(a.r)} ${r4(a.r)} 0 0 ${a.sweep} ${r4(a.to[0])} ${r4(-a.to[1])}`;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

export type { RoomsUnits };
export const ROOMS_UNITS_KEY = 'mobius.rooms.units';
export const FOOT = 0.3048;
let shownUnits: RoomsUnits = 'metric';
/** The units lengths and areas are shown in, as Settings > Rooms or the Rooms menu chose. */
export const roomsUnits = (): RoomsUnits => shownUnits;
export function setRoomsUnits(u: RoomsUnits): void { shownUnits = u; }
export function readRoomsUnits(): RoomsUnits {
  try { const u = window.localStorage.getItem(ROOMS_UNITS_KEY); return u === 'imperial' || u === 'metric' ? u : usualUnits(); } catch { return usualUnits(); }
}
/** "12.3 m²", or "132 ft²" */
export const areaWords = (a: number, units: RoomsUnits = shownUnits) => {
  if (units === 'imperial') return `${Math.round(a / (FOOT * FOOT))} ft²`;
  return `${a >= 100 ? Math.round(a) : (Math.round(a * 10) / 10).toFixed(1)} m²`;
};
/** "3.45 m", or "11′ 4″" (to the nearest inch) */
export const lengthWords = (l: number, units: RoomsUnits = shownUnits) => {
  if (units === 'metric') return `${(Math.round(l * 100) / 100).toFixed(2)} m`;
  const inches = Math.round(l / FOOT * 12);
  const ft = Math.floor(inches / 12), inch = inches % 12;
  return ft === 0 ? `${inch}″` : `${ft}′ ${inch}″`;
};

/** The plan's bounds, in metres, over every wall of the level (a little room round them). */
export function boundsOf(home: Home, level: string): { min: Vec2; max: Vec2 } {
  const pts = home.walls.filter((w) => w.level === level).flatMap((w) => [w.a, w.b]);
  if (!pts.length) return { min: [-1, -1], max: [7, 5] };
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { min: [Math.min(...xs) - 1, Math.min(...ys) - 1], max: [Math.max(...xs) + 1, Math.max(...ys) + 1] };
}

/** The level's plan as an SVG file, 1:50 (a metre is 20 mm on paper): walls, openings, rooms with names and areas, wall lengths. */
export function planSvg(home: Home, level: string): string {
  const { min, max } = boundsOf(home, level);
  const w = max[0] - min[0], h = max[1] - min[1];
  const walls = home.walls.filter((x) => x.level === level);
  const byId = new Map(walls.map((x) => [x.id, x]));
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const parts: string[] = [];
  for (const r of roomsOf(home, level)) parts.push(`<path d="${pathOf(r.floor)}" fill="${r.label?.floor ?? FLOOR_DEFAULT}" fill-opacity="0.35" stroke="none"/>`);
  for (const x of walls) parts.push(`<path d="${pathOf(wallOutline(home, x))}" fill="#2b2b2b" stroke="none"/>`);
  for (const o of home.openings) {
    const x = byId.get(o.wall);
    if (!x) continue;
    const m = openingMarks(x, o);
    parts.push(`<path d="${pathOf(m.gap)}" fill="#ffffff" stroke="none"/>`);
    for (const l of m.lines) parts.push(`<path d="${pathOf(l, false)}" fill="none" stroke="#2b2b2b" stroke-width="0.02"/>`);
    if (m.arc) parts.push(`<path d="${arcPath(m.arc)}" fill="none" stroke="#2b2b2b" stroke-width="0.01" stroke-dasharray="0.05 0.04"/>`);
  }
  for (const p of home.furniture.filter((f) => f.level === level)) {
    for (const part of planParts(p)) parts.push(`<path d="${pathOf(part.outline)}" fill="${part.tone === 'glass' ? 'none' : toneColour(p, part.tone)}" stroke="#2b2b2b" stroke-width="0.01"/>`);
  }
  for (const r of roomsOf(home, level)) {
    parts.push(`<text x="${r4(r.at[0])}" y="${r4(-r.at[1])}" font-size="0.3" text-anchor="middle" fill="#2b2b2b" stroke="none" font-family="Inter, sans-serif">${esc(r.label?.name ?? 'Room')}</text>`);
    parts.push(`<text x="${r4(r.at[0])}" y="${r4(-r.at[1] + 0.35)}" font-size="0.22" text-anchor="middle" fill="#555" stroke="none" font-family="Inter, sans-serif">${areaWords(r.area)}</text>`);
  }
  const rooms = roomsOf(home, level);
  for (const x of walls) {
    const d = lengthMark(x, rooms);
    if (d.inner) continue;
    parts.push(`<text x="${r4(d.at[0])}" y="${r4(-d.at[1])}" font-size="0.18" text-anchor="middle" fill="#555" stroke="none" font-family="Inter, sans-serif" transform="rotate(${r4(d.deg)} ${r4(d.at[0])} ${r4(-d.at[1])})">${lengthWords(wallLength(x))}</text>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${r4(w * 20)}mm" height="${r4(h * 20)}mm" viewBox="${r4(min[0])} ${r4(-max[1])} ${r4(w)} ${r4(h)}">\n<rect x="${r4(min[0])}" y="${r4(-max[1])}" width="${r4(w)}" height="${r4(h)}" fill="#ffffff"/>\n${parts.join('\n')}\n</svg>\n`;
}

/**
 * Where a wall's length is written: beside its middle on the side away from the rooms (outside the home), turned to
 * read upright. `inner` is a wall with rooms on both sides, whose length the plan shows only when it is chosen.
 */
export function lengthMark(w: Wall, rooms: readonly Pick<Room, 'outline'>[] = []): { at: Vec2; deg: number; inner: boolean } {
  const f = frameOf(w);
  const off = w.thickness / 2 + 0.22;
  const inRoom = (p: Vec2) => rooms.some((r) => inside(p, r.outline));
  const right = inRoom(along(f, f.len / 2, -off)), left = inRoom(along(f, f.len / 2, off));
  const side = right && !left ? 1 : -1;
  const at = along(f, f.len / 2, side * off);
  let deg = (-Math.atan2(f.d[1], f.d[0]) * 180) / Math.PI;
  if (deg >= 90) deg -= 180;
  if (deg < -90) deg += 180;
  return { at, deg, inner: left && right };
}

// ---- The home in 3D ----

const WALL_MATERIAL: Material = { colour: '#ece8e1', metal: 0, rough: 0.9 };
const WALL_TOP_MATERIAL: Material = { colour: '#5d564f', metal: 0, rough: 0.9 };
// Partly a pale pane of its own: seen from above there is only ground behind it, and clear glass would look black.
const GLASS: Material = { colour: '#d3e6ef', metal: 0, rough: 0.08, glass: 0.62 };
const DOOR_MATERIAL: Material = { colour: '#b08c62', metal: 0, rough: 0.5, texture: surfaceRef('grain') };
const TRIM_MATERIAL: Material = { colour: '#f7f5f0', metal: 0, rough: 0.45 };
const HANDLE_MATERIAL: Material = { colour: '#c4ab7c', metal: 1, rough: 0.28 };

/** Mesh corners and triangles, built up box by box. */
class MeshOut {
  positions: number[] = [];
  indices: number[] = [];
  /** A box in a frame (u along, v to the left, w up, from `o`): u0-u1, v0-v1, z0-z1; its faces face out. */
  box(o: Vec2, d: Vec2, u: [number, number], v: [number, number], z: [number, number]) {
    if (u[1] - u[0] < 1e-6 || v[1] - v[0] < 1e-6 || z[1] - z[0] < 1e-6) return;
    const n: Vec2 = [-d[1], d[0]];
    const base = this.positions.length / 3;
    for (let k = 0; k < 2; k++) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const s = u[i]!, t = v[j]!;
      this.positions.push(o[0] + d[0] * s + n[0] * t, o[1] + d[1] * s + n[1] * t, z[k]!);
    }
    for (const q of BOX_QUADS) this.indices.push(base + q[0], base + q[1], base + q[2], base + q[0], base + q[2], base + q[3]);
  }
  /** A flat slab over an anticlockwise polygon, from z0 to z1. */
  slab(poly: readonly Vec2[], z0: number, z1: number) {
    const n = poly.length, base = this.positions.length / 3;
    for (const p of poly) this.positions.push(p[0], p[1], z1);
    for (const p of poly) this.positions.push(p[0], p[1], z0);
    const tris = earClip(poly);
    for (let k = 0; k < tris.length; k += 3) {
      this.indices.push(base + tris[k]!, base + tris[k + 1]!, base + tris[k + 2]!);
      this.indices.push(base + n + tris[k]!, base + n + tris[k + 2]!, base + n + tris[k + 1]!);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.indices.push(base + n + i, base + n + j, base + j, base + n + i, base + j, base + i);
    }
  }
  get empty() { return this.indices.length === 0; }
}
/** A box's six faces as corner numbers (i + 2j + 4k for u, v, z), each anticlockwise seen from outside. */
const BOX_QUADS: [number, number, number, number][] = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];

/** A wall's solid pieces round its openings, as spans along it and heights: full height between, below sills and above heads. */
export function wallPieces(len: number, reach: [number, number], height: number, openings: readonly Opening[]): { u: [number, number]; z: [number, number] }[] {
  const out: { u: [number, number]; z: [number, number] }[] = [];
  let at = -reach[0];
  for (const o of [...openings].sort((x, y) => x.at - y.at)) {
    const [s0, s1] = spanOf(o);
    const a = Math.max(at, s0), b = Math.min(len + reach[1], s1);
    if (b <= a) continue;
    if (a > at) out.push({ u: [at, a], z: [0, height] });
    const bottom = Math.min(height, o.sill), top = Math.min(height, o.sill + o.height);
    if (bottom > 0) out.push({ u: [a, b], z: [0, bottom] });
    if (top < height) out.push({ u: [a, b], z: [top, height] });
    at = b;
  }
  if (len + reach[1] > at) out.push({ u: [at, len + reach[1]], z: [0, height] });
  return out;
}

const objectOf = (id: string, name: string, m: Pick<MeshOut, 'positions' | 'indices'>, material: Material): SceneObject => ({
  id, name, kind: 'mesh', at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1], material: { ...material }, mesh: { positions: m.positions.map((v) => Math.round(v * 1e4) / 1e4), indices: m.indices },
});

/** Blender's camera turn (degrees, XYZ) that looks from `eye` towards `target`. */
export function lookTurn(eye: Vec3, target: Vec3): Vec3 {
  const l: Vec3 = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
  const len = Math.hypot(...l) || 1;
  const x = (Math.acos(Math.max(-1, Math.min(1, -l[2] / len))) * 180) / Math.PI;
  const z = (Math.atan2(-l[0], l[1]) * 180) / Math.PI;
  return [Math.round(x * 100) / 100, 0, Math.round(z * 100) / 100];
}

/** How each part of a piece looks in 3D. Wood has its grain, cloth its weave. */
function stuffOf(p: Piece, s: Stuff): Material {
  const own = toneColour(p), wooden = /^(#a0784f|#6f4e37|#8c5a4a|#5b5149)$/i.test(own), cloth = p.kind === 'sofa' || p.kind === 'armchair' || p.kind === 'rug';
  const of = (colour: string, rough: number, more: Partial<Material> = {}): Material => ({ ...DEFAULT_MATERIAL, colour, rough, ...more });
  switch (s) {
    case 'main': return cloth ? of(own, 0.95, { texture: surfaceRef(p.kind === 'rug' ? 'pile' : 'weave') }) : wooden ? of(own, 0.5, { texture: surfaceRef('grain') }) : of(own, 0.35);
    case 'soft': return of(toneColour(p, 'soft'), 0.95, { texture: surfaceRef(p.kind === 'rug' ? 'pile' : 'weave') });
    case 'accent': return of('#b9694a', 0.9, { texture: surfaceRef('weave') });
    case 'dark': return of('#26262a', 0.35);
    case 'white': return of('#f4f2ed', p.kind === 'counter' || p.kind === 'island' ? 0.2 : p.kind.endsWith('bed') ? 0.9 : 0.3, p.kind === 'counter' || p.kind === 'island' ? { texture: surfaceRef('stone') } : {});
    case 'glass': return GLASS;
    case 'metal': return of('#c4ab7c', 0.28, { metal: 1 });
    case 'leaf': return of(p.kind === 'plant' ? own : '#5d7a4f', 0.45);
    case 'pot': return of('#cdbca6', 0.7);
    case 'glow': return of('#ffdcae', 0.8, { emit: 5 });
    case 'art': return of('#ffffff', 0.6, { texture: surfaceRef('art') });
  }
}
/** Where a lamp's light comes from, over its floor, and its strength in watts; none for what is not a lamp. */
const LAMP: Partial<Record<FurnitureKind, (h: number) => { z: number; power: number }>> = {
  'floor-lamp': (h) => ({ z: h + 0.12, power: 55 }), pendant: (h) => ({ z: h - 0.06, power: 60 }), nightstand: (h) => ({ z: h + 0.45, power: 14 }),
};

/**
 * Walls to cut down so the rooms behind them are seen from a side (`round`, degrees from east, the way to the eye), as
 * a doll's house has none: outer walls on the eye's side to a kerb, inner ones across the view to `INNER`; the outer
 * walls behind the rooms stand.
 */
export function wallsInTheWay(home: Home, round: number): Map<string, number> {
  const a = (round * Math.PI) / 180, eye: Vec2 = [Math.cos(a), Math.sin(a)], out = new Map<string, number>();
  for (const level of home.levels) {
    const rooms = roomsOf(home, level.id);
    const indoors = (p: Vec2) => rooms.some((r) => inside(p, r.floor));
    for (const w of home.walls.filter((x) => x.level === level.id)) {
      const f = frameOf(w), off = w.thickness / 2 + 0.08, toEye = dot(f.n, eye), near = toEye >= 0 ? off : -off;
      if (Math.abs(toEye) < 0.25) continue;
      const outside = (side: number) => [0.1, 0.3, 0.5, 0.7, 0.9].filter((s) => !indoors(along(f, f.len * s, side))).length >= 3;
      if (outside(near)) out.set(w.id, 0.1); else if (!outside(-near)) out.set(w.id, INNER);
    }
  }
  return out;
}
const INNER = 1.05;

/** A piece's objects, kept while it is as it was: a home is built again at each side it is seen from, its furniture not. */
const pieces = new WeakMap<Piece, { as: string; objects: SceneObject[] }>();
function pieceObjects(p: Piece, floor: number): SceneObject[] {
  const as = `${floor} ${JSON.stringify(p)}`, had = pieces.get(p);
  if (had?.as === as) return had.objects;
  const name = FURNITURE[p.kind].name;
  const objects = [...modelOf(p, floor).parts].filter(([, m]) => m.indices.length > 0)
    .map(([stuff, m]): SceneObject => ({ ...objectOf(`piece-${p.id}${stuff === 'main' ? '' : `-${stuff}`}`, stuff === 'main' ? name : `${name} (${stuff})`, m, stuffOf(p, stuff)), smooth: true }));
  pieces.set(p, { as, objects });
  return objects;
}

export interface SceneLook { /** Walls cut down, to a height in metres. */ cut?: ReadonlyMap<string, number>; /** The ground's color, when the home stands on some. */ ground?: string }

/**
 * The home as a Scene: every level's walls (one object a wall, holes where its doors and windows are), each room's floor
 * laid in what its colour is known by, frames and glass in the windows, doors standing open, the furniture and its lamps,
 * a sun and a camera looking down across it.
 */
export function toScene(home: Home, look: SceneLook = {}): SceneDoc {
  const objects: SceneObject[] = [];
  const levelZ = new Map(home.levels.map((l) => [l.id, l]));
  for (const level of home.levels) {
    for (const room of roomsOf(home, level.id)) {
      const m = new MeshOut();
      m.slab(room.floor, level.z - FLOOR_DEPTH, level.z);
      const name = room.label?.name ?? 'Room', surface = floorSurface(room.label?.floor);
      objects.push(objectOf(`floor-${room.label?.id ?? objects.length}`, `${name} floor`, m, { ...DEFAULT_MATERIAL, colour: room.label?.floor ?? FLOOR_DEFAULT, rough: surface === 'pile' ? 1 : surface === 'tiles' ? 0.3 : 0.45, ...(surface ? { texture: surfaceRef(surface) } : {}) }));
    }
  }
  // Seen from above into the rooms, the tops of the walls are drawn dark, as a plan draws what it cuts through.
  const tops = new MeshOut();
  for (const w of home.walls) {
    const level = levelZ.get(w.level);
    if (!level) continue;
    const f = frameOf(w), h = w.thickness / 2, full = w.height ?? level.height, height = Math.min(full, look.cut?.get(w.id) ?? full);
    const mine = home.openings.filter((o) => o.wall === w.id);
    const m = new MeshOut();
    for (const p of wallPieces(f.len, reachOf(home, w), height, mine)) {
      m.box(f.o, f.d, p.u, [-h, h], [level.z + p.z[0], level.z + p.z[1]]);
      if (look.cut && p.z[1] >= height - 1e-6) tops.box(f.o, f.d, p.u, [-h, h], [level.z + height, level.z + height + 0.004]);
    }
    if (!m.empty) objects.push(objectOf(`wall-${w.id}`, `Wall ${w.id}`, m, WALL_MATERIAL));
    const trim = new MeshOut(), handles = new MeshOut();
    for (const o of mine) {
      const [s0, s1] = spanOf(o);
      const top = Math.min(full, o.sill + o.height);
      // Cut away with its wall.
      if (top > height + 1e-6) continue;
      const part = new MeshOut(), z: [number, number] = [level.z + o.sill, level.z + top], t = 0.045;
      if (o.kind === 'window') {
        part.box(f.o, f.d, [s0 + t / 2, s1 - t / 2], [-0.006, 0.006], [z[0] + t / 2, z[1] - t / 2]);
        if (!part.empty) objects.push(objectOf(`glass-${o.id}`, `Window ${o.id}`, part, GLASS));
        const bars = Math.max(1, Math.round(o.width / 0.9));
        for (let i = 0; i <= bars; i++) { const u = s0 + ((o.width - t) * i) / bars; trim.box(f.o, f.d, [u, u + t], [-0.03, 0.03], z); }
        for (const b of [z[0], z[1] - t]) trim.box(f.o, f.d, [s0 + t, s1 - t], [-0.029, 0.029], [b, b + t]);
        trim.box(f.o, f.d, [s0 - 0.04, s1 + 0.04], [-h - 0.03, h + 0.03], [z[0] - 0.02, z[0] + 0.004]);
      } else {
        const door = doorOf(f, h, o);
        // The leaf: as thick as a door, standing out square from the hinge on its side.
        const thick = 0.04;
        const along0 = door.way > 0 ? door.hs : door.hs - thick;
        const v: [number, number] = door.side > 0 ? [h, h + o.width] : [-h - o.width, -h];
        part.box(f.o, f.d, [along0, along0 + thick], v, [level.z, z[1]]);
        if (!part.empty) objects.push(objectOf(`door-${o.id}`, `Door ${o.id}`, part, DOOR_MATERIAL));
        const grip = door.side > 0 ? v[1] - 0.07 : v[0] + 0.07;
        handles.box(f.o, f.d, [along0 - 0.045, along0 + thick + 0.045], [grip - 0.009, grip + 0.009], [level.z + 1.02, level.z + 1.04]);
        for (const u of [along0 - 0.05, along0 + thick + 0.035]) handles.box(f.o, f.d, [u, u + 0.015], door.side > 0 ? [grip - 0.11, grip] : [grip, grip + 0.11], [level.z + 1.02, level.z + 1.04]);
        for (const side of [-1, 1]) {
          const y: [number, number] = side < 0 ? [-h - 0.012, -h] : [h, h + 0.012];
          trim.box(f.o, f.d, [s0 - 0.06, s0], y, [level.z, z[1] + 0.06]); trim.box(f.o, f.d, [s1, s1 + 0.06], y, [level.z, z[1] + 0.06]); trim.box(f.o, f.d, [s0, s1], y, [z[1], z[1] + 0.06]);
        }
      }
    }
    if (!trim.empty) objects.push(objectOf(`frames-${w.id}`, `Frames in wall ${w.id}`, trim, TRIM_MATERIAL));
    if (!handles.empty) objects.push(objectOf(`handles-${w.id}`, `Handles in wall ${w.id}`, handles, HANDLE_MATERIAL));
  }
  if (!tops.empty) objects.push(objectOf('wall-tops', 'Tops of the walls', tops, WALL_TOP_MATERIAL));
  // Furniture: one object a piece and look (its colour, cloth, dark parts...).
  const lamps: SceneObject[] = [];
  for (const p of home.furniture) {
    const level = levelZ.get(p.level);
    if (!level) continue;
    // A picture goes with the wall it hangs on, where that is cut down.
    if (p.kind === 'picture' && look.cut && home.walls.some((w) => { const f = frameOf(w), q: Vec2 = [p.at[0] - f.o[0], p.at[1] - f.o[1]]; return w.level === p.level && (look.cut!.get(w.id) ?? 9) < 1.5 && Math.abs(dot(q, f.n)) < w.thickness / 2 + 0.25 && dot(q, f.d) > 0 && dot(q, f.d) < f.len; })) continue;
    const name = FURNITURE[p.kind].name;
    objects.push(...pieceObjects(p, level.z));
    const lamp = LAMP[p.kind]?.(p.h);
    if (lamp) lamps.push({ id: `lamp-${p.id}`, name: `${name} light`, kind: 'light', at: [p.at[0], p.at[1], Math.round((level.z + lamp.z) * 1000) / 1000], turn: [0, 0, 0], scale: [1, 1, 1], light: { type: 'point', power: lamp.power, colour: '#ffc78a', size: 0.12 } });
  }
  // Light and a camera looking across the home from the south-west, above it.
  const pts = home.walls.flatMap((w) => [w.a, w.b]);
  const xs = pts.length ? pts.map((p) => p[0]) : [0, 6], ys = pts.length ? pts.map((p) => p[1]) : [0, 4];
  const top = Math.max(...home.levels.map((l) => l.z + l.height), 2.7);
  const mid: Vec3 = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, 0];
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 4);
  // Looking down into the rooms as into a doll's house: from the south-west, high enough to see the floors.
  const eye: Vec3 = [mid[0] - span, mid[1] - span * 1.45, top + span * 2];
  if (look.ground) { const m = new MeshOut(), r = 60; m.slab([[mid[0] - r, mid[1] - r], [mid[0] + r, mid[1] - r], [mid[0] + r, mid[1] + r], [mid[0] - r, mid[1] + r]], -FLOOR_DEPTH - 0.02, -FLOOR_DEPTH); objects.push(objectOf('ground', 'Ground', m, { ...DEFAULT_MATERIAL, colour: look.ground, rough: 0.95 })); }
  objects.push(...lamps);
  objects.push({ id: 'sun', name: 'Sun', kind: 'light', at: [mid[0] + span, mid[1] - span, top + span], turn: [40, 0, 30], scale: [1, 1, 1], light: { type: 'sun', power: 3, colour: '#ffffff' } });
  objects.push({ id: 'camera', name: 'Camera', kind: 'camera', at: eye.map((v) => Math.round(v * 1000) / 1000) as Vec3, turn: lookTurn(eye, mid), scale: [1, 1, 1], camera: { lens: 35 } });
  return { version: 1, world: { colour: '#dfe3e8', strength: 1 }, objects, camera: 'camera' };
}

/** What the home holds, in a line: "3 rooms, 54.2 m² of floor · 12 walls, 4 doors, 6 windows". */
export function summaryOf(home: Home): string {
  const { area, counts } = totalsOf(home);
  const [rooms, ...rest] = counts.split(' · ');
  return `${rooms}, ${areaWords(area)} of floor · ${rest.join(' · ')}`;
}

/** A home's floor area, and what is in it. */
export function totalsOf(home: Home): { area: number; counts: string } {
  const rooms = home.levels.flatMap((l) => roomsOf(home, l.id));
  const area = rooms.reduce((s, r) => s + r.area, 0);
  const doors = home.openings.filter((o) => o.kind === 'door').length, windows = home.openings.length - doors;
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const pieces = home.furniture.length ? ` · ${n(home.furniture.length, 'piece', 'pieces')} of furniture` : '';
  return { area, counts: `${n(rooms.length, 'room', 'rooms')} · ${n(home.walls.length, 'wall', 'walls')}, ${n(doors, 'door', 'doors')}, ${n(windows, 'window', 'windows')}${pieces}` };
}
