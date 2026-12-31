/**
 * CAD's part (docs/design/model.md, docs/agent/cad.md): `cad/<folder>/<name>.json`, solid shapes in millimetres
 * applied in order: each adds to the part, cuts into it or keeps only where they overlap. The host builds it with
 * Manifold (crates/mobius-workspace/src/cad.rs); here it is read, changed and written, and each shape's box is worked
 * out so the view can pick it and draw it chosen.
 */
import { expandOutline, readConstraints, type Constraint } from './cad-sketch';
import { EXPR_KEYS, goodName, type Param } from './cad-params';
import { LEAST_WALL, thinWalls } from './cad-walls';
import { apartId } from '../../common/basics/apart-id';

export type ShapeKind = 'box' | 'cylinder' | 'sphere' | 'torus' | 'prism' | 'turned' | 'gear' | 'mesh' | 'step' | FinishKind;
/** Steps that finish the shapes above them on the exact kernel: round edges, bevel edges, hollow out. */
export type FinishKind = 'fillet' | 'chamfer' | 'shell';
/** Which edges a finish takes, by where they are: every edge, those round the top or the bottom, or the upright ones. */
export type EdgePick = 'all' | 'top' | 'bottom' | 'upright';
export const FINISHES: readonly FinishKind[] = ['fillet', 'chamfer', 'shell'];
export const isFinish = (s: Pick<Shape, 'kind'>): s is Shape & { kind: FinishKind } => (FINISHES as readonly string[]).includes(s.kind);
export type ShapeOp = 'add' | 'cut' | 'keep';
export type Vec3 = [number, number, number];

export interface Shape {
  id: string;
  name: string;
  kind: ShapeKind;
  /** Box: width (x), depth (y), height (z). A mesh: its size as brought in, before `scale`, for picking it. */
  size?: Vec3;
  /** Cylinder, sphere, torus: the radius (a torus's to the middle of its ring). */
  r?: number;
  /** Cylinder: the top's radius (0 for a cone); the same as `r` when left out. */
  r2?: number;
  /** Cylinder, prism: the height. */
  h?: number;
  /** Torus: the ring's own radius. */
  tube?: number;
  /** Prism: an outline [x, y]; turned: an outline [r, z]. */
  points?: [number, number][];
  /** The outline's rules (cad-sketch.ts): lengths, horizontal and vertical edges, equal, parallel, fixed points. */
  constraints?: Constraint[];
  /** Each outline edge's bow (edge i runs from point i to the next): 0 straight, else an arc, tan of a quarter of the
   * angle it turns through, positive anticlockwise (DXF's bulge). Left out when every edge is straight. */
  bulges?: number[];
  /** Prism: pulled the other way, down its own z from where it sits (drawn on a face, into the part). */
  down?: boolean;
  /** Where the base centre sits. */
  at: Vec3;
  /** Degrees about x, then y, then z. */
  turn?: Vec3;
  op: ShapeOp;
  colour?: string;
  hidden?: boolean;
  sides?: number;
  /** Box and cylinder: how round the edges are, in mm. */
  round?: number;
  /** Copies in a row, each `step` on from the last. */
  repeat?: { count: number; step: Vec3 };
  /** Copies round the z axis: the whole circle at 360°, otherwise spread from 0 to the angle. */
  around?: { count: number; angle: number };
  /** A mesh: the file brought in, as its link in the part's files (`<part> files/<name>`). */
  file?: string;
  /** A mesh: how much bigger it is made (1 as brought in). */
  scale?: number;
  /** From a STEP file: which of its solids, counted from 0; all of them when left out. */
  solid?: number;
  /** Mirrored copies across x = 0, y = 0 or both. */
  mirror?: ('x' | 'y')[];
  /** Round or bevel edges: which (all when left out). The radius of a rounding is `r`. A box with `round`: `upright` rounds only its four corners as seen from above. */
  edges?: EdgePick;
  /** Bevel edges: how far back each face is cut, in mm. */
  d?: number;
  /** Hollow: the walls' thickness, in mm. */
  t?: number;
  /** Hollow: the side left open (the top when left out). */
  open?: 'top' | 'bottom';
  /** Sizes made from parameters: the sum each was made from, by key (`size.0`, `h`, `at.2`…). The number stays in its field. */
  exprs?: Record<string, string>;
  /** The component it belongs to (its id); left out in a part made of one piece. */
  in?: string;
  /** Gear: how many teeth, their size (the pitch circle is `m` mm across for each tooth), the teeth's slant in degrees,
   * slanted both ways to a middle ridge (`double`), and `inside`: a ring gear, `r` its rim's radius. */
  teeth?: number;
  m?: number;
  slant?: number;
  double?: boolean;
  inside?: boolean;
}

/** What a component is finished in: how it takes the light (cad-view.ts). */
export type Finish = 'plastic' | 'steel' | 'polished' | 'cast' | 'black' | 'brass' | 'rubber' | 'paint';
export const FINISH_LOOKS: Record<Finish, { name: string; metal: number; rough: number; colour: string }> = {
  plastic: { name: 'Plastic', metal: 0, rough: 0.45, colour: '#8a94ff' }, steel: { name: 'Steel', metal: 1, rough: 0.34, colour: '#c3c7cd' },
  polished: { name: 'Polished steel', metal: 1, rough: 0.14, colour: '#d9dce1' }, cast: { name: 'Cast aluminum', metal: 0.75, rough: 0.62, colour: '#a7abb1' },
  black: { name: 'Black oxide', metal: 0.6, rough: 0.42, colour: '#2f3237' }, brass: { name: 'Brass', metal: 1, rough: 0.28, colour: '#c79a4b' },
  rubber: { name: 'Rubber', metal: 0, rough: 0.85, colour: '#26272a' }, paint: { name: 'Paint', metal: 0, rough: 0.28, colour: '#2f62c9' },
};
/** A piece of an assembly: a solid of its own, with its own color and finish. Its shapes say so with `in`. */
export interface Component {
  id: string;
  name: string;
  colour?: string;
  finish?: Finish;
  hidden?: boolean;
  /** Another component's shapes again, put somewhere else. */
  like?: string;
  /** Where it is put, moved and turned from where its shapes are. */
  at?: Vec3;
  turn?: Vec3;
  /** Left whole when the part is seen in section, as shafts, gears and bolts are. */
  whole?: boolean;
  /** Only there to see that the rest fits it (a circuit board in its case): not printed, not in the parts list. */
  fit?: boolean;
  /** How far it moves when the assembly is taken apart, in mm; worked out when left out. */
  apart?: Vec3;
  /** How it runs: turns round its own axis (upright, through `about`) for each turn of the machine, and turns round the
   * middle of the part. */
  runs?: { turns: number; about?: [number, number]; orbits?: number };
}
/** The corner taken away to look inside: right of `x`, in front of `y` and above `z`, as many as are given. */
export interface Section { x?: number; y?: number; z?: number }

