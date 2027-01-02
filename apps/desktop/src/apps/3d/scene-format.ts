/**
 * 3D's file (docs/design/cad-and-3d.md): a 3D scene as JSON in `scene/<folder>/<name>.json`. Metres, z up, as Blender.
 * Objects are shapes made from a few numbers (cube, sphere, cylinder, cone, torus, plane), meshes brought in from glTF
 * (their corners kept in the file), lights and cameras. Each has a place (`at`), a turn in degrees about x, y and z
 * (applied x first, then y, then z, as Blender's XYZ) and a scale. The window draws it (scene-view.ts); glTF goes out
 * and comes in through scene-gltf.ts.
 */

import { readCharacters, writeCharacters, type Character } from './scene-character';
import { bodyFor, partsOf, readPerson, writePerson, type Person, type Stands } from './scene-people';
import { readPlaces, type Place } from './scene-places';
import { readWeather, setHour, type Falls } from './scene-weather';
import { partsOfWorld, readWorlds, writeWorld, type PlacePart, type World } from './scene-worlds';
import { readSurface, type Surface } from './scene-surface';
import { madePictures, readRecipe, type Recipe } from './scene-made';
import { letterShapes, lineShapes } from './scene-letter-shapes';
import { readHair, type Hair } from './scene-hair';
import { readAnimation, readFall, readHang, readKeys, type Animation, type Fall, type Hang, type Key, type Run } from './scene-anim';
import { apartId } from '../../common/basics/apart-id';

export type Vec3 = [number, number, number];
export type ObjectKind = 'cube' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane' | 'text' | 'line' | 'mesh' | 'person' | 'light' | 'camera';
export type LightKind = 'sun' | 'point' | 'spot' | 'area';
/** What is all round the scene: one plain color, a photographer's studio (soft boxes for shiny things to show), or a day's sky under the scene's sun. */
/** One of an object's own three ways. */
export type Way = 'x' | 'y' | 'z';
export type SkyKind = 'plain' | 'studio' | 'day';

export interface Material {
  colour: string;
  /** 0 (plastic, paint, wood) to 1 (metal). */
  metal: number;
  /** 0 (mirror) to 1 (chalk). */
  rough: number;
  /** Light it gives off, 0 to 10. */
  emit?: number;
  /** 0 (solid) to 1 (clear glass, tinted by its colour); seen in the Rendered look. */
  glass?: number;
  /** A clear, shiny coat over it, as on car paint or lacquer, 0 to 1; seen in the Rendered look. */
  coat?: number;
  /** A picture over its surface (its colour tints it): the picture's place among the scene's files, as `attach` gave it. */
  texture?: string;
  /** What is see-through in its picture is not there: a leaf, a lock of hair. */
  cut?: true;
  /** What it is like close by: grain, joints, threads (scene-surface.ts). */
  surface?: Surface;
  /** How far light goes into it and comes out again beside where it went in, 0 to 1: skin, wax, marble. */
  soft?: number;
  /** How deep its picture is felt: bright parts stand higher, 0 to 1. */
  relief?: number;
  /** A picture of its bumps (a normal map as OpenGL and glTF have it, green up) and one of its shine (glTF's: green how rough, blue how much metal, each times the number above), laid as `texture` is. */
  bumps?: string;
  shine?: string;
  /** Made by rule (scene-made.ts): its three pictures come from this, and go with it. */
  made?: Recipe;
  /** What it is made of is strands that run down its picture's place, as hair does: light runs along them. */
  strands?: true;
}

/**
 * A modifier changes an object's shape without changing its corners, as Blender's do, one after another down the list:
 * the mirror copies it across its own x, y or z (through its middle); the array repeats it `count` times, each copy
 * `offset` of its own size further on; subdivision smooths it, each level cutting every face into four; solidify gives
 * a thin surface thickness, inwards; bevel rounds every edge sharper than `angle` degrees, `width` metres across in
 * `segments` faces; combine joins other shapes to it, cuts them out of it or keeps only where they overlap (the parts
 * stay in the modifier, so a hole can be moved or taken out again). The rest bend the shape out of the one it has, in
 * metres (scene-reshape.ts): bend and twist turn it through `angle` degrees along its length, `toward` (degrees round
 * that length) the way it bends; taper makes its far end `end` times as wide, its middle fuller by `bulge`; bumps are
 * hills `height` high and `size` apart; smooth evens it out; ball draws it towards a ball by `amount`; fewer leaves
 * `keep` of its triangles; even gives it a new skin of pieces `size` across; wire leaves its edges, as rods. `on: false` leaves it in the list but not used.
 */
export type Modifier =
  | { type: 'mirror'; axes: [boolean, boolean, boolean]; merge: boolean; on?: false }
  | { type: 'array'; count: number; offset: Vec3; /** In a ring this wide (its radius), its middle straight ahead (+y): `offset` rests. */ ring?: number; on?: false }
  | { type: 'subdivide'; levels: number; on?: false }
  | { type: 'solidify'; thickness: number; on?: false }
  | { type: 'bevel'; width: number; segments: number; angle: number; on?: false }
  | { type: 'bend'; along: Way; angle: number; toward: number; on?: false }
  | { type: 'twist'; along: Way; angle: number; on?: false }
  | { type: 'taper'; along: Way; end: number; bulge: number; on?: false }
  | { type: 'bumps'; height: number; size: number; seed: number; on?: false }
  | { type: 'smooth'; amount: number; times: number; on?: false }
  | { type: 'ball'; amount: number; on?: false }
  | { type: 'fewer'; keep: number; on?: false }
  | { type: 'even'; size: number; on?: false }
  | { type: 'wire'; thick: number; on?: false }
  | { type: 'combine'; op: SolidOp; with: SolidPart[]; from: Vec3; on?: false };
/** What combine does with its parts: one shape of them all, holes where they are, or only what they share with it. */
export type SolidOp = 'join' | 'cut' | 'overlap';
/**
 * A shape inside a combine modifier. Its place and turn are from the object's own middle and turn, in metres while the
 * object's scale is the modifier's `from`: an object scaled since takes its holes with it.
 */
export type SolidPart = Omit<SceneObject, 'id'>;
export type ModifierType = Modifier['type'];
export const MODIFIER_NAMES: Record<ModifierType, string> = { mirror: 'Mirror', array: 'Array', subdivide: 'Subdivision surface', solidify: 'Solidify', bevel: 'Bevel', bend: 'Bend', twist: 'Twist', taper: 'Taper', bumps: 'Bumps', smooth: 'Smooth', ball: 'Towards a ball', fewer: 'Fewer faces', even: 'Even skin', wire: 'Wire', combine: 'Joined and cut' };
/** These work in metres, so what they make depends on how the object is stretched. */
export const IN_METRES: ReadonlySet<ModifierType> = new Set(['bend', 'twist', 'taper', 'bumps', 'smooth', 'ball', 'fewer', 'even', 'wire']);
export const SOLID_NAMES: Record<SolidOp, string> = { join: 'Joined', cut: 'Cut out', overlap: 'Overlap with' };
/** Most shapes one combine modifier takes, and how deep one may sit in another. */
export const MAX_PARTS = 64;
const MAX_DEEP = 6;
export const MAX_MODIFIERS = 8;
export const MAX_SUBDIVIDE = 4;

/** The fonts words can stand in: this computer's own, by what they look like. */
export type LetterStyle = 'sans' | 'serif' | 'heavy' | 'script' | 'mono';
export const LETTER_STYLES: { value: LetterStyle; label: string }[] = [{ value: 'sans', label: 'Plain' }, { value: 'serif', label: 'Serif' }, { value: 'heavy', label: 'Heavy' }, { value: 'script', label: 'Handwritten' }, { value: 'mono', label: 'Typewriter' }];
/** Words with depth: how tall a capital is, how deep they are and how wide their rounded edges, in metres. */
export interface Letters { text: string; style: LetterStyle; height: number; depth: number; round?: number }
export const MAX_LETTERS = 200;

