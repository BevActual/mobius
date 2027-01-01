import type { Vec2 } from './rooms-format';

/**
 * Rooms' furniture: each piece is a kind (bed, sofa, table…) at a point on a level, with its own size and turn, drawn
 * on the plan from a few boxes seen from above (so a bed shows its pillows, a sofa its back and arms). A piece's back is the side that goes against a wall: at turn 0 it faces north (up the plan), so the
 * piece faces south; turn is anticlockwise in degrees.
 */
export type FurnitureKind =
  | 'bed' | 'double-bed' | 'sofa' | 'armchair' | 'table' | 'chair' | 'desk' | 'wardrobe' | 'shelves' | 'tv-unit' | 'rug'
  | 'counter' | 'fridge' | 'cooker' | 'bath' | 'shower' | 'toilet' | 'basin'
  | 'round-table' | 'coffee-table' | 'stool' | 'nightstand' | 'island' | 'plant' | 'floor-lamp' | 'pendant' | 'picture';

export interface Piece {
  id: string; level: string; kind: FurnitureKind;
  /** The middle of the piece on the plan. */
  at: Vec2;
  /** Width (side to side), depth (back to front) and height, metres. */
  w: number; d: number; h: number;
  /** Degrees anticlockwise from facing south. */
  turn: number;
  /** Its main colour, when not the kind's. */
  colour?: string;
}

/** How a part looks: the piece's own colour, fabric, dark (legs, a screen), white (china, enamel) or glass. */
export type Tone = 'main' | 'soft' | 'dark' | 'white' | 'glass';
/**
 * A box of a piece as fractions of its size: `u` side to side (0 left, 1 right, seen from the front), `v` back to
 * front (0 the back), `z` floor to top. The plan draws these; 3D has fuller shapes (rooms-models.ts).
 */
export interface Part { u: [number, number]; v: [number, number]; z: [number, number]; tone?: Tone; /** Round from above: it fills the oval in its box. */ round?: boolean }

const legs = (z1: number, t = 0.05, inset = 0.03): Part[] => [[inset, inset + t], [1 - inset - t, 1 - inset]].flatMap((u) => [[inset, inset + t], [1 - inset - t, 1 - inset]].map((v) => ({ u: u as [number, number], v: v as [number, number], z: [0, z1] as [number, number], tone: 'dark' as const })));

export interface FurnitureType { name: string; group: 'Living' | 'Bedroom' | 'Kitchen' | 'Bathroom' | 'Light and decor'; w: number; d: number; h: number; colour: string; parts: Part[] }