/** A place on a part's surface: a point on a face, the way the face looks there, and the push on it in newtons. */
export interface StressPlace { at: Vec3; way: Vec3; force?: Vec3 }
/** A stress check as it is set up: what the part is made of (MPa), where it is held and pushed, and in an assembly the component checked. */
export interface StressSetup { of?: string; material: { name: string; e: number; nu: number; yields: number }; held: StressPlace[]; loads: StressPlace[] }

/** What a drawing asks for: each size's tolerance as typed (`H7`, `±0.1`, `+0.2/0`) by its key (`width`, `depth`, `height`, or `d10` for the round holes of 10 mm), the general one (ISO 2768-1's f, m, c or v) and the surface (Ra, µm). */
export interface DrawingSetup { sizes?: Record<string, string>; general?: string; surface?: string }

/** How it is milled out of a block (cad_mill.rs): what of, with which cutters (mm; the speeds are worked out where left out), how much larger the block is, where the machine's zero is, and in an assembly the component cut. */
export interface MillCutter { d: number; flutes?: number; rpm?: number; feed?: number; deep?: number }
export interface MillSetup { of?: string; material: string; machine: 'grbl' | 'linuxcnc' | 'fanuc'; cutters: MillCutter[]; stock?: { side?: number; top?: number }; zero?: 'corner' | 'middle'; tabs?: boolean; slopes?: number; drills?: number; spindle?: number }

export interface Part { version: 1; shapes: Shape[]; /** Named values and sums sizes can be made from. */ params?: Param[]; /** The pieces an assembly is made of; left out in a part of one piece. */ components?: Component[]; section?: Section; stress?: StressSetup; drawing?: DrawingSetup; mill?: MillSetup }
export const MAX_COMPONENTS = 200;

export const KINDS: readonly ShapeKind[] = ['box', 'cylinder', 'sphere', 'torus', 'prism', 'turned', 'gear', 'mesh', 'step', ...FINISHES];
export const MAX_SHAPES = 300;
const MAX_LEN = 1000;
export const PART_COLOUR = '#8a94ff';

const KIND_NAMES: Record<ShapeKind, string> = { box: 'Box', cylinder: 'Cylinder', sphere: 'Sphere', torus: 'Ring', prism: 'Prism', turned: 'Turned', gear: 'Gear', mesh: 'Mesh', step: 'STEP solid', fillet: 'Round edges', chamfer: 'Bevel edges', shell: 'Hollow' };
export function kindName(s: Pick<Shape, 'kind' | 'r2'>): string {
  return s.kind === 'cylinder' && s.r2 === 0 ? 'Cone' : KIND_NAMES[s.kind];
}

const num = (v: unknown, fallback: number, lo = 0.01, hi = MAX_LEN): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const triple = (v: unknown, fallback: Vec3, lo: number, hi: number): Vec3 => {
  const a = Array.isArray(v) ? v : [];
  return [0, 1, 2].map((i) => num(a[i], fallback[i]!, lo, hi)) as Vec3;
};
const round = (x: number) => Math.round(x * 1000) / 1000;

/** A gear's outermost teeth: a module past its pitch circle (a ring gear's spaces, a little further). */
export const gearRadius = (s: Pick<Shape, 'teeth' | 'm' | 'inside'>): number => ((s.teeth ?? 20) / 2 + (s.inside ? 1.25 : 1)) * (s.m ?? 1);

function readComponent(raw: unknown, i: number): Component | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const c: Component = { id: typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `c${i + 1}`, name: typeof o.name === 'string' && o.name.trim() ? o.name.slice(0, 80) : `Component ${i + 1}` };
  if (typeof o.colour === 'string' && /^#[0-9a-f]{6}$/i.test(o.colour)) c.colour = o.colour.toLowerCase();
  if (typeof o.finish === 'string' && o.finish in FINISH_LOOKS) c.finish = o.finish as Finish;
  if (o.hidden === true) c.hidden = true;
  if (typeof o.like === 'string' && o.like && o.like !== c.id) c.like = o.like.slice(0, 40);
  for (const key of ['at', 'turn', 'apart'] as const) if (Array.isArray(o[key])) { const v = triple(o[key], [0, 0, 0], -3600, 3600); if (key === 'apart' || v.some(Boolean)) c[key] = v; }
  if (o.whole === true) c.whole = true;
  if (o.fit === true) c.fit = true;
  const runs = o.runs as { turns?: unknown; about?: unknown; orbits?: unknown } | undefined;
  if (runs && typeof runs === 'object') {
    const about = Array.isArray(runs.about) ? ([num(runs.about[0], 0, -MAX_LEN), num(runs.about[1], 0, -MAX_LEN)] as [number, number]) : null;
    const orbits = num(runs.orbits, 0, -1000, 1000), turns = num(runs.turns, 0, -1000, 1000);
    if (turns || orbits) c.runs = { turns, ...(about ? { about } : {}), ...(orbits ? { orbits } : {}) };
  }
  return c;
}
function readSection(raw: unknown): Section | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Section = {};
  for (const k of ['x', 'y', 'z'] as const) { const v = (raw as Record<string, unknown>)[k]; if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.max(-2 * MAX_LEN, Math.min(2 * MAX_LEN, v)); }
  return Object.keys(out).length ? out : null;
}

function readStress(raw: unknown, ids: ReadonlySet<string>): StressSetup | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>, m = (o.material ?? {}) as Record<string, unknown>;
  const places = (v: unknown, push: boolean): StressPlace[] => (Array.isArray(v) ? v : []).slice(0, 50).flatMap((p) => (p && typeof p === 'object' && Array.isArray(p.at) && Array.isArray(p.way)
    ? [{ at: triple(p.at, [0, 0, 0], -3600, 3600), way: triple(p.way, [0, 0, 0], -1, 1), ...(push ? { force: triple(p.force, [0, 0, 0], -1e7, 1e7) } : {}) }] : []));
  return {
    ...(typeof o.of === 'string' && ids.has(o.of) ? { of: o.of } : {}),
    material: { name: typeof m.name === 'string' && m.name.trim() ? m.name.slice(0, 60) : 'Own material', e: num(m.e, 210000, 0.1, 2e6), nu: num(m.nu, 0.3, 0, 0.49), yields: num(m.yields, 235, 0.01, 1e5) },
    held: places(o.held, false), loads: places(o.loads, true),
  };
}