/** A place a line goes through, from the object's middle, in metres: smoothly, or with a sharp turn; `wide` times as thick there. */
export interface LinePoint { at: Vec3; sharp?: true; wide?: number }
/**
 * A line as a shape: a pipe `thick` across; a ribbon `width` wide; turned round the object's own z with a wall `thick`
 * (only how far from z and how high each point is counts); or its outline seen from above, filled, `thick` deep.
 */
export interface Line { points: LinePoint[]; form: 'pipe' | 'ribbon' | 'turned' | 'flat'; thick: number; width?: number; /** It comes round to where it began. */ closed?: true }
export const MAX_LINE_POINTS = 500;

/** The places one shape stands in: eight numbers a copy, its turn (a quaternion, x y z w), its place and its size. `key` is another for every list made. */
export interface Copies { count: number; data: Float32Array; key: string }
export interface SceneObject {
  id: string;
  name: string;
  kind: ObjectKind;
  at: Vec3;
  turn: Vec3;
  scale: Vec3;
  material?: Material;
  /** Shaded smooth (normals shared at corners) rather than flat. */
  smooth?: boolean;
  hidden?: boolean;
  /** The group it belongs to, by name: objects with the same one are chosen, moved and copied together. */
  group?: string;
  /** `size` is how large the light is in metres (across, for an area light; for a sun, in degrees): the larger, the softer its shadows. */
  light?: { type: LightKind; power: number; colour: string; size?: number };
  /** `fstop` blurs what is out of focus (the smaller, the more; none when missing), `focus` metres from the lens (what is in the middle, when missing); `exposure` in stops; `shutter` how much of the time between two frames it is open (0 to 1), which blurs what moves in rendered pictures and films. */
  camera?: { lens: number; fstop?: number; focus?: number; exposure?: number; shutter?: number };
  /** A mesh's own corners (x y z …) and triangles (corner numbers, three at a time); `uvs` (u v …, v down as glTF's) place a picture on it. */
  mesh?: { positions: number[]; indices: number[]; uvs?: number[]; /** For hair: the triangle of what it grows on that each strand grows from. Never in the file. */ roots?: Uint32Array; faces?: number[]; /** The corner each one is shaded as one with, where a picture's seam parts them. Never in the file. */ round?: number[]; /** Added to the way each corner faces, where its own triangles are not all there is of the surface. Never in the file. */ lean?: Float32Array; /** How far each corner is kept from the sculpting brushes, 0 to 1 (scene-sculpt.ts). */ masked?: number[]; /** Shown darker by as much: what is masked, while sculpting. Never in the file. */ dark?: number[]; /** Where each corner was before it was bent or hung, from the object's own middle, so that a surface's pattern goes along. Never in the file. */ rest?: ArrayLike<number>; /** Its normals, and a name that says it all, when it was worked out elsewhere (scene-hair.ts). Never in the file. */ normals?: Float32Array; key?: string };
  /** One part of a person (scene-people.ts): the skin, the hair, a shirt. The file has the person on its character instead. */
  person?: { who: Person; part: string };
  /** Where its shape stands, many times over (scene-copies.ts): each copy goes by its own place first, then by the object's. Never in the file. */
  copies?: Copies;
  /** One of the things a place made by rule is drawn as (scene-worlds.ts). The file has the place's rules instead. */
  place?: PlacePart;
  /** The words of a `text` object (scene-letters.ts makes their shape). */
  letters?: Letters;
  /** The points of a `line` object and what stands along them (scene-line.ts makes its shape). */
  line?: Line;
  /** What changes its shape, top first (not for lights and cameras). */
  modifiers?: Modifier[];
  /** Its place, turn and scale at chosen frames (scene-anim.ts); with keys, `at`, `turn` and `scale` are where it was last seen. */
  keys?: Key[];
  /** It falls, rolls and bounces from where it stands at the first frame (scene-falls.ts); its keys rest meanwhile. */
  falls?: Fall;
  /** It hangs and folds like cloth, or swings like a rope, from how it stands at the first frame (scene-cloth.ts). */
  hangs?: Hang;
  /** Hair or fur that grows on it (scene-hair.ts). */
  hair?: Hair;
  /** It is the hair of this object, there only while the scene is drawn. */
  hairOf?: string;
}

export interface SceneDoc {
  version: 1;
  /** The light all round: its colour and how strong (0 to 2). */
  world: { colour: string; strength: number; sky?: SkyKind; /** Mist, from none (0, or missing) to thick (1): in the Lit and Rendered looks. */ mist?: number; /** How much of the sky is cloud, 0 to 1, and what falls from it (scene-weather.ts). */ clouds?: number; falls?: Falls; /** The second of the film it is, for what falls. Never in the file. */ second?: number };
  objects: SceneObject[];
  /** The camera a picture is taken through. */
  camera?: string;
  /** Frames a second, and the frames it runs from and to (Blender's 24, 1 and 120 when missing). */
  animation?: Animation;
  /** Groups with bones in them, and how they move (scene-character.ts). */
  characters?: Character[];
  /** Plants, stones and the like that grow over the ground (scene-places.ts): each a group as the pattern, and where. */
  places?: Place[];
  /** Places made by rule (scene-worlds.ts): the land, water, paths and plants of a few numbers. In the file they are among `places`. */
  worlds?: World[];
  /** Where what falls goes, once worked out (scene-falls.ts). Never in the file. */
  run?: Run;
}

/** How large a light is when the file does not say: a lamp's bulb, a square metre, the sun's half degree. */
export const lightSize = (l: { type: LightKind; size?: number }): number => l.size ?? (l.type === 'sun' ? 0.5 : l.type === 'area' ? 1 : 0.2);

export const DEFAULT_MATERIAL: Material = { colour: '#c8c8c8', metal: 0, rough: 0.5 };
export const KIND_NAMES: Record<ObjectKind, string> = { cube: 'Cube', sphere: 'Sphere', cylinder: 'Cylinder', cone: 'Cone', torus: 'Torus', plane: 'Plane', text: 'Letters', line: 'Line', mesh: 'Mesh', person: 'Person', light: 'Light', camera: 'Camera' };
const KINDS: readonly ObjectKind[] = (Object.keys(KIND_NAMES) as ObjectKind[]).filter((k) => k !== 'person');
/** Most corners a brought-in mesh may have. */
export const MAX_MESH_CORNERS = 300_000;

const num = (v: unknown, d: number, lo = -1e6, hi = 1e6) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const vec = (v: unknown, d: Vec3): Vec3 => (Array.isArray(v) && v.length === 3 ? [num(v[0], d[0]), num(v[1], d[1]), num(v[2], d[2])] : [...d]);
const way = (v: unknown): Way => (v === 'x' || v === 'y' ? v : 'z');
const colour = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);