export const FURNITURE: Record<FurnitureKind, FurnitureType> = {
  sofa: { name: 'Sofa', group: 'Living', w: 2.0, d: 0.9, h: 0.85, colour: '#7d8794', parts: [
    { u: [0, 1], v: [0, 1], z: [0, 0.5] }, { u: [0, 1], v: [0, 0.25], z: [0.5, 1] }, { u: [0, 0.09], v: [0.25, 1], z: [0.5, 0.72] }, { u: [0.91, 1], v: [0.25, 1], z: [0.5, 0.72] },
    { u: [0.09, 0.5], v: [0.25, 1], z: [0.5, 0.58], tone: 'soft' }, { u: [0.5, 0.91], v: [0.25, 1], z: [0.5, 0.58], tone: 'soft' }] },
  armchair: { name: 'Armchair', group: 'Living', w: 0.85, d: 0.85, h: 0.85, colour: '#7d8794', parts: [
    { u: [0, 1], v: [0, 1], z: [0, 0.5] }, { u: [0, 1], v: [0, 0.25], z: [0.5, 1] }, { u: [0, 0.16], v: [0.25, 1], z: [0.5, 0.72] }, { u: [0.84, 1], v: [0.25, 1], z: [0.5, 0.72] },
    { u: [0.16, 0.84], v: [0.25, 1], z: [0.5, 0.58], tone: 'soft' }] },
  table: { name: 'Dining table', group: 'Living', w: 1.6, d: 0.9, h: 0.75, colour: '#a0784f', parts: [{ u: [0, 1], v: [0, 1], z: [0.95, 1] }, ...legs(0.95)] },
  chair: { name: 'Chair', group: 'Living', w: 0.45, d: 0.5, h: 0.9, colour: '#a0784f', parts: [{ u: [0, 1], v: [0, 1], z: [0.48, 0.53] }, { u: [0, 1], v: [0, 0.1], z: [0.53, 1] }, ...legs(0.48, 0.1, 0)] },
  'tv-unit': { name: 'TV unit', group: 'Living', w: 1.6, d: 0.4, h: 0.5, colour: '#5b5149', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1] }, { u: [0.12, 0.88], v: [0.35, 0.45], z: [1, 2.3], tone: 'dark' }] },
  shelves: { name: 'Bookshelf', group: 'Living', w: 0.9, d: 0.35, h: 1.8, colour: '#a0784f', parts: [
    { u: [0, 0.04], v: [0, 1], z: [0, 1] }, { u: [0.96, 1], v: [0, 1], z: [0, 1] }, { u: [0.04, 0.96], v: [0, 0.06], z: [0, 1] },
    ...[0, 0.24, 0.48, 0.72, 0.97].map((z): Part => ({ u: [0.04, 0.96], v: [0.06, 1], z: [z, z + 0.03] }))] },
  'round-table': { name: 'Round table', group: 'Living', w: 1.2, d: 1.2, h: 0.75, colour: '#a0784f', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1], round: true }] },
  'coffee-table': { name: 'Coffee table', group: 'Living', w: 1.1, d: 0.6, h: 0.38, colour: '#a0784f', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1] }] },
  rug: { name: 'Rug', group: 'Living', w: 2.0, d: 1.4, h: 0.01, colour: '#b7a58c', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1] }] },
  bed: { name: 'Single bed', group: 'Bedroom', w: 0.9, d: 2.0, h: 0.9, colour: '#a0784f', parts: [
    { u: [0, 1], v: [0, 1], z: [0, 0.35] }, { u: [0, 1], v: [0, 0.04], z: [0, 1] }, { u: [0.02, 0.98], v: [0.04, 1], z: [0.35, 0.6], tone: 'soft' },
    { u: [0.12, 0.88], v: [0.06, 0.2], z: [0.6, 0.7], tone: 'white' }] },
  'double-bed': { name: 'Double bed', group: 'Bedroom', w: 1.6, d: 2.0, h: 0.9, colour: '#a0784f', parts: [
    { u: [0, 1], v: [0, 1], z: [0, 0.35] }, { u: [0, 1], v: [0, 0.04], z: [0, 1] }, { u: [0.02, 0.98], v: [0.04, 1], z: [0.35, 0.6], tone: 'soft' },
    { u: [0.06, 0.47], v: [0.06, 0.2], z: [0.6, 0.7], tone: 'white' }, { u: [0.53, 0.94], v: [0.06, 0.2], z: [0.6, 0.7], tone: 'white' }] },
  nightstand: { name: 'Bedside table', group: 'Bedroom', w: 0.45, d: 0.4, h: 0.5, colour: '#a0784f', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1] }, { u: [0.25, 0.75], v: [0.15, 0.7], z: [1, 1.1], tone: 'soft', round: true }] },
  wardrobe: { name: 'Wardrobe', group: 'Bedroom', w: 1.0, d: 0.6, h: 2.1, colour: '#d8cfc2', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1] }, { u: [0.495, 0.505], v: [1, 1.01], z: [0.05, 0.97], tone: 'dark' }] },
  desk: { name: 'Desk', group: 'Bedroom', w: 1.4, d: 0.7, h: 0.75, colour: '#a0784f', parts: [{ u: [0, 1], v: [0, 1], z: [0.95, 1] }, { u: [0, 0.03], v: [0, 1], z: [0, 0.95] }, { u: [0.97, 1], v: [0, 1], z: [0, 0.95] }] },
  counter: { name: 'Kitchen counter', group: 'Kitchen', w: 2.4, d: 0.6, h: 0.9, colour: '#e9e5de', parts: [{ u: [0, 1], v: [0, 0.96], z: [0, 0.96] }, { u: [0, 1], v: [0, 1], z: [0.96, 1], tone: 'dark' }, { u: [0.6, 0.85], v: [0.15, 0.8], z: [0.99, 1.005], tone: 'white' }] },
  fridge: { name: 'Fridge', group: 'Kitchen', w: 0.6, d: 0.65, h: 1.8, colour: '#f2f2f2', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1] }, { u: [0.85, 0.9], v: [1, 1.04], z: [0.45, 0.7], tone: 'dark' }] },
  cooker: { name: 'Cooker', group: 'Kitchen', w: 0.6, d: 0.6, h: 0.9, colour: '#f2f2f2', parts: [{ u: [0, 1], v: [0, 1], z: [0, 0.97] }, { u: [0, 1], v: [0, 1], z: [0.97, 1], tone: 'dark' }] },
  island: { name: 'Kitchen island', group: 'Kitchen', w: 2.0, d: 0.95, h: 0.92, colour: '#5f6b5a', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1], tone: 'white' }] },
  stool: { name: 'Stool', group: 'Kitchen', w: 0.38, d: 0.38, h: 0.66, colour: '#a0784f', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1], round: true }] },
  bath: { name: 'Bath', group: 'Bathroom', w: 1.7, d: 0.75, h: 0.55, colour: '#f7f7f5', parts: [
    { u: [0, 1], v: [0, 1], z: [0, 0.15] }, { u: [0, 1], v: [0, 0.1], z: [0.15, 1] }, { u: [0, 1], v: [0.9, 1], z: [0.15, 1] }, { u: [0, 0.07], v: [0.1, 0.9], z: [0.15, 1] }, { u: [0.93, 1], v: [0.1, 0.9], z: [0.15, 1] }] },
  shower: { name: 'Shower', group: 'Bathroom', w: 0.9, d: 0.9, h: 2.0, colour: '#f7f7f5', parts: [{ u: [0, 1], v: [0, 1], z: [0, 0.03] }, { u: [0, 0.01], v: [0, 1], z: [0.03, 1], tone: 'glass' }, { u: [0, 1], v: [0.99, 1], z: [0.03, 1], tone: 'glass' }] },
  toilet: { name: 'Toilet', group: 'Bathroom', w: 0.38, d: 0.7, h: 0.8, colour: '#f7f7f5', parts: [{ u: [0, 1], v: [0, 0.25], z: [0, 1] }, { u: [0.1, 0.9], v: [0.25, 1], z: [0, 0.5] }] },
  basin: { name: 'Basin', group: 'Bathroom', w: 0.55, d: 0.45, h: 0.85, colour: '#f7f7f5', parts: [{ u: [0.35, 0.65], v: [0.1, 0.45], z: [0, 0.85] }, { u: [0, 1], v: [0, 1], z: [0.85, 1] }] },
  plant: { name: 'Plant', group: 'Light and decor', w: 0.9, d: 0.9, h: 1.5, colour: '#5d7a4f', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1], round: true }, { u: [0.3, 0.7], v: [0.3, 0.7], z: [0.2, 1.1], tone: 'soft', round: true }] },
  'floor-lamp': { name: 'Floor lamp', group: 'Light and decor', w: 0.45, d: 0.45, h: 1.6, colour: '#f0e4cf', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1], round: true }, { u: [0.44, 0.56], v: [0.44, 0.56], z: [0, 1.1], tone: 'dark', round: true }] },
  pendant: { name: 'Hanging lamp', group: 'Light and decor', w: 0.45, d: 0.45, h: 1.7, colour: '#2f3a36', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1], tone: 'glass', round: true }] },
  picture: { name: 'Picture', group: 'Light and decor', w: 0.7, d: 0.04, h: 0.95, colour: '#3a332c', parts: [{ u: [0, 1], v: [0, 1], z: [0, 1] }] },
};
export const FURNITURE_KINDS = Object.keys(FURNITURE) as FurnitureKind[];
export const FURNITURE_GROUPS = ['Living', 'Bedroom', 'Kitchen', 'Bathroom', 'Light and decor'] as const;
export const isFurnitureKind = (v: unknown): v is FurnitureKind => typeof v === 'string' && v in FURNITURE;