function readMill(raw: unknown, ids: ReadonlySet<string>): MillSetup | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>, stock = (o.stock ?? {}) as Record<string, unknown>;
  const some = <K extends string>(from: Record<string, unknown>, key: K, lo: number, hi: number) => { const v = from[key]; return (typeof v === 'number' && Number.isFinite(v) ? { [key]: Math.max(lo, Math.min(hi, v)) } : {}) as { [P in K]?: number }; };
  const cutters = (Array.isArray(o.cutters) ? o.cutters : []).filter((c) => c && typeof c === 'object' && typeof c.d === 'number' && c.d > 0).slice(0, 4)
    .map((c): MillCutter => ({ d: Math.max(0.2, Math.min(50, c.d)), ...some(c, 'flutes', 1, 12), ...some(c, 'rpm', 1, 100_000), ...some(c, 'feed', 1, 20_000), ...some(c, 'deep', 0.01, 100) }));
  const block = { ...some(stock, 'side', 0, 500), ...some(stock, 'top', 0, 200) };
  return {
    ...(typeof o.of === 'string' && ids.has(o.of) ? { of: o.of } : {}),
    material: typeof o.material === 'string' && o.material.trim() ? o.material.slice(0, 40) : 'Aluminum',
    machine: o.machine === 'linuxcnc' || o.machine === 'fanuc' ? o.machine : 'grbl',
    cutters: cutters.length ? cutters : [{ d: 6, flutes: 2 }], ...(Object.keys(block).length ? { stock: block } : {}),
    ...(o.zero === 'middle' ? { zero: 'middle' as const } : {}), ...(o.tabs === false ? { tabs: false } : {}), ...some(o, 'slopes', 0.05, 20), ...some(o, 'drills', 0, 30), ...some(o, 'spindle', 100, 100_000),
  };
}

function readDrawing(raw: unknown): DrawingSetup | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>, out: DrawingSetup = {};
  if (o.sizes && typeof o.sizes === 'object') {
    const sizes = Object.entries(o.sizes).filter((e): e is [string, string] => /^(width|depth|height|d\d+(\.\d+)?)$/.test(e[0]) && typeof e[1] === 'string' && !!e[1].trim() && e[1].length <= 24).slice(0, 60);
    if (sizes.length) out.sizes = Object.fromEntries(sizes);
  }
  if (typeof o.general === 'string' && /^[fmcv]$/.test(o.general)) out.general = o.general;
  if (typeof o.surface === 'string' && /^\d{1,3}(\.\d{1,2})?$/.test(o.surface)) out.surface = o.surface;
  return Object.keys(out).length ? out : null;
}