/** A modifier as the file has it, or null when it is not one Scene knows. */
export function readModifier(v: unknown, scale: Vec3 = [1, 1, 1], deep = 0): Modifier | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  const off = r.on === false ? { on: false as const } : {};
  switch (r.type) {
    case 'mirror': {
      const a = Array.isArray(r.axes) ? r.axes : [true, false, false];
      return { type: 'mirror', axes: [a[0] === true, a[1] === true, a[2] === true], merge: r.merge !== false, ...off };
    }
    case 'array': return { type: 'array', count: Math.round(num(r.count, 2, 1, 100)), offset: vec(r.offset, [1, 0, 0]).map((x) => Math.max(-100, Math.min(100, x))) as Vec3, ...(num(r.ring, 0) > 0 ? { ring: num(r.ring, 0, 0, 1000) } : {}), ...off };
    case 'subdivide': return { type: 'subdivide', levels: Math.round(num(r.levels, 1, 0, MAX_SUBDIVIDE)), ...off };
    case 'solidify': return { type: 'solidify', thickness: num(r.thickness, 0.01, -10, 10), ...off };
    case 'bevel': return { type: 'bevel', width: num(r.width, 0.1, 0, 10), segments: Math.round(num(r.segments, 1, 1, 12)), angle: num(r.angle, 30, 0, 180), ...off };
    case 'bend': return { type: 'bend', along: way(r.along), angle: num(r.angle, 45, -720, 720), toward: num(r.toward, 0, -360, 360), ...off };
    case 'twist': return { type: 'twist', along: way(r.along), angle: num(r.angle, 90, -3600, 3600), ...off };
    case 'taper': return { type: 'taper', along: way(r.along), end: num(r.end, 0.5, 0, 10), bulge: num(r.bulge, 0, -1, 5), ...off };
    case 'bumps': return { type: 'bumps', height: num(r.height, 0.1, -100, 100), size: num(r.size, 0.5, 0.001, 1000), seed: Math.round(num(r.seed, 0, 0, 9999)), ...off };
    case 'smooth': return { type: 'smooth', amount: num(r.amount, 0.5, 0, 1), times: Math.round(num(r.times, 5, 0, 100)), ...off };
    case 'ball': return { type: 'ball', amount: num(r.amount, 0.5, -1, 1), ...off };
    case 'fewer': return { type: 'fewer', keep: num(r.keep, 0.5, 0.001, 1), ...off };
    case 'even': return { type: 'even', size: num(r.size, 0.05, 0.0005, 1000), ...off };
    case 'wire': return { type: 'wire', thick: num(r.thick, 0.02, 0.0001, 100), ...off };
    case 'combine': {
      if (deep >= MAX_DEEP || !Array.isArray(r.with)) return null;
      const parts = r.with.slice(0, MAX_PARTS).map((p) => readObject(p, new Set(), deep + 1)).filter((p): p is SceneObject => p !== null && p.kind !== 'light' && p.kind !== 'camera')
        .map(({ id: _id, group: _group, keys: _keys, hidden: _hidden, falls: _falls, hangs: _hangs, hair: _hair, ...part }): SolidPart => part);
      const from = vec(r.from, scale).map((v) => Math.max(1e-6, Math.abs(v))) as Vec3;
      return parts.length ? { type: 'combine', op: r.op === 'join' || r.op === 'overlap' ? r.op : 'cut', with: parts, from, ...off } : null;
    }
    default: return null;
  }
}

/** A new modifier with Blender's starting numbers, those in metres made to suit a shape of this `size`. */
export function newModifier(type: Exclude<ModifierType, 'combine'>, size: Vec3 = [2, 2, 2]): Modifier {
  const long = Math.max(...size.map(Math.abs)) || 1, along = (['z', 'x', 'y'] as const).find((w) => size['xyz'.indexOf(w)]! >= long * 0.999) ?? 'z';
  const near = (v: number) => Number(v.toPrecision(1));
  switch (type) {
    case 'mirror': return { type, axes: [true, false, false], merge: true };
    case 'array': return { type, count: 2, offset: [1, 0, 0] };
    case 'subdivide': return { type, levels: 1 };
    case 'solidify': return { type, thickness: 0.01 };
    case 'bevel': return { type, width: 0.1, segments: 1, angle: 30 };
    case 'bend': return { type, along, angle: 45, toward: 0 };
    case 'twist': return { type, along, angle: 90 };
    case 'taper': return { type, along, end: 0.5, bulge: 0 };
    case 'bumps': return { type, height: near(long / 12), size: near(long / 4), seed: 0 };
    case 'smooth': return { type, amount: 0.5, times: 5 };
    case 'ball': return { type, amount: 0.5 };
    case 'fewer': return { type, keep: 0.5 };
    case 'even': return { type, size: near(long / 40) };
    case 'wire': return { type, thick: near(long / 60) };
  }
}

/** The pictures a material shows: its colors, its bumps and its shine. */
export const PICTURED = ['texture', 'bumps', 'shine'] as const;
export const picturesOf = (m: Material | undefined): string[] => PICTURED.flatMap((k) => (m?.[k] ? [m[k]] : []));

/** A picture's place among the scene's files: a plain relative path, never out of the workspace. */
const goodRef = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 300 && !v.split(/[\\/]/).includes('..') && !/^[\\/]|^[a-z]+:/i.test(v);

let made = 0;
/** An id no object in `objects` has. */
export function freshId(objects: readonly { id: string }[]): string {
  return apartId('o', (made += 1), new Set(objects.map((o) => o.id)));
}

/** A name like `base`, or `base.001` and on as Blender numbers them, that no object has. */
export function freshName(objects: readonly { name: string }[], base: string): string {
  const taken = new Set(objects.map((o) => o.name));
  if (!taken.has(base)) return base;
  const stem = base.replace(/\.\d{3}$/, '');
  for (let n = 1; ; n++) { const name = `${stem}.${String(n).padStart(3, '0')}`; if (!taken.has(name)) return name; }
}

