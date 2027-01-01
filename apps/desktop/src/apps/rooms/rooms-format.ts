/**
 * Rooms' homes: a house or flat drawn as walls on levels, with doors and windows set into the walls and rooms named
 * where the walls close round them. Kept as JSON in `rooms/<folder>/<home>.json`, in metres. The plan is x to the
 * right and y up the page (north); z is up from the level's floor. Rooms are not stored as shapes: they are found from
 * the walls each time, so moving a wall moves the rooms with it; a room's name and floor are kept by a point inside it.
 */
import { readPiece, type Piece } from './rooms-furniture';
import { apartId } from '../../common/basics/apart-id';

export type Vec2 = [number, number];

export interface Level { id: string; name: string; /** Floor height above the ground, metres. */ z: number; /** Wall height, floor to ceiling. */ height: number }
export interface Wall { id: string; level: string; a: Vec2; b: Vec2; thickness: number; /** Its own height, when not the level's. */ height?: number }
export type OpeningKind = 'door' | 'window';
export interface Opening {
  id: string; wall: string; kind: OpeningKind;
  /** From the wall's start (a) to the middle of the opening, metres along the wall. */
  at: number;
  width: number; height: number;
  /** From the floor to the bottom of the opening (0 for a door). */
  sill: number;
  /** Which way a door opens: 1 to the wall's other side, 2 hinged at the other end, 3 both (0 or missing: left side, hinged at the start). */
  swing?: 1 | 2 | 3;
}
export interface RoomLabel { id: string; level: string; name: string; /** A point inside the room: the room it falls in has this name. */ at: Vec2; /** The floor's colour. */ floor?: string }
export const STAIR_SHAPES = ['straight', 'l', 'u', 'spiral'] as const;
export type StairShape = (typeof STAIR_SHAPES)[number];
/** Stairs from a level to the one above it. How many steps there are follows from the height between the two. */
export interface Stair {
  id: string; level: string; shape: StairShape;
  /** The middle of the floor they take up. */
  at: Vec2;
  /** Degrees anticlockwise: at 0 the first step goes up the page (north). */
  turn: number;
  /** How wide a step is, side to side. */
  width: number;
  /** How deep each step is, front to back. */
  step: number;
  /** They turn right going up, and not left (not for straight ones). */
  mirror?: boolean;
}
export const ROOF_KINDS = ['gable', 'hip', 'shed', 'flat'] as const;
export type RoofKind = (typeof ROOF_KINDS)[number];
/** The roof over the whole home, laid out from its outer walls. */
export interface Roof {
  kind: RoofKind;
  /** How steep it is, degrees (not for a flat one). */
  pitch: number;
  /** How far it reaches out past the walls. */
  overhang: number;
  colour: string;
  /** Quarter turns anticlockwise of a shed roof's low side, from the south. */
  turn?: 1 | 2 | 3;
}
export interface Home {
  version: 1; levels: Level[]; walls: Wall[]; openings: Opening[]; rooms: RoomLabel[];
  /** Furniture, stairs and the roof are written only when there are some. */
  furniture: Piece[]; stairs: Stair[]; roof?: Roof;
}

export const WALL_THICKNESS = 0.15;
export const WALL_HEIGHT = 2.7;
export const DOOR: Readonly<Pick<Opening, 'width' | 'height' | 'sill'>> = { width: 0.9, height: 2.1, sill: 0 };
export const WINDOW: Readonly<Pick<Opening, 'width' | 'height' | 'sill'>> = { width: 1.2, height: 1.2, sill: 0.9 };
export const STAIR: Readonly<Pick<Stair, 'width' | 'step'>> = { width: 0.9, step: 0.25 };
export const MAX_WALLS = 2000;
/** Roofs by name, with their colours; the first is what a new roof has. */
export const ROOF_COLOURS: { name: string; colour: string }[] = [
  { name: 'Slate', colour: '#4e5359' }, { name: 'Clay', colour: '#8e4632' }, { name: 'Brown', colour: '#6d3a2e' }, { name: 'Zinc', colour: '#9aa3a8' }, { name: 'Cedar', colour: '#9a7450' },
];
export const ROOF: Readonly<Roof> = { kind: 'gable', pitch: 35, overhang: 0.4, colour: ROOF_COLOURS[0]!.colour };
/** Floors a room can have, by name, with their colours. */
export const FLOORS: { name: string; colour: string }[] = [
  { name: 'Oak', colour: '#b98a5a' }, { name: 'Walnut', colour: '#6f4e37' }, { name: 'Tiles', colour: '#d9d6cf' },
  { name: 'Slate', colour: '#5c6066' }, { name: 'Carpet', colour: '#8c8f9a' }, { name: 'Concrete', colour: '#a7a7a2' },
];
export const FLOOR_DEFAULT = '#c9b59a';

const num = (v: unknown, d: number, lo = -1e4, hi = 1e4): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const vec2 = (v: unknown): Vec2 | null => (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? [num(v[0], 0), num(v[1], 0)] : null);
const str = (v: unknown, d: string, max = 80): string => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : d);
const colour = (v: unknown): string | undefined => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);
const round = (v: number, step = 1e-4) => Number((Math.round(v / step) * step).toFixed(6));