function readShape(raw: unknown, i: number): Shape | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const kind = KINDS.includes(o.kind as ShapeKind) ? (o.kind as ShapeKind) : null;
  if (!kind) return null;
  const s: Shape = {
    id: typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `s${i + 1}`,
    name: typeof o.name === 'string' && o.name.trim() ? o.name.slice(0, 80) : KIND_NAMES[kind],
    kind,
    at: triple(o.at, [0, 0, 0], -MAX_LEN, MAX_LEN),
    op: o.op === 'cut' || o.op === 'keep' ? o.op : 'add',
  };
  if (kind === 'box') s.size = triple(o.size, [20, 20, 20], 0.01, MAX_LEN);
  if (kind === 'step') {
    if (typeof o.file === 'string' && o.file) s.file = o.file.slice(0, 300);
    s.size = triple(o.size, [20, 20, 20], 0.001, 100_000);
    if (typeof o.solid === 'number' && Number.isInteger(o.solid) && o.solid >= 0) s.solid = o.solid;
  }
  if (kind === 'mesh') {
    if (typeof o.file === 'string' && o.file) s.file = o.file.slice(0, 300);
    s.size = triple(o.size, [20, 20, 20], 0.001, 100_000);
    if (typeof o.scale === 'number' && Number.isFinite(o.scale) && o.scale !== 1) s.scale = Math.min(1000, Math.max(0.001, o.scale));
  }
  if (kind === 'cylinder' || kind === 'sphere' || kind === 'torus') s.r = num(o.r, kind === 'torus' ? 15 : 10);
  if (kind === 'gear') {
    s.teeth = Math.round(num(o.teeth, 20, 5, 300));
    s.m = num(o.m, 1, 0.1, 50);
    s.h = num(o.h, 10);
    if (typeof o.slant === 'number' && Number.isFinite(o.slant) && o.slant !== 0) s.slant = Math.min(45, Math.max(-45, o.slant));
    if (o.double === true) s.double = true;
    if (o.inside === true) { s.inside = true; s.r = num(o.r, gearRadius(s) + 2 * s.m); }
  }
  if (kind === 'fillet') s.r = num(o.r, 1);
  if (kind === 'chamfer') s.d = num(o.d, 1);
  if (kind === 'fillet' || kind === 'chamfer') { if (o.edges === 'top' || o.edges === 'bottom' || o.edges === 'upright') s.edges = o.edges; }
  if (kind === 'shell') { s.t = num(o.t, 2); if (o.open === 'bottom') s.open = 'bottom'; }
  if (kind === 'cylinder' && typeof o.r2 === 'number' && Number.isFinite(o.r2)) s.r2 = Math.min(MAX_LEN, Math.max(0, o.r2));
  if (kind === 'cylinder' || kind === 'prism') s.h = num(o.h, kind === 'prism' ? 10 : 20);
  if (kind === 'torus') s.tube = num(o.tube, 4);
  if (kind === 'prism' || kind === 'turned') {
    s.points = (Array.isArray(o.points) ? o.points : []).slice(0, 500).flatMap((p) => (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number' && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [[p[0], p[1]] as [number, number]] : []));
    const rules = readConstraints(o.constraints, s.points.length);
    if (rules.length) s.constraints = rules;
    const bows = Array.isArray(o.bulges) ? s.points.map((_, e) => { const b = (o.bulges as unknown[])[e]; return typeof b === 'number' && Number.isFinite(b) ? Math.max(-100, Math.min(100, b)) : 0; }) : [];
    if (bows.some(Boolean)) s.bulges = bows;
    if (kind === 'prism' && o.down === true) s.down = true;
  }
  if (Array.isArray(o.turn)) {
    const t = triple(o.turn, [0, 0, 0], -3600, 3600);
    if (t.some((x) => x !== 0)) s.turn = t;
  }
  if (typeof o.in === 'string' && o.in) s.in = o.in.slice(0, 40);
  if (typeof o.colour === 'string' && /^#[0-9a-f]{6}$/i.test(o.colour)) s.colour = o.colour.toLowerCase();
  if (o.hidden === true) s.hidden = true;
  if (typeof o.sides === 'number' && Number.isFinite(o.sides)) s.sides = Math.round(Math.min(512, Math.max(3, o.sides)));
  if ((kind === 'box' || kind === 'cylinder') && typeof o.round === 'number' && Number.isFinite(o.round) && o.round > 0) s.round = Math.min(MAX_LEN, o.round);
  if (kind === 'box' && s.round && o.edges === 'upright') s.edges = 'upright';
  const rep = o.repeat as { count?: unknown; step?: unknown } | undefined;
  if (rep && typeof rep === 'object') {
    const count = Math.round(num(rep.count, 1, 1, 100));
    if (count > 1) s.repeat = { count, step: triple(rep.step, [10, 0, 0], -MAX_LEN, MAX_LEN) };
  }
  const around = o.around as { count?: unknown; angle?: unknown } | undefined;
  if (around && typeof around === 'object') {
    const count = Math.round(num(around.count, 1, 1, 100));
    if (count > 1) s.around = { count, angle: num(around.angle, 360, -360, 360) };
  }
  if (o.exprs && typeof o.exprs === 'object' && !Array.isArray(o.exprs)) {
    const exprs = Object.fromEntries(Object.entries(o.exprs as Record<string, unknown>).filter(([k, v]) => (EXPR_KEYS as readonly string[]).includes(k) && typeof v === 'string' && v.trim() && v.length <= 200) as [string, string][]);
    if (Object.keys(exprs).length) s.exprs = exprs;
  }
  if (Array.isArray(o.mirror)) {
    const m = (['x', 'y'] as const).filter((a) => (o.mirror as unknown[]).includes(a));
    if (m.length) s.mirror = m;
  }
  return s;
}

export function parsePart(text: string): { part: Part } | { problem: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { problem: 'This part is not JSON any more, so it could not be read. Undo or fix it in a text editor.' }; }
  if (!raw || typeof raw !== 'object') return { problem: 'This part could not be read.' };
  const list = (raw as { shapes?: unknown }).shapes;
  const shapes = (Array.isArray(list) ? list : []).slice(0, MAX_SHAPES).map(readShape).filter((s): s is Shape => !!s);
  const seen = new Set<string>();
  for (const s of shapes) { while (seen.has(s.id)) s.id = `${s.id}x`; seen.add(s.id); }
  const part: Part = { version: 1, shapes };
  const params = readParams((raw as { params?: unknown }).params);
  if (params.length) part.params = params;
  const pieces = (raw as { components?: unknown }).components;
  const components = (Array.isArray(pieces) ? pieces : []).slice(0, MAX_COMPONENTS).map(readComponent).filter((c): c is Component => !!c);
  const ids = new Set<string>();
  for (const c of components) { while (ids.has(c.id)) c.id = `${c.id}x`; ids.add(c.id); }
  if (components.length) part.components = components;
  for (const s of shapes) if (s.in && !ids.has(s.in)) delete s.in;
  for (const c of components) if (c.like && (!ids.has(c.like) || components.find((x) => x.id === c.like)?.like)) delete c.like;
  const section = readSection((raw as { section?: unknown }).section);
  if (section) part.section = section;
  const stress = readStress((raw as { stress?: unknown }).stress, ids);
  if (stress) part.stress = stress;
  const drawing = readDrawing((raw as { drawing?: unknown }).drawing);
  if (drawing) part.drawing = drawing;
  const mill = readMill((raw as { mill?: unknown }).mill, ids);
  if (mill) part.mill = mill;
  return { part };
}

/** The parameters a file holds: good names, each once, sums kept as written. */
function readParams(v: unknown): Param[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  return v.slice(0, 100).flatMap((p): Param[] => {
    if (!p || typeof p !== 'object') return [];
    const { name, expr } = p as { name?: unknown; expr?: unknown };
    const e = typeof expr === 'number' && Number.isFinite(expr) ? String(expr) : expr;
    if (typeof name !== 'string' || !goodName(name) || seen.has(name) || typeof e !== 'string' || !e.trim() || e.length > 200) return [];
    seen.add(name);
    return [{ name, expr: e.trim() }];
  });
}

/** The file as it is kept: one shape a line, keys in a steady order, defaults left out. */
export function writePart(part: Part): string {
  const lines = part.shapes.map((s) => {
    const o: Record<string, unknown> = { id: s.id, name: s.name, kind: s.kind };
    if (s.in) o.in = s.in;
    if (s.file) o.file = s.file;
    if (s.solid !== undefined) o.solid = s.solid;
    if (s.teeth !== undefined) o.teeth = s.teeth;
    if (s.m !== undefined) o.m = round(s.m);
    if (s.slant) o.slant = round(s.slant);
    if (s.double) o.double = true;
    if (s.inside) o.inside = true;
    if (s.size) o.size = s.size.map(round);
    if (s.scale !== undefined && s.scale !== 1) o.scale = round(s.scale);
    if (s.r !== undefined) o.r = round(s.r);
    if (s.r2 !== undefined) o.r2 = round(s.r2);
    if (s.h !== undefined) o.h = round(s.h);
    if (s.down) o.down = true;
    if (s.tube !== undefined) o.tube = round(s.tube);
    if (s.d !== undefined) o.d = round(s.d);
    if (s.t !== undefined) o.t = round(s.t);
    if (s.edges && s.edges !== 'all') o.edges = s.edges;
    if (s.open && s.open !== 'top') o.open = s.open;
    if (s.points) o.points = s.points.map(([a, b]) => [round(a), round(b)]);
    if (s.points && s.bulges?.some(Boolean)) o.bulges = s.points.map((_, e) => Math.round((s.bulges![e] ?? 0) * 1e6) / 1e6);
    if (s.constraints?.length) o.constraints = s.constraints.map((c) => (c.kind === 'length' || c.kind === 'radius' ? { ...c, value: round(c.value) } : c.kind === 'fix' ? { ...c, at: c.at.map(round) } : c));
    // A finish has no place of its own: it works on what is above it.
    if (!isFinish(s)) o.at = s.at.map(round);
    if (s.turn && s.turn.some((x) => x !== 0)) o.turn = s.turn.map(round);
    if (s.op !== 'add') o.op = s.op;
    if (s.colour) o.colour = s.colour;
    if (s.hidden) o.hidden = true;
    if (s.sides !== undefined) o.sides = s.sides;
    if (s.round) o.round = round(s.round);
    if (s.repeat && s.repeat.count > 1) o.repeat = { count: s.repeat.count, step: s.repeat.step.map(round) };
    if (s.around && s.around.count > 1) o.around = { count: s.around.count, angle: round(s.around.angle) };
    if (s.mirror?.length) o.mirror = s.mirror;
    if (s.exprs && Object.keys(s.exprs).length) o.exprs = s.exprs;
    return `    ${JSON.stringify(o)}`;
  });
  const params = part.params?.length ? `  "params": [\n${part.params.map((p) => `    ${JSON.stringify({ name: p.name, expr: p.expr })}`).join(',\n')}\n  ],\n` : '';
  const components = part.components?.length ? `  "components": [\n${part.components.map((c) => `    ${JSON.stringify(componentOut(c))}`).join(',\n')}\n  ],\n` : '';
  const section = part.section ? `  "section": ${JSON.stringify(part.section)},\n` : '';
  // A face's way to six places: it is a direction, not a size.
  const place = (p: StressPlace) => ({ at: p.at.map(round), way: p.way.map((v) => Math.round(v * 1e6) / 1e6), ...(p.force ? { force: p.force.map(round) } : {}) });
  const stress = part.stress ? `  "stress": ${JSON.stringify({ ...part.stress, held: part.stress.held.map(place), loads: part.stress.loads.map(place) })},\n` : '';
  const drawing = part.drawing && Object.keys(part.drawing).length ? `  "drawing": ${JSON.stringify(part.drawing)},\n` : '';
  const mill = part.mill ? `  "mill": ${JSON.stringify(part.mill)},\n` : '';
  return `{\n  "version": 1,\n${params}${components}${section}${stress}${drawing}${mill}  "shapes": [${lines.length ? `\n${lines.join(',\n')}\n  ` : ''}]\n}\n`;
}

function componentOut(c: Component): Record<string, unknown> {
  return {
    id: c.id, name: c.name, ...(c.colour ? { colour: c.colour } : {}), ...(c.finish ? { finish: c.finish } : {}), ...(c.like ? { like: c.like } : {}), ...(c.at ? { at: c.at.map(round) } : {}), ...(c.turn ? { turn: c.turn.map(round) } : {}),
    ...(c.whole ? { whole: true } : {}), ...(c.fit ? { fit: true } : {}), ...(c.apart ? { apart: c.apart.map(round) } : {}), ...(c.runs ? { runs: { ...c.runs, turns: Math.round(c.runs.turns * 1e6) / 1e6, ...(c.runs.orbits ? { orbits: Math.round(c.runs.orbits * 1e6) / 1e6 } : {}) } } : {}), ...(c.hidden ? { hidden: true } : {}),
  };
}

export function freshId(part: Part): string {
  const used = new Set(part.shapes.map((s) => s.id));
  return apartId('s', part.shapes.length + 1, used);
}

/** A new shape of a kind, a sensible size, standing at `at`. */
export function newShape(part: Part, kind: ShapeKind | 'cone', at: Vec3 = [0, 0, 0]): Shape {
  const id = freshId(part);
  const base = { id, at, op: 'add' as const };
  switch (kind) {
    case 'box': return { ...base, name: 'Box', kind, size: [20, 20, 20] };
    case 'cylinder': return { ...base, name: 'Cylinder', kind, r: 10, h: 20 };
    case 'cone': return { ...base, name: 'Cone', kind: 'cylinder', r: 10, r2: 0, h: 20 };
    case 'sphere': return { ...base, name: 'Sphere', kind, r: 10 };
    case 'torus': return { ...base, name: 'Ring', kind, r: 15, tube: 4 };
    case 'prism': return { ...base, name: 'Prism', kind, points: OUTLINES.prism[0]!.points, h: 10 };
    case 'turned': return { ...base, name: 'Turned', kind, points: OUTLINES.turned[0]!.points };
    case 'gear': return { ...base, name: 'Gear', kind, teeth: 20, m: 2, h: 10 };
    case 'step': return { ...base, name: 'STEP solid', kind, size: [20, 20, 20] };
    case 'mesh': return { ...base, name: 'Mesh', kind, size: [20, 20, 20] };
    case 'fillet': return { id, at: [0, 0, 0], op: 'add', name: 'Round edges', kind, r: 1 };
    case 'chamfer': return { id, at: [0, 0, 0], op: 'add', name: 'Bevel edges', kind, d: 1 };
    case 'shell': return { id, at: [0, 0, 0], op: 'add', name: 'Hollow', kind, t: 2 };
  }
}

/** A shape's own box before it is turned and placed: base centre at the origin. */
export function localBox(s: Shape): { min: Vec3; max: Vec3 } {
  switch (s.kind) {
    // A finish has no body of its own to pick or frame.
    case 'fillet': case 'chamfer': case 'shell': return { min: [0, 0, 0], max: [0, 0, 0] };
    case 'box': { const [w, d, h] = s.size ?? [20, 20, 20]; return { min: [-w / 2, -d / 2, 0], max: [w / 2, d / 2, h] }; }
    case 'step':
    case 'mesh': { const k = s.scale ?? 1; const [w, d, h] = (s.size ?? [20, 20, 20]).map((x) => x * k) as Vec3; return { min: [-w / 2, -d / 2, 0], max: [w / 2, d / 2, h] }; }
    case 'cylinder': { const r = Math.max(s.r ?? 10, s.r2 ?? s.r ?? 10); return { min: [-r, -r, 0], max: [r, r, s.h ?? 20] }; }
    case 'sphere': { const r = s.r ?? 10; return { min: [-r, -r, 0], max: [r, r, 2 * r] }; }
    case 'gear': { const r = s.inside ? Math.max(s.r ?? 0, gearRadius(s) + 0.5) : gearRadius(s); return { min: [-r, -r, 0], max: [r, r, s.h ?? 10] }; }
    case 'torus': { const t = Math.min(s.tube ?? 4, s.r ?? 15); const r = (s.r ?? 15) + t; return { min: [-r, -r, 0], max: [r, r, 2 * t] }; }
    case 'prism': {
      const p = s.points?.length ? expandOutline(s.points, s.bulges) : [[0, 0] as [number, number]];
      const h = s.h ?? 10;
      return { min: [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), s.down ? -h : 0], max: [Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1])), s.down ? 0 : h] };
    }
    case 'turned': {
      const p = s.points?.length ? expandOutline(s.points, s.bulges) : [[0, 0] as [number, number]];
      const r = Math.max(0, ...p.map((q) => q[0]));
      return { min: [-r, -r, Math.min(...p.map((q) => q[1]))], max: [r, r, Math.max(...p.map((q) => q[1]))] };
    }
  }
}