/** A material made by rule, with the pictures its recipe comes to. */
export const madeMaterial = (made: Recipe, also: Partial<Material> = {}): Material => ({ colour: '#ffffff', metal: 1, rough: 1, ...also, made, ...madePictures(made) });
/** As the file has it: a recipe's pictures are not kept. */
const writeMaterial = (m: Material): unknown => (m.made ? { made: m.made, ...(m.emit ? { emit: m.emit } : {}), ...(m.coat ? { coat: m.coat } : {}) } : m);
function readMaterial(v: unknown): Material {
  const m = (v ?? {}) as Record<string, unknown>, surface = readSurface(m.surface);
  const recipe = readRecipe(m.made);
  if (recipe) return madeMaterial(recipe, { ...(num(m.emit, 0, 0, 10) > 0 ? { emit: num(m.emit, 0, 0, 10) } : {}), ...(num(m.coat, 0) > 0 ? { coat: num(m.coat, 0, 0, 1) } : {}) });
  return { colour: colour(m.colour, DEFAULT_MATERIAL.colour), metal: num(m.metal, 0, 0, 1), rough: num(m.rough, 0.5, 0, 1), ...(num(m.emit, 0, 0, 10) > 0 ? { emit: num(m.emit, 0, 0, 10) } : {}), ...(num(m.glass, 0) > 0 ? { glass: num(m.glass, 0, 0, 1) } : {}), ...(num(m.coat, 0) > 0 ? { coat: num(m.coat, 0, 0, 1) } : {}), ...(goodRef(m.texture) ? { texture: m.texture } : {}), ...(m.cut === true ? { cut: true as const } : {}),
    ...(surface ? { surface } : {}), ...(num(m.soft, 0) > 0 ? { soft: num(m.soft, 0, 0, 1) } : {}), ...(num(m.relief, 0) > 0 ? { relief: num(m.relief, 0, 0, 1) } : {}), ...(goodRef(m.bumps) ? { bumps: m.bumps } : {}), ...(goodRef(m.shine) ? { shine: m.shine } : {}), ...(m.strands === true ? { strands: true as const } : {}) };
}
function readObject(o: unknown, seen: Set<string>, deep = 0): SceneObject | null {
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const kind = KINDS.includes(r.kind as ObjectKind) ? (r.kind as ObjectKind) : null;
  if (!kind) return null;
  let id = typeof r.id === 'string' && r.id ? r.id : '';
  if (!id || seen.has(id)) id = freshId([...seen].map((x) => ({ id: x })));
  seen.add(id);
  const out: SceneObject = {
    id, kind,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 80) : KIND_NAMES[kind],
    at: vec(r.at, [0, 0, 0]), turn: vec(r.turn, [0, 0, 0]), scale: vec(r.scale, [1, 1, 1]),
  };
  if (kind === 'light') {
    const l = (r.light ?? {}) as Record<string, unknown>;
    const type: LightKind = l.type === 'point' || l.type === 'spot' || l.type === 'area' ? l.type : 'sun';
    out.light = { type, power: num(l.power, type === 'sun' ? 3 : 1000, 0, 1e6), colour: colour(l.colour, '#ffffff'), ...(typeof l.size === 'number' ? { size: num(l.size, 0.2, 0, 100) } : {}) };
  } else if (kind === 'camera') {
    const c = (r.camera ?? {}) as Record<string, unknown>;
    out.camera = {
      lens: num(c.lens, 50, 1, 500), ...(num(c.shutter, 0) > 0 ? { shutter: num(c.shutter, 0, 0, 1) } : {}), ...(num(c.fstop, 0) > 0 ? { fstop: num(c.fstop, 0, 0.1, 64) } : {}), ...(num(c.focus, 0) > 0 ? { focus: num(c.focus, 0, 0.001, 1e5) } : {}),
      ...(num(c.exposure, 0) !== 0 ? { exposure: num(c.exposure, 0, -10, 10) } : {}),
    };
  } else {
    out.material = readMaterial(r.material);
    if (r.smooth === true) out.smooth = true;
  }
  if (kind === 'text') {
    const l = (r.letters ?? {}) as Record<string, unknown>, text = typeof l.text === 'string' ? [...l.text.replace(/\r/g, '')].slice(0, MAX_LETTERS).join('') : '';
    if (!text.trim()) return null;
    out.letters = { text, style: LETTER_STYLES.find((s) => s.value === l.style)?.value ?? 'sans', height: num(l.height, 1, 0.001, 100), depth: num(l.depth, 0.25, 0.0005, 100), ...(num(l.round, 0) > 0 ? { round: num(l.round, 0, 0, 10) } : {}) };
  }
  if (kind === 'line') {
    const l = (r.line ?? {}) as Record<string, unknown>, form = l.form === 'ribbon' || l.form === 'turned' || l.form === 'flat' ? l.form : 'pipe';
    const points = (Array.isArray(l.points) ? l.points : []).slice(0, MAX_LINE_POINTS).flatMap((v): LinePoint[] => {
      const p = (Array.isArray(v) ? { at: v } : v ?? {}) as Record<string, unknown>;
      return Array.isArray(p.at) && p.at.length === 3 ? [{ at: vec(p.at, [0, 0, 0]), ...(p.sharp === true ? { sharp: true as const } : {}), ...(typeof p.wide === 'number' && p.wide !== 1 ? { wide: num(p.wide, 1, 0.01, 100) } : {}) }] : [];
    });
    if (points.length < 2) return null;
    out.line = { points, form, thick: num(l.thick, 0.1, 0.0001, 1000), ...(form === 'ribbon' || typeof l.width === 'number' ? { width: num(l.width, 0.5, 0.0001, 1000) } : {}), ...(l.closed === true ? { closed: true as const } : {}) };
  }
  if (kind === 'mesh') {
    const m = (r.mesh ?? {}) as Record<string, unknown>;
    const positions = Array.isArray(m.positions) ? m.positions.map((v) => num(v, 0)) : [];
    const corners = Math.floor(positions.length / 3);
    const indices = Array.isArray(m.indices) ? m.indices.map((v) => Math.floor(num(v, 0, 0, corners - 1))) : [];
    if (corners === 0 || corners > MAX_MESH_CORNERS || indices.length < 3) return null;
    out.mesh = { positions: positions.slice(0, corners * 3), indices: indices.slice(0, indices.length - (indices.length % 3)) };
    if (Array.isArray(m.uvs) && m.uvs.length === corners * 2) out.mesh.uvs = m.uvs.map((v) => num(v, 0));
    if (Array.isArray(m.masked) && m.masked.length === corners) out.mesh.masked = m.masked.map((v) => num(v, 0, 0, 1));
    if (Array.isArray(m.faces) && m.faces.length * 3 === out.mesh.indices.length) out.mesh.faces = m.faces.map((v) => Math.floor(num(v, 0, 0, 1e7)));
  }
  if (kind !== 'light' && kind !== 'camera' && Array.isArray(r.modifiers)) {
    const mods = r.modifiers.map((m) => readModifier(m, out.scale, deep)).filter((m): m is Modifier => m !== null).slice(0, MAX_MODIFIERS);
    if (mods.length) out.modifiers = mods;
  }
  const keys = readKeys(r.keys, out);
  if (keys) out.keys = keys;
  const hangs = kind !== 'light' && kind !== 'camera' && !deep ? readHang(r.hangs) : undefined, falls = kind !== 'light' && kind !== 'camera' && !deep && !hangs ? readFall(r.falls) : undefined;
  const hair = kind !== 'light' && kind !== 'camera' && !deep ? readHair(r.hair) : undefined;
  if (hair) out.hair = hair;
  if (hangs) out.hangs = hangs;
  if (falls) out.falls = falls;
  if (r.hidden === true) out.hidden = true;
  if (typeof r.group === 'string' && r.group.trim()) out.group = r.group.trim().slice(0, 80);
  return out;
}

/** The people among the file's characters, as things of the scene. */
function peopleOf(v: unknown, objects: readonly SceneObject[], seen: Set<string>): SceneObject[] {
  const names = new Set<string>();
  return (Array.isArray(v) ? v : []).slice(0, 50).flatMap((c: Record<string, unknown> | null) => {
    const name = typeof c?.name === 'string' ? c.name.trim().slice(0, 80) : '', who = name && !names.has(name) ? readPerson(c!.person) : null;
    if (!who) return [];
    names.add(name);
    const stands: Stands = { at: vec(c!.at, [0, 0, 0]), turn: vec(c!.turn, [0, 0, 0]), scale: vec(c!.scale, [1, 1, 1]), ...(c!.hidden === true ? { hidden: true } : {}) }, looks = (c!.looks ?? {}) as Record<string, unknown>;
    return partsOf(who, name, stands, seen).map((o) => (looks[o.person!.part] ? { ...o, material: { ...madeWith(o.material!), ...readMaterial(looks[o.person!.part]) } } : o));
  });
}
/** What of a person's part no one changes: its pictures, and what it is. */
const madeWith = ({ texture, bumps, shine, cut, strands }: Material): Partial<Material> => ({ ...(texture ? { texture } : {}), ...(bumps ? { bumps } : {}), ...(shine ? { shine } : {}), ...(cut ? { cut } : {}), ...(strands ? { strands } : {}) });
/** The person among a character's things, as the file has it, with where it stands; nothing for a character that is not one. */
export function personIn(name: string, objects: readonly SceneObject[]): Record<string, unknown> | null {
  const things = objects.filter((o) => o.group === name && o.person);
  return things.length ? writePerson(things) : null;
}