/** The colour of a tone on a piece. */
export function toneColour(piece: Pick<Piece, 'kind' | 'colour'>, tone: Tone = 'main'): string {
  if (tone === 'soft') return '#ece7df';
  if (tone === 'dark') return '#3a3a3c';
  if (tone === 'white') return '#fafaf8';
  if (tone === 'glass') return '#cfe3ee';
  return piece.colour ?? FURNITURE[piece.kind].colour;
}

/** The piece's frame: `d` is its width's way (left to right seen from the front), `n` towards its back. */
export function pieceFrame(p: Pick<Piece, 'turn'>): { d: Vec2; n: Vec2 } {
  const a = (p.turn * Math.PI) / 180;
  const d: Vec2 = [Math.cos(a), Math.sin(a)];
  return { d, n: [-d[1], d[0]] };
}
/** A part as plan spans in the piece's frame: along `d` from the middle, along `n` (back is +). */
export function partSpans(p: Pick<Piece, 'w' | 'd'>, part: Part): { u: [number, number]; v: [number, number] } {
  return { u: [(part.u[0] - 0.5) * p.w, (part.u[1] - 0.5) * p.w], v: [(0.5 - part.v[1]) * p.d, (0.5 - part.v[0]) * p.d] };
}
/** A part's outline on the plan, anticlockwise. */
export function partOutline(p: Piece, part: Part): Vec2[] {
  const { d, n } = pieceFrame(p);
  const { u, v } = partSpans(p, part);
  const at = (s: number, t: number): Vec2 => [p.at[0] + d[0] * s + n[0] * t, p.at[1] + d[1] * s + n[1] * t];
  if (part.round) return Array.from({ length: 32 }, (_, i) => { const a = (i / 32) * Math.PI * 2; return at((u[0] + u[1]) / 2 + ((u[1] - u[0]) / 2) * Math.cos(a), (v[0] + v[1]) / 2 + ((v[1] - v[0]) / 2) * Math.sin(a)); });
  return [at(u[0], v[0]), at(u[1], v[0]), at(u[1], v[1]), at(u[0], v[1])];
}
/** The piece's parts from above, lowest first, so what is on top is drawn last. */
export function planParts(p: Piece): { outline: Vec2[]; tone: Tone }[] {
  return [...FURNITURE[p.kind].parts].sort((a, b) => a.z[1] - b.z[1]).map((part) => ({ outline: partOutline(p, part), tone: part.tone ?? 'main' }));
}
/** Whether a plan point is on the piece (inside its whole footprint). */
export function onPiece(p: Piece, q: Vec2): boolean {
  const { d, n } = pieceFrame(p);
  const x = q[0] - p.at[0], y = q[1] - p.at[1];
  return Math.abs(x * d[0] + y * d[1]) <= p.w / 2 && Math.abs(x * n[0] + y * n[1]) <= p.d / 2;
}
const normTurn = (t: number) => Math.round((((t % 360) + 360) % 360) * 100) / 100;
/** A piece turned by `by` degrees. */
export const turned = (t: number, by: number) => normTurn(t + by);