/** A home as the file has it; what cannot be read is left out (never an error), and an empty file is a new home. */
export function parseHome(text: string): { home: Home } | { problem: string } {
  let raw: unknown;
  try { raw = text.trim() ? JSON.parse(text) : {}; } catch { return { problem: 'This file is not JSON a home can be read from.' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { problem: 'This file is not a home.' };
  const r = raw as Record<string, unknown>;
  const ids = new Set<string>();
  const id = (v: unknown, prefix: string) => {
    let s = typeof v === 'string' && /^[\w-]{1,40}$/.test(v) && !ids.has(v) ? v : '';
    for (let n = 1; !s; n++) if (!ids.has(`${prefix}${n}`)) s = `${prefix}${n}`;
    ids.add(s);
    return s;
  };
  const levels: Level[] = (Array.isArray(r.levels) ? r.levels : []).flatMap((x): Level[] => {
    if (!x || typeof x !== 'object') return [];
    const l = x as Record<string, unknown>;
    return [{ id: id(l.id, 'l'), name: str(l.name, 'Level'), z: num(l.z, 0, -100, 1000), height: num(l.height, WALL_HEIGHT, 0.5, 50) }];
  });
  if (!levels.length) levels.push({ id: id('l1', 'l'), name: 'Ground floor', z: 0, height: WALL_HEIGHT });
  const levelIds = new Set(levels.map((l) => l.id));
  const levelOf = (v: unknown) => (typeof v === 'string' && levelIds.has(v) ? v : levels[0]!.id);
  const walls: Wall[] = (Array.isArray(r.walls) ? r.walls : []).slice(0, MAX_WALLS).flatMap((x): Wall[] => {
    if (!x || typeof x !== 'object') return [];
    const w = x as Record<string, unknown>;
    const a = vec2(w.a), b = vec2(w.b);
    if (!a || !b || Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01) return [];
    const out: Wall = { id: id(w.id, 'w'), level: levelOf(w.level), a, b, thickness: num(w.thickness, WALL_THICKNESS, 0.02, 2) };
    if (typeof w.height === 'number') out.height = num(w.height, WALL_HEIGHT, 0.1, 50);
    return [out];
  });
  const wallById = new Map(walls.map((w) => [w.id, w]));
  const openings: Opening[] = (Array.isArray(r.openings) ? r.openings : []).flatMap((x): Opening[] => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const wall = typeof o.wall === 'string' ? wallById.get(o.wall) : undefined;
    if (!wall) return [];
    const kind: OpeningKind = o.kind === 'window' ? 'window' : 'door';
    const d = kind === 'door' ? DOOR : WINDOW;
    const len = wallLength(wall);
    const width = num(o.width, d.width, 0.1, Math.max(0.1, len));
    const swing = o.swing === 1 || o.swing === 2 || o.swing === 3 ? o.swing : undefined;
    return [{ id: id(o.id, 'o'), wall: wall.id, kind, at: num(o.at, len / 2, width / 2, Math.max(width / 2, len - width / 2)), width, height: num(o.height, d.height, 0.1, 50), sill: num(o.sill, d.sill, 0, 50), ...(swing && kind === 'door' ? { swing } : {}) }];
  });
  const rooms: RoomLabel[] = (Array.isArray(r.rooms) ? r.rooms : []).flatMap((x): RoomLabel[] => {
    if (!x || typeof x !== 'object') return [];
    const l = x as Record<string, unknown>;
    const at = vec2(l.at);
    if (!at) return [];
    const floor = colour(l.floor);
    return [{ id: id(l.id, 'r'), level: levelOf(l.level), name: str(l.name, 'Room'), at, ...(floor ? { floor } : {}) }];
  });
  const furniture: Piece[] = (Array.isArray(r.furniture) ? r.furniture : []).slice(0, MAX_WALLS).flatMap((x): Piece[] => {
    const f = x && typeof x === 'object' ? x as Record<string, unknown> : null;
    if (!f || !readPiece(f, 'x', 'x')) return [];
    return [readPiece(f, id(f.id, 'f'), levelOf(f.level))!];
  });
  const stairs: Stair[] = (Array.isArray(r.stairs) ? r.stairs : []).slice(0, 200).flatMap((x): Stair[] => {
    const s = x && typeof x === 'object' ? x as Record<string, unknown> : null, at = s && vec2(s.at);
    if (!s || !at) return [];
    const shape = STAIR_SHAPES.find((k) => k === s.shape) ?? 'straight';
    return [{ id: id(s.id, 's'), level: levelOf(s.level), shape, at, turn: num(s.turn, 0, -3600, 3600), width: num(s.width, STAIR.width, 0.4, 5), step: num(s.step, STAIR.step, 0.1, 1), ...(s.mirror === true && shape !== 'straight' ? { mirror: true } : {}) }];
  });
  return { home: { version: 1, levels, walls, openings, rooms, furniture, stairs, ...(r.roof && typeof r.roof === 'object' ? { roof: readRoof(r.roof as Record<string, unknown>) } : {}) } };
}

function readRoof(r: Record<string, unknown>): Roof {
  const turn = r.turn === 1 || r.turn === 2 || r.turn === 3 ? r.turn : undefined;
  return { kind: ROOF_KINDS.find((k) => k === r.kind) ?? ROOF.kind, pitch: num(r.pitch, ROOF.pitch, 2, 70), overhang: num(r.overhang, ROOF.overhang, 0, 3), colour: colour(r.colour) ?? ROOF.colour, ...(turn ? { turn } : {}) };
}

/** The home as its file is written: numbers rounded to a tenth of a millimetre, one thing a line. */
export function writeHome(h: Home): string {
  const v2 = (p: Vec2) => [round(p[0]), round(p[1])];
  const line = (o: unknown) => `    ${JSON.stringify(o)}`;
  const list = (name: string, items: unknown[]) => `  "${name}": [${items.length ? `\n${items.map(line).join(',\n')}\n  ` : ''}]`;
  return `{\n  "version": 1,\n${[
    list('levels', h.levels.map((l) => ({ id: l.id, name: l.name, z: round(l.z), height: round(l.height) }))),
    list('walls', h.walls.map((w) => ({ id: w.id, level: w.level, a: v2(w.a), b: v2(w.b), thickness: round(w.thickness), ...(w.height !== undefined ? { height: round(w.height) } : {}) }))),
    list('openings', h.openings.map((o) => ({ id: o.id, wall: o.wall, kind: o.kind, at: round(o.at), width: round(o.width), height: round(o.height), sill: round(o.sill), ...(o.swing ? { swing: o.swing } : {}) }))),
    list('rooms', h.rooms.map((r) => ({ id: r.id, level: r.level, name: r.name, at: v2(r.at), ...(r.floor ? { floor: r.floor } : {}) }))),
    ...(h.furniture.length ? [list('furniture', h.furniture.map((f) => ({ id: f.id, level: f.level, kind: f.kind, at: v2(f.at), w: round(f.w), d: round(f.d), h: round(f.h), turn: round(f.turn, 0.01), ...(f.colour ? { colour: f.colour } : {}) })))] : []),
    ...(h.stairs.length ? [list('stairs', h.stairs.map((s) => ({ id: s.id, level: s.level, shape: s.shape, at: v2(s.at), turn: round(s.turn, 0.01), width: round(s.width), step: round(s.step), ...(s.mirror ? { mirror: true } : {}) })))] : []),
    ...(h.roof ? [`  "roof": ${JSON.stringify({ kind: h.roof.kind, pitch: round(h.roof.pitch, 0.01), overhang: round(h.roof.overhang), colour: h.roof.colour, ...(h.roof.turn ? { turn: h.roof.turn } : {}) })}`] : []),
  ].join(',\n')}\n}\n`;
}

export const wallLength = (w: Pick<Wall, 'a' | 'b'>) => Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);