/** The scene in a file's text; anything it does not know is left out, missing numbers take their usual values. */
export function parseScene(text: string): SceneDoc {
  let raw: Record<string, unknown> = {};
  try { const v = JSON.parse(text) as unknown; if (v && typeof v === 'object') raw = v as Record<string, unknown>; } catch { /* an empty scene */ }
  const w = (raw.world ?? {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const objects = (Array.isArray(raw.objects) ? raw.objects : []).map((o) => readObject(o, seen)).filter((o): o is SceneObject => o !== null);
  objects.push(...peopleOf(raw.characters, objects, seen));
  const doc: SceneDoc = { version: 1, world: { colour: colour(w.colour, '#30343c'), strength: num(w.strength, 1, 0, 2), ...(w.sky === 'studio' || w.sky === 'day' ? { sky: w.sky } : {}), ...(num(w.mist, 0, 0, 1) ? { mist: num(w.mist, 0, 0, 1) } : {}), ...readWeather(w) }, objects };
  if (typeof raw.camera === 'string' && objects.some((o) => o.id === raw.camera && o.kind === 'camera')) doc.camera = raw.camera;
  const animation = readAnimation(raw.animation);
  if (animation) doc.animation = animation;
  const characters = readCharacters(raw.characters, objects, animation?.fps);
  if (characters.length) doc.characters = characters;
  const worlds = readWorlds(raw.places, objects);
  if (worlds.length) { doc.worlds = worlds; for (const w of worlds) objects.push(...partsOfWorld(w)); }
  const places = readPlaces(raw.places, objects);
  if (places.length) doc.places = places;
  // Written by an agent: the hour stands for its sun and sky, which the file has from then on.
  if (typeof w.hour === 'number' && Number.isFinite(w.hour)) setHour(doc, w.hour);
  return doc;
}

const round = (v: number) => Math.round(v * 10000) / 10000;
/** A mesh's corners to a tenth of a millimetre, or finer where the whole of it is small: a ring on a finger stays round. */
export function corners(positions: readonly number[]): number[] {
  let most = 0;
  for (const v of positions) most = Math.max(most, Math.abs(v));
  const fine = 10 ** Math.min(8, Math.max(4, 5 - Math.floor(Math.log10(most || 1))));
  return positions.map((v) => Math.round(v * fine) / fine);
}
/** The file's text: one object a line. */
export function writeScene(doc: SceneDoc): string {
  const mesh = (m: NonNullable<SceneObject['mesh']>) => ({ positions: corners(m.positions), indices: m.indices, ...(m.uvs ? { uvs: m.uvs.map(round) } : {}), ...(m.faces ? { faces: m.faces } : {}), ...(m.masked?.length === m.positions.length / 3 && m.masked.some(Boolean) ? { masked: m.masked.map((v) => Math.round(v * 100) / 100) } : {}) });
  const modifier = (m: Modifier): Modifier => (m.type !== 'combine' ? m
    : { ...m, with: m.with.map((p) => ({ ...p, at: p.at.map(round) as Vec3, turn: p.turn.map(round) as Vec3, scale: p.scale.map(round) as Vec3, ...(p.modifiers ? { modifiers: p.modifiers.map(modifier) } : {}), ...(p.mesh ? { mesh: mesh(p.mesh) } : {}) })) });
  const obj = (o: SceneObject) => {
    const out: Record<string, unknown> = { id: o.id, name: o.name, kind: o.kind, at: o.at.map(round), turn: o.turn.map(round), scale: o.scale.map(round) };
    if (o.material) out.material = writeMaterial(o.material);
    if (o.smooth) out.smooth = true;
    if (o.light) out.light = o.light;
    if (o.camera) out.camera = o.camera;
    if (o.letters) out.letters = o.letters;
    if (o.line) out.line = { ...o.line, points: o.line.points.map((p) => (p.sharp || p.wide ? { ...p, at: p.at.map(round) } : p.at.map(round))) };
    if (o.hidden) out.hidden = true;
    if (o.group) out.group = o.group;
    if (o.modifiers?.length) out.modifiers = o.modifiers.map(modifier);
    if (o.keys?.length) out.keys = o.keys.map((k) => ({ frame: k.frame, at: k.at.map(round), turn: k.turn.map(round), scale: k.scale.map(round), ...(k.ease ? { ease: k.ease } : {}) }));
    if (o.hair) out.hair = { ...o.hair };
    if (o.hangs) out.hangs = { ...o.hangs, ...(o.hangs.wind ? { wind: o.hangs.wind.map(round) } : {}) };
    if (o.falls) out.falls = { ...o.falls, ...(o.falls.push ? { push: o.falls.push.map(round) } : {}) };
    if (o.mesh) out.mesh = mesh(o.mesh);
    return JSON.stringify(out);
  };
  const own = doc.objects.filter((o) => !o.person && !o.place);
  const places = [...(doc.worlds ?? []).map((w) => writeWorld(w, doc.objects)), ...(doc.places ?? []).map((p) => ({ ...p, ...(p.paint ? { paint: p.paint.map((d) => d.map(round)) } : {}) }))];
  const head = `{\n  "version": 1,\n  "world": ${JSON.stringify({ ...doc.world, second: undefined })},${doc.camera ? `\n  "camera": ${JSON.stringify(doc.camera)},` : ''}${doc.animation ? `\n  "animation": ${JSON.stringify(doc.animation)},` : ''}${doc.characters?.length ? `\n  "characters": [\n    ${writeCharacters(doc.characters, doc.objects).map((c) => JSON.stringify(c)).join(',\n    ')}\n  ],` : ''}${places.length ? `\n  "places": [\n    ${places.map((p) => JSON.stringify(p)).join(',\n    ')}\n  ],` : ''}\n  "objects": [`;
  return `${head}${own.length ? `\n    ${own.map(obj).join(',\n    ')}\n  ` : ''}]\n}\n`;
}

/** A new object of `kind` at `at`, named and numbered as Blender does. */
export function newObject(objects: readonly SceneObject[], kind: Exclude<ObjectKind, 'mesh'>, at: Vec3 = [0, 0, 0], light: LightKind = 'point'): SceneObject {
  const base: SceneObject = { id: freshId(objects), name: freshName(objects, KIND_NAMES[kind]), kind, at, turn: [0, 0, 0], scale: [1, 1, 1] };
  if (kind === 'light') return { ...base, at: light === 'sun' ? [at[0], at[1], Math.max(at[2], 5)] : at, turn: light === 'sun' ? [30, 0, 30] : [0, 0, 0], light: { type: light, power: light === 'sun' ? 3 : light === 'area' ? 400 : 1000, colour: '#ffffff', ...(light === 'area' ? { size: 1 } : {}) } };
  if (kind === 'camera') return { ...base, camera: { lens: 50 } };
  if (kind === 'text') return { ...base, letters: { text: 'Hello', style: 'sans', height: 1, depth: 0.25, round: 0.02 }, material: { ...DEFAULT_MATERIAL } };
  if (kind === 'line') return { ...base, line: { points: ([[-1.5, 0, 0.1], [-0.5, 0, 0.8], [0.5, 0, 0.3], [1.5, 0, 1.2]] as Vec3[]).map((p) => ({ at: p })), form: 'pipe', thick: 0.12 }, material: { ...DEFAULT_MATERIAL } };
  return { ...base, material: { ...DEFAULT_MATERIAL }, ...(kind === 'sphere' || kind === 'torus' ? { smooth: true } : {}) };
}

/** Blender's start: a cube (standing on the floor), a light, and a camera where Blender's is, looking at the cube. */
export function starterScene(): SceneDoc {
  return {
    version: 1, world: { colour: '#30343c', strength: 1 }, camera: 'camera',
    objects: [
      { id: 'cube', name: 'Cube', kind: 'cube', at: [0, 0, 1], turn: [0, 0, 0], scale: [1, 1, 1], material: { ...DEFAULT_MATERIAL } },
      { id: 'light', name: 'Light', kind: 'light', at: [4.1, 1, 5.9], turn: [0, 0, 0], scale: [1, 1, 1], light: { type: 'point', power: 1000, colour: '#ffffff' } },
      { id: 'camera', name: 'Camera', kind: 'camera', at: [7.4, -6.9, 5.0], turn: [68.4, 0, 47], scale: [1, 1, 1], camera: { lens: 50 } },
    ],
  };
}

// ---- Geometry: each shape in its own space, before its place, turn and scale. ----

/** `uvs` place a picture: u across, v down (as glTF's), 0 to 1. */
export interface Geometry { positions: Float32Array; normals: Float32Array; indices: Uint32Array; uvs?: Float32Array; /** Where each corner was before it was bent: a surface's pattern goes by that. */ rest?: Float32Array }

/** How many flat pieces go round a shape: enough for the view; the Rendered look asks for more, so round edges are round. */
let SEGMENTS = 32;
export const FINE_SEGMENTS = 128;

function grid(rows: number, cols: number, at: (i: number, j: number) => { p: Vec3; n: Vec3 }): Geometry {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [], uvs: number[] = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) { const v = at(i, j); positions.push(...v.p); normals.push(...v.n); uvs.push(j / cols, 1 - i / rows); }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const a = i * (cols + 1) + j, b = a + cols + 1;
    // Counter-clockwise seen from outside, as glTF and every 3D app expect.
    indices.push(a, a + 1, b, a + 1, b + 1, b);
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices), uvs: new Float32Array(uvs) };
}

