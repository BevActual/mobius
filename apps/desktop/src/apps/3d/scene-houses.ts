/**
 * The houses of a place made by rule. Where each stands, how large it is and which way it looks comes from the library
 * (crates/mobius-worlds); how it is built comes from the house's own chance number here, so that no two are the same and
 * each is the same one every time: its roof, its walls, a wing or a porch, dormers, a chimney, beams, shutters.
 */
import type { Material, SceneObject, Vec3 } from './scene-format';

export interface House { id: string; at: Vec3; /** Radians; at 0 its front looks along -y. */ turn: number; wide: number; deep: number; floors: number; chance: number; byHand: boolean }
type Mesh = NonNullable<SceneObject['mesh']>;
/** How the houses of a place are built: with steep roofs of tiles, or flat ones between low walls, as where it hardly rains. */
export interface Style { flat: boolean; walls: readonly string[]; roofs: readonly string[]; wood: string; stone: string; paint: readonly string[] }
export const STYLES = {
  village: { flat: false, walls: ['#ece3d0', '#f3efe6', '#dcbf92', '#c98f6c'], roofs: ['#8e4632', '#6d3a2e', '#4e5359'], wood: '#4b3526', stone: '#8f897e', paint: ['#3c5a4a', '#355069', '#8c3a2c'] },
  snow: { flat: false, walls: ['#efe6d5', '#8a5c3c', '#d8b98c', '#74492f'], roofs: ['#eef3f8', '#e6edf4', '#f4f7fa'], wood: '#4b3526', stone: '#7f7c78', paint: ['#8c3a2c', '#3c5a4a', '#355069'] },
  desert: { flat: true, walls: ['#d9b488', '#e6cba2', '#c99a6c', '#ecdcc0'], roofs: ['#c9a779', '#d6b88c', '#b98f63'], wood: '#6a4a30', stone: '#b08c66', paint: ['#2f7a8c', '#3f6f9a', '#7a4a2c'] },
} satisfies Record<string, Style>;

/** What the houses are drawn as: one shape for each thing they are made of, all the houses in it. */
export function houseParts(style: Style): { part: string; name: string; material: Material }[] {
  const plaster = (colour: string): Material => ({ colour, metal: 0, rough: 0.92, surface: { kind: 'concrete', colour, size: 0.9, depth: 0.3 } });
  return [
    ...style.walls.map((c, i) => ({ part: `walls-${i}`, name: `House walls ${i + 1}`, material: plaster(c) })),
    ...style.roofs.map((c, i) => ({ part: `roofs-${i}`, name: `House roofs ${i + 1}`, material: { colour: c, metal: 0, rough: 0.85 } })),
    { part: 'wood', name: 'House beams', material: { colour: style.wood, metal: 0, rough: 0.8 } },
    { part: 'stone', name: 'House stone', material: { colour: style.stone, metal: 0, rough: 0.9, surface: { kind: 'stone', colour: '#5d5850', size: 0.3, depth: 0.6 } } },
    { part: 'frames', name: 'House window frames', material: { colour: '#f1ede4', metal: 0, rough: 0.6 } },
    ...style.paint.map((c, i) => ({ part: `paint-${i}`, name: `House doors and shutters ${i + 1}`, material: { colour: c, metal: 0, rough: 0.55 } })),
    { part: 'glass', name: 'House windows', material: { colour: '#26323b', metal: 0, rough: 0.08 } },
    { part: 'lit', name: 'House windows with a light', material: { colour: '#26323b', metal: 0, rough: 0.08 } },
  ];
}
/** A window with a light behind it, after dark. */
export const LIT: Material = { colour: '#ffb45e', metal: 0, rough: 0.4, emit: 3 };

