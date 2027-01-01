/**
 * A home in 3D as a Scene: walls with holes where the openings are, floors, glass and door leaves, stairs, the roof and
 * the furniture, so the same renderer, glTF and "Open in 3D" all work from one place.
 */
import { FLOOR_DEFAULT, type Home, type Level, type Opening, type Vec2, type Wall } from './rooms-format';
import { floorSurface, surfaceRef } from './rooms-surfaces';
import { modelOf, type Stuff } from './rooms-models';
import { DEFAULT_MATERIAL, type Material, type SceneDoc, type SceneObject, type Vec3 } from '../3d/scene-format';
import { FURNITURE, toneColour, type FurnitureKind, type Piece } from './rooms-furniture';
import { along, dot, earClip, frameOf, inside, nearOnSegment, roomsOf, without } from './rooms-walls';
import { roofFaces, roofOver, topsOf, type Faces } from './rooms-roofs';
import { holesIn, railsOf, stairsOf } from './rooms-stairs';
import { doorOf, reachOf, spanOf } from './rooms-plan';

/** The floor's own thickness, under the level. */
export const FLOOR_DEPTH = 0.1;

const WALL_MATERIAL: Material = { colour: '#ece8e1', metal: 0, rough: 0.9 };
const WALL_TOP_MATERIAL: Material = { colour: '#5d564f', metal: 0, rough: 0.9 };
// Partly a pale pane of its own: seen from above there is only ground behind it, and clear glass would look black.
const GLASS: Material = { colour: '#d3e6ef', metal: 0, rough: 0.08, glass: 0.62 };
const DOOR_MATERIAL: Material = { colour: '#b08c62', metal: 0, rough: 0.5, texture: surfaceRef('grain') };
const TRIM_MATERIAL: Material = { colour: '#f7f5f0', metal: 0, rough: 0.45 };
const STEP_MATERIAL: Material = { colour: '#b98a5a', metal: 0, rough: 0.45, texture: surfaceRef('grain') };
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
  /** A square bar between two points, `size` across. */
  bar(a: Vec3, b: Vec3, size: number) {
    const w = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, len = Math.hypot(...w);
    if (len < 1e-6) return;
    const flat = Math.hypot(w[0], w[1]), h = size / 2, base = this.positions.length / 3;
    // Across it, level; and square to both.
    const side: Vec3 = flat > 1e-6 ? [(-w[1] / flat) * h, (w[0] / flat) * h, 0] : [0, h, 0];
    const up: Vec3 = [(w[1] * side[2] - w[2] * side[1]) / len, (w[2] * side[0] - w[0] * side[2]) / len, (w[0] * side[1] - w[1] * side[0]) / len];
    for (const k of [-1, 1]) for (const j of [-1, 1]) for (const p of [a, b]) for (let i = 0; i < 3; i++) this.positions.push(p[i]! + side[i]! * j + up[i]! * k);
    for (const q of BOX_QUADS) this.indices.push(base + q[0], base + q[1], base + q[2], base + q[0], base + q[2], base + q[3]);
  }
  /** The same slab with holes in it: `pieces` are what is left of its top. */
  slabWithHoles(poly: readonly Vec2[], pieces: readonly Vec2[][], holes: readonly Vec2[][], z0: number, z1: number) {
    const put = (pts: readonly Vec3[]) => { const base = this.positions.length / 3; for (const p of pts) this.positions.push(...p); for (let i = 1; i + 1 < pts.length; i++) this.indices.push(base, base + i, base + i + 1); };
    for (const p of pieces) { put(p.map(([x, y]) => [x, y, z1])); put(p.map(([x, y]): Vec3 => [x, y, z0]).reverse()); }
    const side = (a: Vec2, b: Vec2) => put([[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]]);
    poly.forEach((a, i) => side(a, poly[(i + 1) % poly.length]!));
    for (const hole of holes) hole.forEach((a, i) => {
      const b = hole[(i + 1) % hole.length]!, d = [b[0] - a[0], b[1] - a[1]] as const, len = Math.hypot(...d) || 1;
      const beyond: Vec2 = [(a[0] + b[0]) / 2 + (d[1] / len) * 0.01, (a[1] + b[1]) / 2 - (d[0] / len) * 0.01];
      if (inside(beyond, poly) && !holes.some((h) => h !== hole && inside(beyond, h))) side(b, a);
    });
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
 * walls behind the rooms stand. With an `only` level, those of the levels under it stand too.
 */
export function wallsInTheWay(home: Home, round: number, only?: string): Map<string, number> {
  const a = (round * Math.PI) / 180, eye: Vec2 = [Math.cos(a), Math.sin(a)], out = new Map<string, number>();
  for (const level of home.levels.filter((l) => !only || l.id === only)) {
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

/** Triangles as a mesh: their corners as they are, so each keeps its own face. */
const meshOf = (f: Faces): Pick<MeshOut, 'positions' | 'indices'> => ({ positions: f.corners, indices: Array.from({ length: f.corners.length / 3 }, (_, i) => i) });

/** The roof over the home (or over its levels lower than `under`): its tiles, its white edges and underside, and the walls that close its ends. */
function roofObjects(home: Home, under = Infinity): SceneObject[] {
  const { roof } = home;
  if (!roof) return [];
  const tiles: Faces = { corners: [] }, edges: Faces = { corners: [] }, walls: Faces = { corners: [] };
  for (const top of topsOf(home).filter((t) => t.level.z < under)) {
    const f = roofFaces(roofOver(top, roof));
    for (const [to, from] of [[tiles, f.tiles], [edges, f.edges], [walls, f.walls]] as const) for (const v of from.corners) to.corners.push(v);
  }
  const made: [string, string, Faces, Material][] = [['roof', 'Roof', tiles, { ...DEFAULT_MATERIAL, colour: roof.colour, rough: 0.85 }], ['roof-edges', 'Roof edges', edges, TRIM_MATERIAL], ['roof-walls', 'Walls under the roof', walls, WALL_MATERIAL]];
  return made.filter(([, , f]) => f.corners.length).map(([id, name, f, material]) => objectOf(id, name, meshOf(f), material));
}

/** Each stairs' steps, the white body under them, and their rails. */
function stairObjects(home: Home): SceneObject[] {
  return stairsOf(home).flatMap(({ stair, lies, above }) => {
    const z = home.levels.find((l) => l.id === stair.level)!.z, steps = new MeshOut(), body = new MeshOut(), posts = new MeshOut(), rail = new MeshOut();
    for (const t of lies.treads) {
      steps.slab(t.poly, z + t.z - 0.04, z + t.z);
      if (!lies.pole) body.slab(t.poly, z + Math.max(0, t.z - lies.rise - (t.landing ? 0.06 : 0.14)), z + t.z - 0.04);
    }
    const height = lies.steps * lies.rise;
    if (lies.pole) body.box([lies.pole[0], lies.pole[1]], [1, 0], [-0.05, 0.05], [-0.05, 0.05], [z, z + height + 0.95]);
    for (const r of railsOf(home, stair, lies, above)) {
      rail.bar([r.from[0], r.from[1], z + r.from[2] + 0.92], [r.to[0], r.to[1], z + r.to[2] + 0.92], 0.045);
      for (let i = 0; i <= r.posts; i++) { const u = i / r.posts, at = (k: 0 | 1 | 2) => r.from[k] + (r.to[k] - r.from[k]) * u; posts.bar([at(0), at(1), z + at(2) - 0.02], [at(0), at(1), z + at(2) + 0.91], 0.018); }
    }
    const made: [string, string, MeshOut, Material][] = [['', 'Stairs', steps, STEP_MATERIAL], ['-body', 'Under the stairs', body, TRIM_MATERIAL], ['-rail', 'Stair rail', rail, STEP_MATERIAL], ['-posts', 'Stair rail posts', posts, TRIM_MATERIAL]];
    return made.filter(([, , m]) => !m.empty).map(([end, name, m, material]) => objectOf(`stairs-${stair.id}${end}`, name, m, material));
  });
}

/** The home without the levels over one of them, as if they were lifted off. */
function upTo(home: Home, level: Level): Home {
  const gone = new Set(home.levels.filter((l) => l.z > level.z).map((l) => l.id));
  return { ...home, walls: home.walls.filter((w) => !gone.has(w.level)), rooms: home.rooms.filter((r) => !gone.has(r.level)), furniture: home.furniture.filter((f) => !gone.has(f.level)), stairs: home.stairs.filter((s) => !gone.has(s.level)) };
}

/** How far up a wall goes: to the floor of a level that stands on it, so no gap shows between the two from outside. */
function heightOf(home: Home, w: Wall, level: Level): number {
  if (w.height !== undefined) return w.height;
  const next = home.levels.filter((l) => l.z >= level.z + level.height).sort((a, b) => a.z - b.z)[0];
  if (!next || next.z - level.z - level.height > 1) return level.height;
  const mid = along(frameOf(w), frameOf(w).len / 2);
  return home.walls.some((o) => o.level === next.id && nearOnSegment(mid, o.a, o.b).d < o.thickness / 2 + 0.05) || roomsOf(home, next.id).some((r) => inside(mid, r.outline)) ? next.z - level.z : level.height;
}

export interface SceneLook { /** The highest level seen, by its id: those over it are lifted off. */ upTo?: string; /** Walls cut down, to a height in metres; the roof is off the highest level then. */ cut?: ReadonlyMap<string, number>; /** The ground's color, when the home stands on some. */ ground?: string }

/**
 * The home as a Scene: every level's walls (one object a wall, holes where its doors and windows are), each room's floor
 * laid in what its colour is known by, frames and glass in the windows, doors standing open, stairs with the hole over
 * them, the roof, the furniture and its lamps, a sun and a camera looking down across it.
 */
export function toScene(whole: Home, look: SceneLook = {}): SceneDoc {
  const last = whole.levels.find((l) => l.id === look.upTo), home = last ? upTo(whole, last) : whole;
  const objects: SceneObject[] = [];
  const levelZ = new Map(home.levels.map((l) => [l.id, l]));
  for (const level of home.levels) {
    const holes = holesIn(home, level.id);
    for (const room of roomsOf(home, level.id)) {
      const m = new MeshOut(), tris = holes.length ? earClip(room.floor) : [];
      const whole = Array.from({ length: tris.length / 3 }, (_, k) => [0, 1, 2].map((c) => room.floor[tris[k * 3 + c]!]!)), left = holes.reduce((some, hole) => without(some, hole), whole);
      if (left.some((p, i) => p !== whole[i])) m.slabWithHoles(room.floor, left, holes, level.z - FLOOR_DEPTH, level.z);
      else m.slab(room.floor, level.z - FLOOR_DEPTH, level.z);
      const name = room.label?.name ?? 'Room', surface = floorSurface(room.label?.floor);
      objects.push(objectOf(`floor-${room.label?.id ?? objects.length}`, `${name} floor`, m, { ...DEFAULT_MATERIAL, colour: room.label?.floor ?? FLOOR_DEFAULT, rough: surface === 'pile' ? 1 : surface === 'tiles' ? 0.3 : 0.45, ...(surface ? { texture: surfaceRef(surface) } : {}) }));
    }
  }
  // Seen from above into the rooms, the tops of the walls are drawn dark, as a plan draws what it cuts through.
  const tops = new MeshOut(), ground = Math.min(...home.levels.map((l) => l.z));
  for (const w of home.walls) {
    const level = levelZ.get(w.level);
    if (!level) continue;
    const f = frameOf(w), h = w.thickness / 2, full = heightOf(home, w, level), height = Math.min(full, look.cut?.get(w.id) ?? full);
    const mine = home.openings.filter((o) => o.wall === w.id);
    const m = new MeshOut();
    const reach = reachOf(home, w);
    for (const p of wallPieces(f.len, reach, height, mine)) {
      m.box(f.o, f.d, p.u, [-h, h], [level.z + p.z[0], level.z + p.z[1]]);
      if (look.cut && p.z[1] >= height - 1e-6) tops.box(f.o, f.d, p.u, [-h, h], [level.z + height, level.z + height + 0.004]);
    }
    // The lowest walls stand on the ground, a floor's thickness down, so no line of light shows under them.
    if (level.z === ground) m.box(f.o, f.d, [-reach[0], f.len + reach[1]], [-h, h], [level.z - FLOOR_DEPTH, level.z]);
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
  objects.push(...stairObjects(home), ...roofObjects(home, look.cut ? last?.z ?? -Infinity : undefined));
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