function join(parts: Geometry[]): Geometry {
  const n = parts.reduce((s, g) => s + g.positions.length, 0), k = parts.reduce((s, g) => s + g.indices.length, 0);
  const out: Geometry = { positions: new Float32Array(n), normals: new Float32Array(n), indices: new Uint32Array(k) };
  if (parts.every((g) => g.uvs)) out.uvs = new Float32Array((n / 3) * 2);
  let pv = 0, pi = 0;
  for (const g of parts) {
    out.positions.set(g.positions, pv); out.normals.set(g.normals, pv);
    out.uvs?.set(g.uvs!, (pv / 3) * 2);
    for (let i = 0; i < g.indices.length; i++) out.indices[pi + i] = g.indices[i]! + pv / 3;
    pv += g.positions.length; pi += g.indices.length;
  }
  return out;
}

/** A flat square face, 2 × 2, centred on `n` (one unit out) and facing it, spanned by `u` and `v`. */
function face(n: Vec3, u: Vec3, v: Vec3): Geometry {
  return grid(1, 1, (i, j) => {
    const a = i * 2 - 1, b = j * 2 - 1;
    return { p: [n[0] + u[0] * b + v[0] * a, n[1] + u[1] * b + v[1] * a, n[2] + u[2] * b + v[2] * a], n };
  });
}

/** A disc of radius `r` at height `z`, facing up (`up`) or down. */
function disc(r: number, z: number, up: boolean): Geometry {
  const positions = [0, 0, z], normals = [0, 0, up ? 1 : -1], indices: number[] = [], uvs = [0.5, 0.5];
  for (let s = 0; s <= SEGMENTS; s++) { const t = (s / SEGMENTS) * Math.PI * 2; positions.push(r * Math.cos(t), r * Math.sin(t), z); normals.push(0, 0, up ? 1 : -1); uvs.push(0.5 + 0.5 * Math.cos(t), 0.5 - 0.5 * Math.sin(t)); }
  for (let s = 1; s <= SEGMENTS; s++) indices.push(...(up ? [0, s, s + 1] : [0, s + 1, s]));
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices), uvs: new Float32Array(uvs) };
}

/** The side of a cylinder or cone, radius `r1` at z -1 to `r2` at z 1. */
function side(r1: number, r2: number): Geometry {
  const slope = (r1 - r2) / 2;
  return grid(1, SEGMENTS, (i, j) => {
    const t = (j / SEGMENTS) * Math.PI * 2, r = i === 0 ? r1 : r2;
    const l = Math.hypot(1, slope);
    return { p: [r * Math.cos(t), r * Math.sin(t), i * 2 - 1], n: [Math.cos(t) / l, Math.sin(t) / l, slope / l] };
  });
}

/** Normals of each triangle, the corners not shared: for flat shading. */
export function flatten(g: Geometry): Geometry {
  const positions = new Float32Array(g.indices.length * 3), normals = new Float32Array(g.indices.length * 3);
  const uvs = g.uvs ? new Float32Array(g.indices.length * 2) : undefined;
  if (uvs) for (let k = 0; k < g.indices.length; k++) { const i = g.indices[k]!; uvs[k * 2] = g.uvs![i * 2]!; uvs[k * 2 + 1] = g.uvs![i * 2 + 1]!; }
  const rest = g.rest ? new Float32Array(g.indices.length * 3) : undefined;
  if (rest) for (let k = 0; k < g.indices.length; k++) rest.set(g.rest!.subarray(g.indices[k]! * 3, g.indices[k]! * 3 + 3), k * 3);
  for (let t = 0; t < g.indices.length; t += 3) {
    const [a, b, c] = [g.indices[t]!, g.indices[t + 1]!, g.indices[t + 2]!].map((i) => [g.positions[i * 3]!, g.positions[i * 3 + 1]!, g.positions[i * 3 + 2]!] as Vec3) as [Vec3, Vec3, Vec3];
    const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    [a, b, c].forEach((p, k) => { positions.set(p, (t + k) * 3); normals.set([n[0] / l, n[1] / l, n[2] / l], (t + k) * 3); });
  }
  return { positions, normals, indices: Uint32Array.from({ length: g.indices.length }, (_, i) => i), ...(uvs ? { uvs } : {}), ...(rest ? { rest } : {}) };
}

/**
 * Where a picture goes on a shape that has no uvs of its own (a modified or edited one): each corner takes it from the
 * side it faces most, as Blender's box projection, one picture across 2 m (a cube's side).
 */
export function boxUvs(positions: ArrayLike<number>, normals: ArrayLike<number>): Float32Array {
  const out = new Float32Array((positions.length / 3) * 2);
  for (let i = 0; i < positions.length / 3; i++) {
    const nx = Math.abs(normals[i * 3]!), ny = Math.abs(normals[i * 3 + 1]!), nz = Math.abs(normals[i * 3 + 2]!);
    const [a, b] = nx >= ny && nx >= nz ? [1, 2] : ny >= nz ? [0, 2] : [0, 1];
    out[i * 2] = positions[i * 3 + a]! * 0.5 + 0.5;
    out[i * 2 + 1] = 0.5 - positions[i * 3 + b]! * 0.5;
  }
  return out;
}

/** The geometry with uvs: its own, or from box projection. */
export function withUvs(g: Geometry): Geometry {
  return g.uvs && g.uvs.length === (g.positions.length / 3) * 2 ? g : { ...g, uvs: boxUvs(g.positions, g.normals) };
}

/** Where a mesh says so, its corners face a little another way. */
function leaned(n: Float32Array, lean?: Float32Array): Float32Array {
  if (lean?.length === n.length) for (let i = 0; i < n.length; i += 3) { const a = n[i]! + lean[i]!, b = n[i + 1]! + lean[i + 1]!, c = n[i + 2]! + lean[i + 2]!, l = Math.hypot(a, b, c) || 1; n[i] = a / l; n[i + 1] = b / l; n[i + 2] = c / l; }
  return n;
}
/** Normals averaged over the triangles round each corner: for smooth shading of a brought-in mesh. */
export function smoothNormals(positions: ArrayLike<number>, indices: ArrayLike<number>, round?: ArrayLike<number>): Float32Array {
  const n = new Float32Array(positions.length);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const ia = indices[t]! * 3, ib = indices[t + 1]! * 3, ic = indices[t + 2]! * 3;
    const u = [positions[ib]! - positions[ia]!, positions[ib + 1]! - positions[ia + 1]!, positions[ib + 2]! - positions[ia + 2]!];
    const v = [positions[ic]! - positions[ia]!, positions[ic + 1]! - positions[ia + 1]!, positions[ic + 2]! - positions[ia + 2]!];
    const f = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    for (const c of [indices[t]!, indices[t + 1]!, indices[t + 2]!]) { const i = (round ? round[c]! : c) * 3; n[i] = n[i]! + f[0]!; n[i + 1] = n[i + 1]! + f[1]!; n[i + 2] = n[i + 2]! + f[2]!; }
  }
  if (round) for (let c = 0; c < n.length / 3; c++) if (round[c] !== c) n.copyWithin(c * 3, round[c]! * 3, round[c]! * 3 + 3);
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1; n[i] = n[i]! / l; n[i + 1] = n[i + 1]! / l; n[i + 2] = n[i + 2]! / l; }
  return n;
}

/** The same shape with finer round sides, for the Rendered look (a smooth shape of Scene's own only: a mesh keeps its corners). */
export function fineGeometryOf(o: SceneObject): Geometry | null {
  if ((!o.smooth && o.kind !== 'line') || o.kind === 'mesh' || o.kind === 'person') return geometryOf(o);
  SEGMENTS = FINE_SEGMENTS;
  try { return geometryOf(o); } finally { SEGMENTS = 32; }
}