/**
 * Where a piece goes near a wall: back against the wall's face, facing into the room, when its back would be within
 * `reach` of it. `walls` are those of its level; null when none is near.
 */
export function againstWall(p: Pick<Piece, 'at' | 'd'>, walls: readonly { a: Vec2; b: Vec2; thickness: number }[], reach = 0.3): { at: Vec2; turn: number } | null {
  let best: { at: Vec2; turn: number; gap: number } | null = null;
  for (const w of walls) {
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    if (len < 0.05) continue;
    const dw: Vec2 = [(w.b[0] - w.a[0]) / len, (w.b[1] - w.a[1]) / len], nw: Vec2 = [-dw[1], dw[0]];
    const rx = p.at[0] - w.a[0], ry = p.at[1] - w.a[1];
    const s = rx * dw[0] + ry * dw[1], t = rx * nw[0] + ry * nw[1];
    if (s < 0 || s > len) continue;
    const side = t >= 0 ? 1 : -1;
    const gap = Math.abs(t) - w.thickness / 2 - p.d / 2;
    if (gap > reach || gap < -p.d / 2 || (best && gap >= best.gap)) continue;
    const off = side * (w.thickness / 2 + p.d / 2);
    // The piece's back (+n) points at the wall: n = -side * nw, so its width runs along -side * dw.
    const back: Vec2 = [-side * nw[0], -side * nw[1]];
    const turn = normTurn((Math.atan2(-back[0], back[1]) * 180) / Math.PI);
    best = { at: [w.a[0] + dw[0] * s + nw[0] * off, w.a[1] + dw[1] * s + nw[1] * off], turn, gap };
  }
  return best ? { at: best.at, turn: best.turn } : null;
}

const num = (v: unknown, d: number, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
/** A piece as the file has it, or null when it cannot be one. */
export function readPiece(x: unknown, id: string, level: string): Piece | null {
  if (!x || typeof x !== 'object') return null;
  const r = x as Record<string, unknown>;
  if (!isFurnitureKind(r.kind)) return null;
  const at = Array.isArray(r.at) && r.at.length === 2 && r.at.every((v) => typeof v === 'number' && Number.isFinite(v)) ? [num(r.at[0], 0, -1e4, 1e4), num(r.at[1], 0, -1e4, 1e4)] as Vec2 : null;
  if (!at) return null;
  const t = FURNITURE[r.kind];
  const colour = typeof r.colour === 'string' && /^#[0-9a-f]{6}$/i.test(r.colour) ? r.colour.toLowerCase() : undefined;
  return { id, level, kind: r.kind, at, w: num(r.w, t.w, 0.05, 20), d: num(r.d, t.d, 0.05, 20), h: num(r.h, t.h, 0.005, 10), turn: normTurn(num(r.turn, 0, -1e4, 1e4)), ...(colour ? { colour } : {}) };
}