/** Turns a point by degrees about x, then y, then z (as Manifold's rotate does). */
export function turnPoint(p: Vec3, turn?: Vec3): Vec3 {
  if (!turn) return p;
  let [x, y, z] = p;
  const [ax, ay, az] = turn.map((d) => (d * Math.PI) / 180) as Vec3;
  if (ax) { const c = Math.cos(ax), s = Math.sin(ax); [y, z] = [y * c - z * s, y * s + z * c]; }
  if (ay) { const c = Math.cos(ay), s = Math.sin(ay); [x, z] = [x * c + z * s, -x * s + z * c]; }
  if (az) { const c = Math.cos(az), s = Math.sin(az); [x, y] = [x * c - y * s, x * s + y * c]; }
  return [x, y, z];
}

/** The eight corners of a shape's box, turned and placed: what the view draws round the chosen shape. */
export function boxCorners(s: Shape): Vec3[] {
  const { min, max } = localBox(s);
  const out: Vec3[] = [];
  for (const z of [min[2], max[2]]) for (const y of [min[1], max[1]]) for (const x of [min[0], max[0]]) {
    const t = turnPoint([x, y, z], s.turn);
    out.push([t[0] + s.at[0], t[1] + s.at[1], t[2] + s.at[2]]);
  }
  return out;
}