/** Whether its shape is worked out outside the window, so it can come a moment later. */
export const comesLater = (o: Pick<SceneObject, 'kind' | 'modifiers'>): boolean => o.kind === 'text' || !!o.modifiers?.some((m) => m.type === 'combine' && m.on !== false);

/** The shape of an object, in its own space: a cube 2 m across, a sphere of radius 1, and so on, as Blender's. */
export function geometryOf(o: SceneObject): Geometry | null {
  let g: Geometry;
  switch (o.kind) {
    case 'cube':
      g = join([face([0, 0, 1], [1, 0, 0], [0, 1, 0]), face([0, 0, -1], [0, 1, 0], [1, 0, 0]), face([1, 0, 0], [0, 1, 0], [0, 0, 1]), face([-1, 0, 0], [0, 0, 1], [0, 1, 0]), face([0, 1, 0], [0, 0, 1], [1, 0, 0]), face([0, -1, 0], [1, 0, 0], [0, 0, 1])]);
      return g;
    case 'plane': {
      // The cube's top face, brought down to the floor of its own space.
      const f = face([0, 0, 1], [1, 0, 0], [0, 1, 0]);
      for (let i = 2; i < f.positions.length; i += 3) f.positions[i] = 0;
      return f;
    }
    case 'sphere':
      g = grid(SEGMENTS / 2, SEGMENTS, (i, j) => {
        const a = (i / (SEGMENTS / 2)) * Math.PI, t = (j / SEGMENTS) * Math.PI * 2;
        const n: Vec3 = [Math.sin(a) * Math.cos(t), Math.sin(a) * Math.sin(t), -Math.cos(a)];
        return { p: n, n };
      });
      break;
    case 'cylinder': g = join([side(1, 1), disc(1, 1, true), disc(1, -1, false)]); break;
    case 'cone': g = join([side(1, 0.0001), disc(1, -1, false)]); break;
    case 'torus':
      g = grid(SEGMENTS, SEGMENTS * 1.5, (i, j) => {
        const a = (i / SEGMENTS) * Math.PI * 2, t = (j / (SEGMENTS * 1.5)) * Math.PI * 2;
        const n: Vec3 = [Math.cos(a) * Math.cos(t), Math.cos(a) * Math.sin(t), Math.sin(a)];
        return { p: [(1 + 0.25 * Math.cos(a)) * Math.cos(t), (1 + 0.25 * Math.cos(a)) * Math.sin(t), 0.25 * Math.sin(a)], n };
      });
      break;
    case 'text': return o.letters ? letterShapes.of(o.letters) : null;
    case 'line': return o.line ? lineShapes.of(o.line, SEGMENTS) : null;
    case 'person': {
      const mesh = o.person && bodyFor(o.person.who)?.parts.get(o.person.part)?.mesh;
      return mesh ? geometryOf({ ...o, kind: 'mesh', mesh, smooth: true }) : null;
    }
    case 'mesh': {
      if (!o.mesh) return null;
      const positions = new Float32Array(o.mesh.positions);
      g = { positions, normals: o.mesh.normals ?? leaned(smoothNormals(positions, o.mesh.indices, o.mesh.round), o.mesh.lean), indices: new Uint32Array(o.mesh.indices), ...(o.mesh.uvs?.length === (positions.length / 3) * 2 ? { uvs: new Float32Array(o.mesh.uvs) } : {}), ...(o.mesh.rest?.length === positions.length ? { rest: o.mesh.rest instanceof Float32Array ? o.mesh.rest : Float32Array.from(o.mesh.rest) } : {}) };
      break;
    }
    default: return null;
  }
  const dark = o.kind === 'mesh' ? o.mesh?.dark : undefined, out = o.smooth ? g : flatten(g);
  // How dark a corner is goes along as how short its normal is: the view draws with it, and all else makes normals one long first.
  if (dark?.length === g.positions.length / 3) for (let i = 0; i < out.normals.length / 3; i++) { const k = 1 - 0.7 * dark[o.smooth ? i : g.indices[i]!]!; for (let c = 0; c < 3; c++) out.normals[i * 3 + c] = out.normals[i * 3 + c]! * k; }
  return out;
}

// ---- Places: matrices, column-major as WebGL takes them. ----

export type Mat4 = Float32Array;
const rad = (d: number) => (d * Math.PI) / 180;

/** The object's matrix: scale, then turn about x, y and z (Blender's XYZ), then move. */
export function matrixOf(o: Pick<SceneObject, 'at' | 'turn' | 'scale'>): Mat4 {
  const [x, y, z] = o.turn.map(rad) as Vec3;
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  // R = Rz · Ry · Rx
  const r = [
    cz * cy, sz * cy, -sy,
    cz * sy * sx - sz * cx, sz * sy * sx + cz * cx, cy * sx,
    cz * sy * cx + sz * sx, sz * sy * cx - cz * sx, cy * cx,
  ];
  const [a, b, c] = o.scale;
  return new Float32Array([r[0]! * a, r[1]! * a, r[2]! * a, 0, r[3]! * b, r[4]! * b, r[5]! * b, 0, r[6]! * c, r[7]! * c, r[8]! * c, 0, o.at[0], o.at[1], o.at[2], 1]);
}

export function apply(m: Mat4, p: Vec3): Vec3 {
  return [m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!, m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!, m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!];
}

/** Which way an object points (its own -z, as Blender's lights and cameras look). */
export function lookOf(o: Pick<SceneObject, 'turn'>): Vec3 {
  const m = matrixOf({ at: [0, 0, 0], turn: o.turn, scale: [1, 1, 1] });
  return [-m[8]!, -m[9]!, -m[10]!];
}

/** A point (or, without `place`, a direction) as copy number `i` has it. */
export function atCopy(c: Copies, i: number, p: Vec3, place = true): Vec3 {
  const D = c.data, k = i * 8, x = D[k]!, y = D[k + 1]!, z = D[k + 2]!, w = D[k + 3]!, s = place ? D[k + 7]! : 1;
  const a = y * p[2] - z * p[1] + w * p[0], b = z * p[0] - x * p[2] + w * p[1], d = x * p[1] - y * p[0] + w * p[2];
  const out: Vec3 = [(p[0] + 2 * (y * d - z * b)) * s, (p[1] + 2 * (z * a - x * d)) * s, (p[2] + 2 * (x * b - y * a)) * s];
  return place ? [out[0] + D[k + 4]!, out[1] + D[k + 5]!, out[2] + D[k + 6]!] : out;
}
/** A point of the space the copies stand in as copy number `i` itself sees it; without `place`, a direction, which is as much longer as the copy is smaller. */
export function fromCopy(c: Copies, i: number, p: Vec3, place = true): Vec3 {
  const D = c.data, k = i * 8, s = 1 / D[k + 7]!, q: Vec3 = place ? [p[0] - D[k + 4]!, p[1] - D[k + 5]!, p[2] - D[k + 6]!] : p;
  const x = -D[k]!, y = -D[k + 1]!, z = -D[k + 2]!, w = D[k + 3]!;
  const a = y * q[2] - z * q[1] + w * q[0], b = z * q[0] - x * q[2] + w * q[1], d = x * q[1] - y * q[0] + w * q[2];
  return [(q[0] + 2 * (y * d - z * b)) * s, (q[1] + 2 * (z * a - x * d)) * s, (q[2] + 2 * (x * b - y * a)) * s];
}
/** The box round a shape itself. */
function boxOf(g: Geometry): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < g.positions.length; i++) { const k = i % 3, v = g.positions[i]!; if (v < min[k]!) min[k] = v; if (v > max[k]!) max[k] = v; }
  return { min, max };
}
/** The corners of the object in the world, as its matrix puts them. Of copies, the box round each one's own box. */
export function worldBox(o: SceneObject, g: Geometry | null): { min: Vec3; max: Vec3 } {
  if (!g) return { min: [o.at[0] - 0.3, o.at[1] - 0.3, o.at[2] - 0.3], max: [o.at[0] + 0.3, o.at[1] + 0.3, o.at[2] + 0.3] };
  const m = matrixOf(o);
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  if (o.copies) {
    const b = boxOf(g), ends = [b.min, b.max];
    for (let i = 0; i < o.copies.count; i++) for (let c = 0; c < 8; c++) {
      const p = apply(m, atCopy(o.copies, i, [ends[c & 1]![0], ends[(c >> 1) & 1]![1], ends[c >> 2]![2]]));
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, p[k]!); max[k] = Math.max(max[k]!, p[k]!); }
    }
    return { min, max };
  }
  for (let i = 0; i < g.positions.length; i += 3) {
    const p = apply(m, [g.positions[i]!, g.positions[i + 1]!, g.positions[i + 2]!]);
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, p[k]!); max[k] = Math.max(max[k]!, p[k]!); }
  }
  return { min, max };
}

