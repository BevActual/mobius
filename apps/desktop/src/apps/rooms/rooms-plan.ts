/**
 * A home drawn as a plan (rooms-format.ts): each wall's outline, doors and windows in their walls, stairs, the roof's
 * edge, and lengths and areas in words. Plan coordinates are metres, x right and y up the page; `Y` in SVG is -y.
 */
import { FLOOR_DEFAULT, wallLength, type Home, type Opening, type Vec2, type Wall, usualUnits, type RoomsUnits } from './rooms-format';
import { planParts, toneColour } from './rooms-furniture';
import { eavesOn } from './rooms-roofs';
import { stairsOn } from './rooms-stairs';
import { EPS, along, frameOf, inside, nearOnSegment, roomsOf, type Room } from './rooms-walls';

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
export function doorOf(f: ReturnType<typeof frameOf>, h: number, o: Opening) {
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
/** The same length written out, for a sentence or a large label: "8 ft 6 in", "2.6 m". */
export const sizeWords = (l: number, units: RoomsUnits = shownUnits) => {
  if (units === 'metric') return l < 1 ? `${Math.round(l * 100)} cm` : `${Math.round(l * 100) / 100} m`;
  const inches = Math.round(l / FOOT * 12), ft = Math.floor(inches / 12), inch = inches % 12;
  return [ft ? `${ft} ft` : '', inch || !ft ? `${inch} in` : ''].filter(Boolean).join(' ');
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
  for (const s of stairsOn(home, level)) {
    for (const o of s.up ? [] : s.lies.holes) parts.push(`<path d="${pathOf(o)}" fill="#ffffff" stroke="none"/>`);
    for (const l of [...s.marks.lines, s.marks.arrow]) parts.push(`<path d="${pathOf(l, false)}" fill="none" stroke="#2b2b2b" stroke-width="0.01"${s.up ? '' : ' stroke-opacity="0.45"'}/>`);
  }
  for (const e of eavesOn(home, level)) parts.push(`<path d="${pathOf(e)}" fill="none" stroke="#2b2b2b" stroke-width="0.01" stroke-dasharray="0.15 0.1"/>`);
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
  return { area, counts: `${n(rooms.length, 'room', 'rooms')} · ${n(home.walls.length, 'wall', 'walls')}, ${n(doors, 'door', 'doors')}, ${n(windows, 'window', 'windows')}${home.stairs.length ? `, ${n(home.stairs.length, 'staircase', 'staircases')}` : ''}${pieces}` };
}