/** A direction turned back into a shape's own frame: z, then y, then x. */
export function unturn(p: Vec3, turn?: Vec3): Vec3 {
  if (!turn) return p;
  const [ax, ay, az] = turn.map((deg) => (-deg * Math.PI) / 180) as Vec3;
  let [x, y, z] = p;
  if (az) { const c = Math.cos(az), sn = Math.sin(az); [x, y] = [x * c - y * sn, x * sn + y * c]; }
  if (ay) { const c = Math.cos(ay), sn = Math.sin(ay); [x, z] = [x * c + z * sn, -x * sn + z * c]; }
  if (ax) { const c = Math.cos(ax), sn = Math.sin(ax); [y, z] = [y * c - z * sn, y * sn + z * c]; }
  return [x, y, z];
}
/** A point of the part in a shape's own frame, its base center at the origin. */
export const intoShape = (s: Shape, p: Vec3): Vec3 => unturn([p[0] - s.at[0], p[1] - s.at[1], p[2] - s.at[2]], s.turn);

/** Where a ray from `o` along `d` first meets a shape's (turned) box, as a distance along it, or null. */
export function hitShape(s: Shape, o: Vec3, d: Vec3): number | null {
  const lo = intoShape(s, o);
  const ld = unturn(d, s.turn);
  const { min, max } = localBox(s);
  let t0 = -Infinity, t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ld[i]!) < 1e-12) { if (lo[i]! < min[i]! || lo[i]! > max[i]!) return null; continue; }
    const a = (min[i]! - lo[i]!) / ld[i]!, b = (max[i]! - lo[i]!) / ld[i]!;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (t1 < Math.max(t0, 0)) return null;
  return Math.max(t0, 0);
}

/** One copy of a shape: where a point of the shape goes (`there`), and back again (`back`, for points and directions). */
export interface Copy { there: (p: Vec3) => Vec3; back: (p: Vec3, isDirection?: boolean) => Vec3 }
const turnZ = (p: Vec3, deg: number): Vec3 => { if (!deg) return p; const a = (deg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a); return [p[0] * c - p[1] * sn, p[0] * sn + p[1] * c, p[2]]; };
export const MAX_COPIES = 400;
/** A shape's copies as the host makes them: in a row, then round the circle, then mirrored. The first is the shape. */
export function copiesOf(s: Shape): Copy[] {
  const row = s.repeat && s.repeat.count > 1 ? s.repeat : { count: 1, step: [0, 0, 0] as Vec3 };
  const around = s.around && s.around.count > 1 ? s.around : { count: 1, angle: 0 };
  const step = Math.abs(Math.abs(around.angle) - 360) < 1e-9 ? around.angle / around.count : around.angle / Math.max(1, around.count - 1);
  const flips: Vec3[] = [[1, 1, 1]];
  if (s.mirror?.includes('x')) flips.push(...flips.map((f) => [-f[0], f[1], f[2]] as Vec3));
  if (s.mirror?.includes('y')) flips.push(...flips.map((f) => [f[0], -f[1], f[2]] as Vec3));
  const out: Copy[] = [];
  for (const f of flips) for (let k = 0; k < around.count; k++) for (let j = 0; j < row.count; j++) {
    if (out.length >= MAX_COPIES) return out;
    const shift: Vec3 = [row.step[0] * j, row.step[1] * j, row.step[2] * j];
    const deg = step * k;
    out.push({
      there: (p) => { const q = turnZ([p[0] + shift[0], p[1] + shift[1], p[2] + shift[2]], deg); return [q[0] * f[0], q[1] * f[1], q[2] * f[2]]; },
      back: (p, isDirection) => { const q = turnZ([p[0] * f[0], p[1] * f[1], p[2] * f[2]], -deg); return isDirection ? q : [q[0] - shift[0], q[1] - shift[1], q[2] - shift[2]]; },
    });
  }
  return out;
}

/** Each copy's box corners: what the view draws round the chosen shape. */
export function copyBoxes(s: Shape): Vec3[][] {
  const corners = boxCorners(s);
  return copiesOf(s).map((c) => corners.map(c.there));
}