/** How far along the ray it first meets the object's triangles, or null. Lights and cameras are a small ball. */
export function hitObject(o: SceneObject, g: Geometry | null, ray: { o: Vec3; d: Vec3 }): number | null {
  if (!g) {
    const v: Vec3 = [o.at[0] - ray.o[0], o.at[1] - ray.o[1], o.at[2] - ray.o[2]];
    const t = v[0] * ray.d[0] + v[1] * ray.d[1] + v[2] * ray.d[2];
    const d2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2 - t * t;
    return t > 0 && d2 < 0.3 * 0.3 ? t : null;
  }
  if (o.copies) {
    // A ray that passes a copy's ball by does not meet it. Each copy is met as an object of its own, in its own space: lengths along the ray stay as they are.
    const { copies, ...one } = o, b = boxOf(g), r = Math.hypot(...[0, 1, 2].map((k) => Math.max(Math.abs(b.min[k]!), Math.abs(b.max[k]!)))), D = copies.data;
    const from: Vec3 = [ray.o[0] - o.at[0], ray.o[1] - o.at[1], ray.o[2] - o.at[2]], long = ray.d[0] ** 2 + ray.d[1] ** 2 + ray.d[2] ** 2, still = { ...one, at: [0, 0, 0] as Vec3, turn: [0, 0, 0] as Vec3, scale: [1, 1, 1] as Vec3 };
    let near: number | null = null;
    for (let i = 0; i < copies.count; i++) {
      const k = i * 8, x = D[k + 4]! - from[0], y = D[k + 5]! - from[1], z = D[k + 6]! - from[2], t = (x * ray.d[0] + y * ray.d[1] + z * ray.d[2]) / long, big = r * D[k + 7]!;
      if (x * x + y * y + z * z - t * t * long > big * big || (near !== null && t * Math.sqrt(long) - big > near * Math.sqrt(long))) continue;
      const hit = hitObject(still, g, { o: fromCopy(copies, i, from), d: fromCopy(copies, i, ray.d, false) });
      if (hit !== null && (near === null || hit < near)) near = hit;
    }
    return near;
  }
  const m = matrixOf(o);
  let best: number | null = null;
  const P = (i: number) => apply(m, [g.positions[i * 3]!, g.positions[i * 3 + 1]!, g.positions[i * 3 + 2]!]);
  for (let t = 0; t + 2 < g.indices.length; t += 3) {
    const a = P(g.indices[t]!), b = P(g.indices[t + 1]!), c = P(g.indices[t + 2]!);
    const e1: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const p: Vec3 = [ray.d[1] * e2[2] - ray.d[2] * e2[1], ray.d[2] * e2[0] - ray.d[0] * e2[2], ray.d[0] * e2[1] - ray.d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det;
    const s: Vec3 = [ray.o[0] - a[0], ray.o[1] - a[1], ray.o[2] - a[2]];
    const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * inv;
    if (u < 0 || u > 1) continue;
    const q: Vec3 = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = (ray.d[0] * q[0] + ray.d[1] * q[1] + ray.d[2] * q[2]) * inv;
    if (v < 0 || u + v > 1) continue;
    const d = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
    if (d > 1e-6 && (best === null || d < best)) best = d;
  }
  return best;
}

/** The nearest shown object under the ray. */
export function pickObject(objects: readonly SceneObject[], geometry: (o: SceneObject) => Geometry | null, ray: { o: Vec3; d: Vec3 }): SceneObject | null {
  let best: { o: SceneObject; t: number } | null = null;
  for (const o of objects) {
    // Hair is chosen by what it grows on.
    if (o.hidden || o.hairOf) continue;
    const t = hitObject(o, geometry(o), ray);
    if (t !== null && (!best || t < best.t)) best = { o, t };
  }
  return best?.o ?? null;
}

/** How far above the floor an object of this kind stands at scale 1, so a new one sits on it. */
export function restingHeight(kind: ObjectKind): number {
  return kind === 'plane' || kind === 'text' || kind === 'line' ? 0 : kind === 'torus' ? 0.25 : kind === 'light' ? 3 : kind === 'camera' ? 1.6 : 1;
}

// ---- Groups: objects with the same `group` are chosen and moved together. ----

/** The scene's groups by name, in the order they are met. */
export const groupsOf = (objects: readonly SceneObject[]): string[] => [...new Set(objects.flatMap((o) => (o.group ? [o.group] : [])))];
/** These objects and everything grouped with them, in the scene's order but the last of `ids` still last. */
export function withGroups(objects: readonly SceneObject[], ids: readonly string[]): string[] {
  const groups = new Set(objects.flatMap((o) => (o.group && ids.includes(o.id) ? [o.group] : [])));
  const last = ids.at(-1), all = [...ids, ...objects.filter((o) => o.group && groups.has(o.group) && !ids.includes(o.id)).map((o) => o.id)];
  return last === undefined ? [] : [...all.filter((id) => id !== last), last];
}
/** The group these objects are, when they are all of one and nothing else. */
export function groupChosen(objects: readonly SceneObject[], ids: readonly string[]): string | null {
  const group = objects.find((o) => o.id === ids[0])?.group;
  if (!group) return null;
  const members = objects.filter((o) => o.group === group);
  return members.length === ids.length && members.every((o) => ids.includes(o.id)) ? group : null;
}
/** A group's name no other group has. */
export const freshGroup = (objects: readonly SceneObject[], base = 'Group'): string => freshName(groupsOf(objects).map((name) => ({ name })), base);

/** What Mobius is asked when the person says what to make or change in the scene. */
export function scenePrompt(words: string, doc: SceneDoc, chosen: readonly SceneObject[]): string {
  const names = doc.objects.map((o) => `${o.name} (${KIND_NAMES[o.kind].toLowerCase()}, id ${o.id})`).join(', ') || 'none yet';
  return [
    `Change this scene: "${words.trim()}".`,
    `Its objects: ${names}.`,
    chosen.length ? `Chosen: ${chosen.map((o) => `${o.name} (id ${o.id})`).join(', ')}.` : '',
    groupsOf(doc.objects).length ? `Groups: ${groupsOf(doc.objects).join(', ')}.` : '',
    doc.characters?.length ? `Characters, with bones and moves: ${doc.characters.map((c) => c.name).join(', ')}.` : '',
    'Read skills.read app:scene for the file format, then change the objects in the file. Meters, z up, the floor at z = 0; a cube is 2 m across at scale 1. Keep the ids of objects you leave alone, and everything not asked about as it is. Then look at it with scene.look, and fix what does not look right.',
  ].filter(Boolean).join(' ');
}

/** Ready ideas for the With Mobius box. */
export const SCENE_IDEAS = [
  'A table with four legs and a bowl of fruit on it',
  'Light it like a product shot: a key light, a fill and a rim',
  'Make the cube brushed gold and the floor dark matte',
  'A row of five columns getting taller to the right',
  'A brick wall with a round window cut through it',
];