/** A place on the ground and the way it is turned: x along a wall, y back from it. */
interface Frame { x: number; y: number; z: number; c: number; s: number }
const within = (f: Frame, x: number, y: number, turn = 0, z = 0): Frame => { const c = Math.cos(turn), s = Math.sin(turn); return { x: f.x + x * f.c - y * f.s, y: f.y + x * f.s + y * f.c, z: f.z + z, c: f.c * c - f.s * s, s: f.s * c + f.c * s }; };
class Bin {
  positions: number[] = [];
  indices: number[] = [];
  /** A flat side: its corners the way a clock runs backwards, seen from in front of it. */
  side(f: Frame, ...points: Vec3[]) {
    const first = this.positions.length / 3;
    for (const [x, y, z] of points) this.positions.push(f.x + x * f.c - y * f.s, f.y + x * f.s + y * f.c, f.z + z);
    for (let k = 2; k < points.length; k++) this.indices.push(first, first + k - 1, first + k);
  }
  /** A block; its underside only where it can be seen. */
  block(f: Frame, [x0, y0, z0]: Vec3, [x1, y1, z1]: Vec3, under = false) {
    this.side(f, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    this.side(f, [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
    this.side(f, [x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]);
    this.side(f, [x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]);
    this.side(f, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    if (under) this.side(f, [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]);
  }
  /** A beam on a wall (y 0, its outside towards -y) from one place on it to another. */
  beam(f: Frame, [x0, z0]: [number, number], [x1, z1]: [number, number], wide: number, out: number) {
    const long = Math.hypot(x1 - x0, z1 - z0) || 1, u = (-(z1 - z0) / long) * wide / 2, v = ((x1 - x0) / long) * wide / 2;
    const at = (x: number, z: number, y: number): Vec3 => [x, y, z], ring: [number, number][] = [[x0 - u, z0 - v], [x1 - u, z1 - v], [x1 + u, z1 + v], [x0 + u, z0 + v]];
    this.side(f, ...ring.map(([x, z]) => at(x, z, -out)));
    ring.forEach(([x, z], i) => { const [p, q] = ring[(i + 1) % 4]!; this.side(f, at(x, z, 0.02), at(p, q, 0.02), at(p, q, -out), at(x, z, -out)); });
  }
}
type Bins = Record<string, Bin>;
interface Look { wall: Bin; roof: Bin; paint: Bin; pitch: number; beams: boolean; shutters: boolean; lights: () => number; bins: Bins }
const OVER = 0.42, COURSE = 0.34;

/** One slope of a roof, in rows of tiles: from its foot (y 0, towards -y) up over `run` metres, this wide at its foot and at its top. */
function slope(roof: Bin, f: Frame, foot: number, top: number, run: number, rise: number) {
  const rows = Math.max(2, Math.round(Math.hypot(run, rise) / COURSE)), lip = 0.045;
  for (let k = 0; k < rows; k++) {
    const a = k / rows, b = (k + 1) / rows, wa = foot + (top - foot) * a, wb = foot + (top - foot) * b, za = rise * a, zb = rise * b;
    roof.side(f, [-wa, run * a, za - 0.02], [wa, run * a, za - 0.02], [wa, run * a, za + lip], [-wa, run * a, za + lip]);
    roof.side(f, [-wa, run * a, za + lip], [wa, run * a, za + lip], [wb, run * b, zb], [-wb, run * b, zb]);
    roof.side(f, [wa, run * a, za - 0.02], [wb, run * b, zb - 0.02], [wa, run * a, za + lip]);
    roof.side(f, [-wa, run * a, za + lip], [-wb, run * b, zb - 0.02], [-wa, run * a, za - 0.02]);
  }
  // From below, at the eaves.
  roof.side(f, [-foot, 0, -0.03], [-top, run, rise - 0.03], [top, run, rise - 0.03], [foot, 0, -0.03]);
}
/** Four walls under a roof whose ridge runs along x: `wide` and `deep` in metres, its eaves this high. Its middle is the frame's. Returns how high the ridge is. */
function body(l: Look, f: Frame, wide: number, deep: number, eaves: number, from: number, hip = false): number {
  const w = wide / 2, d = deep / 2, up = d * l.pitch, run = d + OVER, rise = run * l.pitch, foot = eaves - OVER * l.pitch + 0.06;
  const { wall, roof } = l;
  wall.side(f, [-w, -d, from], [w, -d, from], [w, -d, eaves], [-w, -d, eaves]);
  wall.side(f, [w, d, from], [-w, d, from], [-w, d, eaves], [w, d, eaves]);
  if (hip && w > d) {
    wall.side(f, [w, -d, from], [w, d, from], [w, d, eaves], [w, -d, eaves]);
    wall.side(f, [-w, d, from], [-w, -d, from], [-w, -d, eaves], [-w, d, eaves]);
    for (const turn of [0, Math.PI]) {
      slope(roof, within(within(f, 0, 0, turn), 0, -run, 0, foot), w + OVER, w - d, run, rise);
      slope(roof, within(within(f, 0, 0, turn + Math.PI / 2), 0, -w - OVER, 0, foot), d + OVER, 0, run, rise);
    }
    // Each slope starts at its own eaves.
    return foot + rise;
  }
  wall.side(f, [w, -d, from], [w, d, from], [w, d, eaves], [w, 0, eaves + up], [w, -d, eaves]);
  wall.side(f, [-w, d, from], [-w, -d, from], [-w, -d, eaves], [-w, 0, eaves + up], [-w, d, eaves]);
  const past = w + OVER * 0.7;
  for (const turn of [0, Math.PI]) {
    const g = within(f, 0, 0, turn);
    slope(roof, within(g, 0, -run, 0, foot), past, past, run, rise);
    // The boards along its ends.
    for (const x of [-past - 0.04, past]) {
      const y0 = -run - 0.02, at = (x1: number, y: number, z: number): Vec3 => [x1, y, z], lo = foot - 0.14, hi = foot + rise - 0.14, a = x, b = x + 0.04;
      l.bins.wood!.side(g, at(b, y0, lo), at(b, 0, hi), at(b, 0, hi + 0.2), at(b, y0, lo + 0.2));
      l.bins.wood!.side(g, at(a, 0, hi), at(a, y0, lo), at(a, y0, lo + 0.2), at(a, 0, hi + 0.2));
      l.bins.wood!.side(g, at(a, y0, lo), at(b, y0, lo), at(b, y0, lo + 0.2), at(a, y0, lo + 0.2));
      l.bins.wood!.side(g, at(a, y0, lo + 0.2), at(b, y0, lo + 0.2), at(b, 0, hi + 0.2), at(a, 0, hi + 0.2));
      l.bins.wood!.side(g, at(b, y0, lo), at(a, y0, lo), at(a, 0, hi), at(b, 0, hi));
    }
  }
  roof.block(f, [-past, -0.09, foot + rise - 0.05], [past, 0.09, foot + rise + 0.09]);
  return foot + rise;
}
/** A window in a wall (y 0, its outside towards -y), its middle at x and its sill at z. */
function window(l: Look, f: Frame, x: number, z: number, w: number, h: number, shutters = l.shutters) {
  const { frames, glass, lit, stone } = l.bins, a = x - w / 2, b = x + w / 2, bar = 0.06;
  (l.lights() < 0.62 ? lit! : glass!).side(f, [a, -0.015, z], [b, -0.015, z], [b, -0.015, z + h], [a, -0.015, z + h]);
  for (const [p, q] of [[[a - bar, -0.05, z - bar], [a, 0, z + h + bar]], [[b, -0.05, z - bar], [b + bar, 0, z + h + bar]], [[a, -0.05, z + h], [b, 0, z + h + bar]], [[a, -0.05, z - bar], [b, 0, z]]] as [Vec3, Vec3][]) frames!.block(f, p, q, true);
  frames!.block(f, [x - 0.02, -0.035, z], [x + 0.02, 0, z + h]);
  if (h > 0.8) frames!.block(f, [a, -0.035, z + h * 0.62], [b, 0, z + h * 0.62 + 0.035], true);
  stone!.block(f, [a - 0.12, -0.12, z - bar - 0.07], [b + 0.12, 0, z - bar], true);
  if (shutters) for (const [p, q] of [[a - bar - w * 0.5, a - bar - 0.02], [b + bar + 0.02, b + bar + w * 0.5]] as const) l.paint.block(f, [p, -0.045, z - 0.04], [q, 0, z + h + 0.04], true);
}
function door(l: Look, f: Frame, x: number, z: number, roofed: boolean) {
  const w = 0.98, h = 2.08, { frames, stone, wood, glass } = l.bins;
  l.paint.block(f, [x - w / 2, -0.03, z], [x + w / 2, 0, z + h]);
  glass!.side(f, [x - 0.24, -0.034, z + 1.45], [x + 0.24, -0.034, z + 1.45], [x + 0.24, -0.034, z + 1.86], [x - 0.24, -0.034, z + 1.86]);
  for (const s of [-1, 1]) frames!.block(f, [x + (s * w) / 2 - (s < 0 ? 0.11 : 0), -0.07, z], [x + (s * w) / 2 + (s < 0 ? 0 : 0.11), 0, z + h]);
  frames!.block(f, [x - w / 2 - 0.11, -0.07, z + h], [x + w / 2 + 0.11, 0, z + h + 0.12], true);
  stone!.block(f, [x - 0.8, -0.95, z - 1.4], [x + 0.8, 0.1, z]);
  stone!.block(f, [x - 0.8, -1.3, z - 1.4], [x + 0.8, -0.95, z - 0.17]);
  if (!roofed) return;
  // A small roof over it, on two posts.
  const g = within(f, x, -1.12, 0, z + h + 0.16);
  slope(l.roof, g, 1.0, 1.0, 1.12, 0.5);
  for (const s of [-1, 1]) { wood!.block(f, [x + s * 0.8 - 0.06, -0.95, z - 0.02], [x + s * 0.8 + 0.06, -0.83, z + h + 0.24]); l.wall.side(g, ...(s > 0 ? [[0.96, 0.05, 0], [0.96, 1.12, 0], [0.96, 1.12, 0.47]] : [[-0.96, 1.12, 0], [-0.96, 0.05, 0], [-0.96, 1.12, 0.47]]) as Vec3[]); }
  wood!.block(g, [-0.98, 0.1, -0.12], [0.98, 0.22, 0.04], true);
}
/** Beams on a wall this wide, from one height to another. */
function beams(l: Look, f: Frame, wide: number, from: number, to: number, bays: number, braced = true) {
  const { wood } = l.bins, w = wide / 2 - 0.08;
  wood!.beam(f, [-w - 0.08, from], [w + 0.08, from], 0.18, 0.05);
  wood!.beam(f, [-w - 0.08, to - 0.08], [w + 0.08, to - 0.08], 0.16, 0.05);
  for (let k = 0; k <= bays; k++) wood!.beam(f, [-w + (2 * w * k) / bays, from], [-w + (2 * w * k) / bays, to], 0.15, 0.045);
  if (braced) for (const s of [-1, 1]) wood!.beam(f, [s * w, to - 0.2], [s * (w - Math.min(0.95, wide / bays * 0.8)), from + 0.1], 0.12, 0.04);
}

/** One house, into the bins its materials go to. */
function build(h: House, style: Style, bins: Bins) {
  // Its own chance: one number after another.
  let n = h.chance >>> 0 || 1;
  const p = () => { n = (Math.imul(n ^ (n >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; let v = n; v = Math.imul(v ^ (v >>> 12), 0x297a2d39); return ((v ^ (v >>> 15)) >>> 0) / 2 ** 32; };
  const pick = (k: number) => Math.min(k - 1, Math.floor(p() * k));
  const f: Frame = { x: h.at[0], y: h.at[1], z: h.at[2], c: Math.cos(h.turn), s: Math.sin(h.turn) }, w = h.wide / 2, d = h.deep / 2;
  const floor = 0.32, high = 2.55 + p() * 0.25, eaves = floor + high * h.floors + (h.floors === 1 ? 0.25 : 0), at = (((h.chance >>> 3) % 3) - 1) * h.wide * 0.24;
  const wall = pick(style.walls.length);
  const l: Look = { wall: bins[`walls-${wall}`]!, roof: bins[`roofs-${pick(style.roofs.length)}`]!, paint: bins[`paint-${pick(style.paint.length)}`]!, pitch: 0.72 + p() * 0.5, beams: !style.flat && p() < 0.38, shutters: p() < 0.5, lights: p, bins };
  if (style.flat) return flat(l, f, h, at, high, floor, p);
  bins.stone!.block(f, [-w - 0.07, -d - 0.07, -2], [w + 0.07, d + 0.07, floor]);
  const kind = pick(5), hip = kind === 4 && h.wide > h.deep + 1.6, top = body(l, f, h.wide, h.deep, eaves, floor - 0.05, hip);
  const front = within(f, 0, -d), back = within(f, 0, d, Math.PI), right = within(f, w, 0, Math.PI / 2), left = within(f, -w, 0, -Math.PI / 2);
  // A wing that looks at the street, on the side the door is not.
  const wing = (kind === 0 || kind === 1) && h.wide > 7 ? { x: (at > 0.1 ? -1 : 1) * h.wide * 0.27, wide: Math.min(3.6, h.wide * 0.44), out: 0.9 + p() * 0.8 } : null;
  const doorAt = wing && Math.abs(wing.x - at) < wing.wide / 2 + 0.8 ? -Math.sign(wing.x) * h.wide * 0.22 : at;
  if (wing) {
    const long = wing.out + d, g = within(f, wing.x, -d - wing.out + long / 2, Math.PI / 2), end = within(f, wing.x, -d - wing.out);
    bins.stone!.block(end, [-wing.wide / 2 - 0.07, -0.07, -2], [wing.wide / 2 + 0.07, wing.out + 0.1, floor]);
    body(l, g, long, wing.wide, eaves, floor - 0.05);
    for (let k = 0; k < h.floors; k++) window(l, end, 0, floor + 0.85 + k * high, wing.wide > 3 ? 1.5 : 1.1, 1.25, false);
    window(l, end, 0, eaves + 0.3, 0.6, 0.7, false);
    if (l.beams) beams(l, end, wing.wide, h.floors > 1 ? floor + high : floor + 0.1, eaves, 2);
  }
  door(l, front, doorAt, floor, p() < 0.4);
  // Windows in what is left of each wall, a bay to about two metres.
  const row = (g: Frame, wide: number, z: number, free: (x: number) => boolean, size = 0.95) => { const bays = Math.max(1, Math.round(wide / 2.3)); for (let k = 0; k < bays; k++) { const x = ((k + 0.5) / bays - 0.5) * wide; if (free(x)) window(l, g, x, z, size, 1.2); } };
  for (let k = 0; k < h.floors; k++) {
    const z = floor + 0.88 + k * high;
    row(front, h.wide, z, (x) => (k > 0 || Math.abs(x - doorAt) > 1.45) && (!wing || Math.abs(x - wing.x) > wing.wide / 2 + 0.95));
    row(back, h.wide, z, (x) => k > 0 || Math.abs(x) > 0.3);
    for (const g of [right, left]) row(g, h.deep - 1, z, () => p() < 0.8, 0.85);
  }
  if (!hip) for (const g of [right, left]) if (top - eaves > 2) window(l, g, 0, eaves + 0.35, 0.75, 0.95, false);
  if (l.beams) for (const [g, wide] of [[front, h.wide], [back, h.wide], [right, h.deep], [left, h.deep]] as const) beams(l, g, wide, h.floors > 1 ? floor + high : floor + 0.1, eaves, Math.max(2, Math.round(wide / 1.6)));
  // Dormers in the roof towards the street.
  if (!wing && !hip && l.pitch > 0.85 && p() < 0.65) {
    const many = h.wide > 8 ? 2 : 1;
    for (let k = 0; k < many; k++) {
      const x = many > 1 ? (k - 0.5) * h.wide * 0.5 : 0, y = -d + 0.75, z = eaves + 0.75 * l.pitch, long = 1.9, g = within(f, x, y + long / 2, Math.PI / 2, z - 0.3);
      body({ ...l, pitch: 0.8 }, g, long, 1.35, 1.45, 0);
      window(l, within(f, x, y, 0, z), 0, 0.12, 0.7, 0.85, false);
    }
  }
  // Its chimney, or two.
  for (const side of p() < 0.3 ? [-1, 1] : [p() < 0.5 ? -1 : 1]) {
    const x = side * (hip ? 0.6 : w - 0.75), y = 0.35, s = 0.32;
    bins.stone!.block(f, [x - s, y - s, eaves], [x + s, y + s, top + 0.75]);
    bins.stone!.block(f, [x - s - 0.06, y - s - 0.06, top + 0.75], [x + s + 0.06, y + s + 0.06, top + 0.87], true);
    bins['roofs-0']!.block(f, [x - 0.12, y - 0.12, top + 0.87], [x + 0.12, y + 0.12, top + 1.15]);
  }
  // Something low at its side: where the wood is kept.
  if (kind === 2) {
    const side = p() < 0.5 ? 1 : -1, deep = h.deep * 0.62, out = 2.1, g = within(f, side * (w + out), 0, side > 0 ? Math.PI / 2 : -Math.PI / 2);
    slope(l.roof, within(g, 0, -0.25, 0, 2.05), deep / 2 + 0.2, deep / 2 + 0.2, out + 0.25, 0.85);
    for (const x of [-deep / 2 + 0.1, 0, deep / 2 - 0.1]) bins.wood!.block(g, [x - 0.07, 0, -1.4], [x + 0.07, 0.14, 2.12]);
    for (let k = 0; k < 4; k++) bins.wood!.block(g, [-deep / 2 + 0.4 + k * 0.1, out - 0.75, k * 0.28 - (k ? 0 : 1)], [deep / 2 - 0.4 - k * 0.12, out - 0.05, k * 0.28 + 0.25]);
  }
}
/** Blocks one on another with flat roofs between low walls. */
function flat(l: Look, f: Frame, h: House, at: number, high: number, floor: number, p: () => number) {
  const { wood } = l.bins, w = h.wide / 2, d = h.deep / 2, lip = 0.42, thick = 0.24;
  const cube = (g: Frame, x: number, y: number, from: number, to: number) => {
    l.wall.block(g, [-x, -y, from], [x, y, to]);
    for (const [a, b] of [[[-x, -y, to], [x, -y + thick, to + lip]], [[-x, y - thick, to], [x, y, to + lip]], [[-x, -y + thick, to], [-x + thick, y - thick, to + lip]], [[x - thick, -y + thick, to], [x, y - thick, to + lip]]] as [Vec3, Vec3][]) l.wall.block(g, a, b);
    l.roof.side(g, [-x + thick, -y + thick, to + 0.02], [x - thick, -y + thick, to + 0.02], [x - thick, y - thick, to + 0.02], [-x + thick, y - thick, to + 0.02]);
    // The ends of the beams that carry it.
    for (let k = 0, many = Math.round(x / 0.45); k < many; k++) { const u = ((k + 0.5) / many - 0.5) * 2 * (x - 0.2); wood!.block(g, [u - 0.07, -y - 0.32, to - 0.22], [u + 0.07, -y, to - 0.08], true); }
  };
  const top = floor + high;
  cube(f, w, d, -2, top);
  const front = within(f, 0, -d);
  door(l, front, at, floor, false);
  for (const x of [-0.33, 0, 0.33]) if (Math.abs(x * h.wide - at) > 1.3) window(l, front, x * h.wide, floor + 1.05, 0.7, 0.95);
  for (const g of [within(f, w, 0, Math.PI / 2), within(f, -w, 0, -Math.PI / 2), within(f, 0, d, Math.PI)]) window(l, g, (p() - 0.5) * d, floor + 1.15, 0.65, 0.85);
  if (h.floors > 1 || p() < 0.4) {
    const s = p() < 0.5 ? 1 : -1, x = w * (0.42 + p() * 0.2), g = within(f, s * (w - x), d * 0.16, 0);
    cube(g, x, d * 0.84, top, top + high * 0.95);
    window(l, within(g, 0, -d * 0.84), 0, top + 0.85, 0.75, 1);
    window(l, within(g, s * -x, 0, s * -Math.PI / 2), 0, top + 0.85, 0.7, 0.95);
  }
}

/** All the houses, as one shape for each thing they are made of. */
export function housesMade(houses: readonly House[], style: Style): Map<string, Mesh> {
  const bins: Bins = Object.fromEntries(houseParts(style).map((q) => [q.part, new Bin()]));
  for (const h of houses) build(h, style, bins);
  return new Map(Object.entries(bins).flatMap(([part, b]): [string, Mesh][] => (b.indices.length ? [[part, { positions: b.positions, indices: b.indices }]] : [])));
}