/** The shape nearest the eye along a ray, through any of its copies, if any; hidden ones are left out. */
export function pickShape(part: Part, o: Vec3, d: Vec3): string | null {
  let best: { id: string; t: number } | null = null;
  for (const s of part.shapes) {
    if (s.hidden || isFinish(s)) continue;
    for (const c of copiesOf(s)) {
      const t = hitShape(s, c.back(o), c.back(d, true));
      if (t !== null && (!best || t < best.t)) best = { id: s.id, t };
    }
  }
  return best?.id ?? null;
}

/** Outlines to start from: prisms are drawn from above (x, y), turned shapes as half their side (r out from the axis, z up). */
export const OUTLINES: { prism: { name: string; points: [number, number][] }[]; turned: { name: string; points: [number, number][] }[] } = {
  prism: [
    { name: 'Triangle', points: [[-10, -8], [10, -8], [0, 9]] },
    { name: 'Hexagon', points: Array.from({ length: 6 }, (_, i) => [round(10 * Math.cos((i * Math.PI) / 3)), round(10 * Math.sin((i * Math.PI) / 3))] as [number, number]) },
    { name: 'L shape', points: [[-10, -10], [10, -10], [10, -4], [-4, -4], [-4, 10], [-10, 10]] },
    { name: 'Star', points: Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 4.5 : 10; const a = Math.PI / 2 + (i * Math.PI) / 5; return [round(r * Math.cos(a)), round(r * Math.sin(a))] as [number, number]; }) },
    { name: 'Arrow', points: [[-10, -3], [2, -3], [2, -8], [10, 0], [2, 8], [2, 3], [-10, 3]] },
  ],
  turned: [
    { name: 'Cup', points: [[0, 0], [12, 0], [14, 30], [12, 30], [10, 2], [0, 2]] },
    { name: 'Knob', points: [[0, 0], [8, 0], [8, 4], [14, 8], [14, 14], [10, 18], [0, 18]] },
    { name: 'Bottle', points: [[0, 0], [15, 0], [15, 30], [6, 38], [6, 46], [0, 46]] },
    { name: 'Bowl', points: [[0, 0], [10, 0], [20, 8], [24, 16], [22, 16], [18, 9], [9, 2], [0, 2]] },
    { name: 'Spool', points: [[0, 0], [14, 0], [14, 3], [7, 3], [7, 17], [14, 17], [14, 20], [0, 20]] },
  ],
};

/** Twice the signed area of an outline: above zero when it runs anticlockwise. */
export function outlineArea(points: readonly [number, number][]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) { const p = points[i]!, q = points[(i + 1) % points.length]!; a += p[0] * q[1] - q[0] * p[1]; }
  return a;
}

/** Whether an outline crosses itself (which the kernel cannot make). */
export function crossesItself(points: readonly [number, number][]): boolean {
  const n = points.length;
  const cross = (a: [number, number], b: [number, number], c: [number, number]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j === i + 1 || (i === 0 && j === n - 1)) continue;
    const a = points[i]!, b = points[(i + 1) % n]!, c = points[j]!, d = points[(j + 1) % n]!;
    const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  }
  return false;
}

/** The part's colour: the first shape's. */
export function partColour(part: Part): string {
  return part.shapes[0]?.colour ?? PART_COLOUR;
}

/** What the host sends back for a built part. */
/** A component of a built assembly: its triangles, by the first one's number and how many. */
export interface BuiltComponent { id: string; first: number; count: number; volume: number; min: Vec3; max: Vec3 }
export interface PartMesh { /** An assembly's components; none in a part of one piece. */ components?: BuiltComponent[]; positions: Float32Array; triangles: Uint32Array; volume: number; min: Vec3; max: Vec3; problems: { id: string; problem: string }[]; pieces: number; overhang: number; base: number }

function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
export function readMesh(raw: { positions: string; triangles: string; volume: number; min: number[]; max: number[]; problems?: { id: string; problem: string }[]; pieces?: number; overhang?: number; base?: number; components?: { id: string; first: number; count: number; volume: number; min: number[]; max: number[] }[] }): PartMesh {
  return {
    positions: new Float32Array(fromBase64(raw.positions)),
    triangles: new Uint32Array(fromBase64(raw.triangles)),
    volume: raw.volume,
    min: [raw.min[0] ?? 0, raw.min[1] ?? 0, raw.min[2] ?? 0],
    max: [raw.max[0] ?? 0, raw.max[1] ?? 0, raw.max[2] ?? 0],
    problems: raw.problems ?? [],
    pieces: raw.pieces ?? 1,
    overhang: raw.overhang ?? 0,
    base: raw.base ?? 0,
    ...(raw.components?.length ? { components: raw.components.map((c) => ({ ...c, min: c.min as Vec3, max: c.max as Vec3 })) } : {}),
  };
}

/** Millimetres for people: "12.5 mm", up to two places. */
export function mm(x: number): string {
  return `${Math.round(x * 100) / 100} mm`;
}

/** Where a ray first meets the part's surface, snapped to a corner of the triangle it meets when one is near. */
export function hitMesh(mesh: PartMesh, o: Vec3, d: Vec3, snap = 0): Vec3 | null {
  const P = mesh.positions, T = mesh.triangles;
  let best = Infinity;
  let tri = -1;
  for (let i = 0; i < T.length; i += 3) {
    const a = T[i]! * 3, b = T[i + 1]! * 3, c = T[i + 2]! * 3;
    const e1: Vec3 = [P[b]! - P[a]!, P[b + 1]! - P[a + 1]!, P[b + 2]! - P[a + 2]!];
    const e2: Vec3 = [P[c]! - P[a]!, P[c + 1]! - P[a + 1]!, P[c + 2]! - P[a + 2]!];
    const h: Vec3 = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(det) < 1e-12) continue;
    const f = 1 / det;
    const sv: Vec3 = [o[0] - P[a]!, o[1] - P[a + 1]!, o[2] - P[a + 2]!];
    const u = f * (sv[0] * h[0] + sv[1] * h[1] + sv[2] * h[2]);
    if (u < 0 || u > 1) continue;
    const q: Vec3 = [sv[1] * e1[2] - sv[2] * e1[1], sv[2] * e1[0] - sv[0] * e1[2], sv[0] * e1[1] - sv[1] * e1[0]];
    const v = f * (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]);
    if (v < 0 || u + v > 1) continue;
    const t = f * (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]);
    if (t > 1e-6 && t < best) { best = t; tri = i; }
  }
  if (tri < 0) return null;
  const at: Vec3 = [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best];
  if (snap > 0) {
    for (let k = 0; k < 3; k++) {
      const j = T[tri + k]! * 3;
      const c: Vec3 = [P[j]!, P[j + 1]!, P[j + 2]!];
      if (Math.hypot(c[0] - at[0], c[1] - at[1], c[2] - at[2]) < snap) return c;
    }
  }
  return at;
}