/** A fresh id of the given kind, not used in the home yet. */
export function freshId(h: Home, prefix: 'w' | 'o' | 'r' | 'l' | 'f' | 's'): string {
  const used = new Set([...h.levels, ...h.walls, ...h.openings, ...h.rooms, ...h.furniture, ...h.stairs].map((x) => x.id));
  return apartId(prefix, 1, used);
}

/** What a new home holds (as Rust's `rooms_starter`): one room of 6 by 4 metres with a door and a window. */
export function starterHome(): Home {
  const t = WALL_THICKNESS;
  return {
    version: 1,
    levels: [{ id: 'l1', name: 'Ground floor', z: 0, height: WALL_HEIGHT }],
    walls: [
      { id: 'w1', level: 'l1', a: [0, 0], b: [6, 0], thickness: t },
      { id: 'w2', level: 'l1', a: [6, 0], b: [6, 4], thickness: t },
      { id: 'w3', level: 'l1', a: [6, 4], b: [0, 4], thickness: t },
      { id: 'w4', level: 'l1', a: [0, 4], b: [0, 0], thickness: t },
    ],
    openings: [
      { id: 'o1', wall: 'w1', kind: 'door', at: 1.2, ...DOOR },
      { id: 'o2', wall: 'w3', kind: 'window', at: 3, ...WINDOW },
    ],
    rooms: [{ id: 'r1', level: 'l1', name: 'Living room', at: [3, 2], floor: '#b98a5a' }],
    furniture: [],
    stairs: [],
  };
}

/** How lengths are shown: metres, or feet and inches. Files always keep metres. */
export type RoomsUnits = 'metric' | 'imperial';
/** Feet and inches where homes are measured in them (US English), meters elsewhere, until one is chosen. */
export const usualUnits = (locale = typeof navigator === 'undefined' ? 'en-GB' : navigator.language): RoomsUnits => (/-US$/i.test(locale) ? 'imperial' : 'metric');