/** Printers people have, by the space they print in (mm). */
export const PRINTERS: { id: string; name: string; bed: Vec3 }[] = [
  { id: 'bambu', name: 'Bambu Lab X1, P1 or A1', bed: [256, 256, 256] },
  { id: 'bambu-mini', name: 'Bambu Lab A1 mini', bed: [180, 180, 180] },
  { id: 'prusa', name: 'Prusa MK4 or MK3', bed: [250, 210, 220] },
  { id: 'prusa-mini', name: 'Prusa MINI', bed: [180, 180, 180] },
  { id: 'ender', name: 'Creality Ender 3', bed: [220, 220, 250] },
  { id: 'voron', name: 'Voron 2.4 (350)', bed: [350, 350, 340] },
];

export interface PrintCheck { id: string; ok: boolean; title: string; detail: string }
/** What would go wrong printing the part as it stands on the floor, on a printer with this space. */
/** Thin walls: thinner than two lines of a 0.4 mm nozzle where a little more than a speck of the surface is. */
function walls(mesh: PartMesh): PrintCheck {
  const { thinArea, thinnest } = thinWalls(mesh);
  const ok = thinArea < 1;
  const r = (x: number) => Math.round(x * 100) / 100;
  const area = thinArea >= 100 ? `${Math.round(thinArea / 10) / 10} cm²` : `${Math.round(thinArea * 10) / 10} mm²`;
  return {
    id: 'walls', ok, title: ok ? 'Walls thick enough' : 'Thin walls',
    detail: ok ? `Every wall is at least ${LEAST_WALL} mm thick, two lines of a 0.4 mm nozzle.` : `${area} of the surface is on walls thinner than ${LEAST_WALL} mm (the thinnest ${r(thinnest ?? 0)} mm). A printer may leave them out or gappy: make them thicker.`,
  };
}

export function printChecks(mesh: PartMesh, bed: Vec3): PrintCheck[] {
  const size: Vec3 = [0, 1, 2].map((i) => mesh.max[i]! - mesh.min[i]!) as Vec3;
  const r = (x: number) => Math.round(x * 10) / 10;
  const fits = size[0] <= bed[0] && size[1] <= bed[1] && size[2] <= bed[2];
  const fitsTurned = size[1] <= bed[0] && size[0] <= bed[1] && size[2] <= bed[2];
  const floor = mesh.min[2];
  const cm2 = (mm2: number) => `${r(mm2 / 100)} cm²`;
  return [
    {
      id: 'bed', ok: fits || fitsTurned, title: fits ? 'Fits the printer' : fitsTurned ? 'Fits the printer turned a quarter' : 'Too big for the printer',
      detail: `${size.map(r).join(' × ')} mm in a space of ${bed.join(' × ')} mm.`,
    },
    {
      id: 'floor', ok: Math.abs(floor) < 0.01, title: Math.abs(floor) < 0.01 ? 'Sits on the floor' : floor > 0 ? 'Floats above the floor' : 'Goes below the floor',
      detail: Math.abs(floor) < 0.01 ? 'Its lowest point is at height 0, where printing starts.' : `Its lowest point is at ${r(floor)} mm; a slicer drops it to 0, which may not be what you meant.`,
    },
    {
      id: 'pieces', ok: mesh.pieces <= 1, title: mesh.pieces <= 1 ? 'One piece' : `${mesh.pieces} separate pieces`,
      detail: mesh.pieces <= 1 ? 'Everything is joined.' : 'Some shapes do not touch the rest. That is fine for a set of parts; otherwise move them until they overlap.',
    },
    {
      id: 'overhang', ok: mesh.overhang < 25, title: mesh.overhang < 25 ? 'No steep overhangs' : 'Needs supports',
      detail: mesh.overhang < 25 ? 'Nothing hangs out further than 45°.' : `${cm2(mesh.overhang)} faces down more steeply than 45° above the floor. Turn the part so they face up, or let the slicer add supports.`,
    },
    walls(mesh),
    {
      id: 'base', ok: mesh.base >= Math.min(100, 0.1 * size[0] * size[1]), title: mesh.base >= Math.min(100, 0.1 * size[0] * size[1]) ? 'Stands firmly' : 'A small footprint',
      detail: mesh.base > 0 ? `${cm2(mesh.base)} sits flat on the floor.` : 'Nothing sits flat on the floor: it starts on a point or an edge. Turn it onto a flat face, or add a brim.',
    },
  ];
}

/** What Mobius is asked: the words, the part's shapes and size, and the chosen shape. */
export function modelPrompt(words: string, part: Part, chosen: Shape | null, mesh: PartMesh | null): string {
  const names = part.shapes.map((s) => `${s.name} (${s.op === 'add' ? '' : `${s.op}, `}${kindName(s).toLowerCase()}, id ${s.id}${s.in ? `, in ${s.in}` : ''})`).join(', ') || 'none yet';
  const size = mesh && mesh.triangles.length ? [0, 1, 2].map((i) => Math.round((mesh.max[i]! - mesh.min[i]!) * 10) / 10).join(' × ') + ' mm' : 'empty';
  return [
    `Model this part: "${words.trim()}".`,
    `It is ${size}; its shapes, in order: ${names}.`,
    part.components?.length ? `It is an assembly of components: ${part.components.map((c) => `${c.name} (id ${c.id})`).join(', ')}.` : '',
    chosen ? `The chosen shape is ${chosen.name} (id ${chosen.id}).` : '',
    'Read skills.read app:cad for the file format, then change the shapes in the file. Sizes are millimeters; z is up and the part stands on z = 0. Keep the ids of shapes you leave alone, and everything not asked about as it is.',
  ].filter(Boolean).join(' ');
}

/** Ready ideas for the CAD with Mobius box. */
export const MODEL_IDEAS = [
  'A box 80 by 50 by 30 with 2 mm walls and a lid that sits in it',
  'Four holes for M3 screws, 4 mm in from each corner',
  'Round the outside edges by 1 mm',
  'A wall hook that holds 20 mm, with two screw holes',
] as const;
