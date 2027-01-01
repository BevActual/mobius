/**
 * Places made by rule: a few numbers for the land, the water, the paths and what grows, worked out by a library Play
 * uses too (crates/mobius-worlds). The file keeps the rules and what was changed by hand, never the trees: the ground
 * and everything on it are made when the scene is drawn, the same ones every time.
 */
import { isNotesFailure } from '@mobius/shared';
import { freshGroup, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import { fromRust } from './scene-solids';
import { asGrown, footOf, newGrown, pattern, standingAt, type Grown, type Growth, type Spot } from './scene-places';
import { LIT, STYLES, houseParts, housesMade, type House, type Style } from './scene-houses';
import { shapeOf } from './scene-modifiers';

export type Form = 'hill' | 'hills' | 'valley' | 'bay' | 'island' | 'flat';
export type Goes = 'top' | 'across' | 'along';
export interface Path { goes: Goes | [number, number][]; wide: number }
export interface Grows {
  what: Grown;
  /** How much of the room it takes (0 to 1), and metres between two of them at least. */
  thick: number; apart: number;
  vary: number; lean: number;
  /** The steepest ground it stands on, in degrees; whether it stands in clumps (0 to 1); metres it keeps off a path. */
  steep: number; clumps: number; off: number;
  /** Only this near to a path or to the water, in metres. */
  near?: 'path' | 'water'; within?: number;
}
/** Houses along streets that find their own way. */
export interface Village {
  /** As many as there is room for, up to this. */
  houses: number;
  /** Its middle, from the place's own; without it, where the ground suits it best. */
  at?: [number, number]; near?: 'path' | 'water';
  /** Metres between two houses at least, how wide its streets are, and how much the houses differ (0 to 1). */
  apart: number; street: number; vary: number;
}
export interface HandDab { at: [number, number]; r: number; more: boolean; what?: Grown }
/** What the person changed, which stays when the rules change. */
export interface Hand {
  /** Things put somewhere else and things taken away, by the name each always has. */
  moved: Record<string, [number, number]>; gone: string[];
  dabs: HandDab[];
  /** Ground raised or lowered: x, y, how wide, by how much. */
  raised: [number, number, number, number][];
  /** Things of the person's own that stand on it: the ground is level under them. `z` is how high it was when last seen. */
  yours: { id: string; r: number; z: number }[];
}
/** What the season has made of it; a desert has only the one. */
export type Look = 'spring' | 'meadow' | 'autumn' | 'snow' | 'desert';
export interface World {
  name: string;
  /** Where its middle is. */
  at: Vec3;
  /** The way it is worked out, so that a place goes on looking as it did when the rules get better. */
  version: number; chance: number; wide: number;
  land: { form: Form; high: number; rough: number; worn: number };
  water?: { level: number };
  paths: Path[];
  grows: Grows[];
  village?: Village;
  look: Look;
  hand: Hand;
}
/** One of the things a place is drawn as. The file has the place's rules instead. */
export interface PlacePart { of: string; part: string }

export const FORMS: Record<Form, { label: string; about: string }> = {
  hill: { label: 'One hill', about: 'With lower ground round it' }, hills: { label: 'Hills', about: 'Up and down all over' }, valley: { label: 'Valley', about: 'High on both sides' },
  bay: { label: 'Bay', about: 'Land that meets the sea' }, island: { label: 'Island', about: 'Water all round' }, flat: { label: 'Level', about: 'Hardly a rise' },
};
export const WAYS: Record<Goes, string> = { top: 'Up to the highest place', across: 'From front to back', along: 'From left to right' };
/** What the ground of each look is painted with. */
export const LOOKS: Record<Look, { label: string; colours: Record<'grass' | 'dry' | 'rock' | 'sand' | 'path', string>; water: string }> = {
  spring: { label: 'Spring', colours: { grass: '#5f9a34', dry: '#8fae4a', rock: '#7f7c76', sand: '#d2b27a', path: '#a57f58' }, water: '#235a5e' },
  meadow: { label: 'Summer', colours: { grass: '#4f7d30', dry: '#83963f', rock: '#7d7a74', sand: '#d2b27a', path: '#a57f58' }, water: '#1f4f55' },
  autumn: { label: 'Autumn', colours: { grass: '#8a7a34', dry: '#b0843c', rock: '#7c756c', sand: '#c9a873', path: '#8d6a49' }, water: '#2b4a4c' },
  desert: { label: 'Dry all year', colours: { grass: '#cda46a', dry: '#dcbb82', rock: '#a9704c', sand: '#e3c48d', path: '#b98d5c' }, water: '#1f6a6c' },
  snow: { label: 'Winter', colours: { grass: '#eef3f8', dry: '#dde6ef', rock: '#6f7278', sand: '#c9ced2', path: '#b9b4ad' }, water: '#27424f' },
};
/** How each thing grows until it is said otherwise. */
export const HABITS: Record<Grown, Omit<Grows, 'what'>> = {
  pines: { thick: 0.85, apart: 2.8, vary: 0.4, lean: 3, steep: 42, clumps: 0.4, off: 1.1 },
  trees: { thick: 0.6, apart: 5.5, vary: 0.35, lean: 4, steep: 32, clumps: 0.6, off: 1.4 },
  bushes: { thick: 0.5, apart: 2.4, vary: 0.45, lean: 6, steep: 40, clumps: 0.7, off: 0.4 },
  grass: { thick: 0.9, apart: 0.55, vary: 0.4, lean: 12, steep: 42, clumps: 0.35, off: 0, near: 'path', within: 9 },
  flowers: { thick: 0.55, apart: 0.9, vary: 0.3, lean: 10, steep: 35, clumps: 0.8, off: 0.1, near: 'path', within: 12 },
  reeds: { thick: 0.9, apart: 0.7, vary: 0.35, lean: 8, steep: 35, clumps: 0.7, off: 0.2, near: 'water', within: 4 },
  rocks: { thick: 0.45, apart: 6, vary: 0.6, lean: 14, steep: 60, clumps: 0.5, off: 0.3 },
};
export const WIDEST = 1000;
export const VILLAGE: Village = { houses: 24, apart: 3, street: 3.2, vary: 0.5 };
const styleOf = (look: Look): Style => (look === 'desert' ? STYLES.desert : look === 'snow' ? STYLES.snow : STYLES.village);
const EMPTY: Hand = { moved: {}, gone: [], dabs: [], raised: [], yours: [] };

const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 5000) : []);
const numbers = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));
const oneOf = <T extends string>(v: unknown, all: Record<T, unknown>, or: T): T => (typeof v === 'string' && Object.hasOwn(all, v) ? (v as T) : or);
const plain = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export const isWorld = (v: unknown): boolean => !!v && typeof v === 'object' && 'land' in v;
/** The places made by rule among the file's `places`: the ones that say what their land is. */
export function readWorlds(v: unknown, objects: readonly SceneObject[]): World[] {
  const out: World[] = [], ids = new Set(objects.map((o) => o.id));
  for (const p of list(v).slice(0, 8)) {
    if (!isWorld(p)) continue;
    const r = p as Record<string, unknown>, name = typeof r.name === 'string' ? r.name.trim().slice(0, 80) : '', land = plain(r.land), h = plain(r.hand);
    if (!name || out.some((w) => w.name === name) || objects.some((o) => o.group === name)) continue;
    const seen = new Set<string>();
    const grows = list(r.grows).slice(0, 24).flatMap((g): Grows[] => {
      const q = plain(typeof g === 'string' ? { what: g } : g);
      if (typeof q.what !== 'string' || !Object.hasOwn(HABITS, q.what) || seen.has(q.what)) return [];
      seen.add(q.what);
      const what = q.what as Grown, d = HABITS[what], near = q.near === null || q.near === '' ? undefined : q.near === 'path' || q.near === 'water' ? q.near : d.near;
      return [{ what, thick: num(q.thick, d.thick, 0, 1), apart: num(q.apart, d.apart, 0.1, 100), vary: num(q.vary, d.vary, 0, 0.9), lean: num(q.lean, d.lean, 0, 60), steep: num(q.steep, d.steep, 1, 89), clumps: num(q.clumps, d.clumps, 0, 1), off: num(q.off, d.off, 0, 100), ...(near ? { near, within: num(q.within, d.within ?? 8, 0.1, 1000) } : {}) }];
    });
    const paths = list(r.paths).slice(0, 12).flatMap((q): Path[] => {
      const w = plain(q), through = Array.isArray(w.goes) ? w.goes.filter((c): c is [number, number] => numbers(c, 2)) : null;
      if (through) return through.length > 1 ? [{ goes: through, wide: num(w.wide, 1.8, 0.3, 20) }] : [];
      return [{ goes: oneOf(w.goes, WAYS, 'top'), wide: num(w.wide, 1.8, 0.3, 20) }];
    });
    out.push({
      name, at: numbers(r.at, 3) ? (r.at as Vec3) : [0, 0, 0], version: num(r.version, 1, 1, 1), chance: Math.round(num(r.chance, 1, 0, 2 ** 53 - 1)), wide: num(r.wide, 120, 16, WIDEST),
      land: { form: oneOf(land.form, FORMS, 'hills'), high: num(land.high, 14, 0, 200), rough: num(land.rough, 0.35, 0, 1), worn: num(land.worn, 0.4, 0, 1) },
      ...(r.water && typeof r.water === 'object' ? { water: { level: num(plain(r.water).level, 0, -200, 200) } } : {}),
      paths, grows, ...(r.village && typeof r.village === 'object' ? { village: readVillage(plain(r.village)) } : {}), look: oneOf(r.look, LOOKS, 'meadow'),
      hand: {
        moved: Object.fromEntries(Object.entries(plain(h.moved)).filter((e): e is [string, [number, number]] => numbers(e[1], 2)).slice(0, 5000)),
        gone: list(h.gone).filter((g): g is string => typeof g === 'string'),
        dabs: list(h.dabs).flatMap((d): HandDab[] => { const q = plain(d); return numbers(q.at, 2) && num(q.r, 0, 0, 200) > 0 ? [{ at: q.at as [number, number], r: num(q.r, 1, 0, 200), more: q.more === true, ...(typeof q.what === 'string' && Object.hasOwn(HABITS, q.what) ? { what: q.what as Grown } : {}) }] : []; }),
        raised: list(h.raised).filter((d): d is [number, number, number, number] => numbers(d, 4) && d[2]! > 0),
        yours: list(h.yours).flatMap((y) => { const q = plain(y); return typeof q.id === 'string' && ids.has(q.id) ? [{ id: q.id, r: num(q.r, 1, 0.05, 100), z: num(q.z, 0, -1e4, 1e4) }] : []; }).slice(0, 500),
      },
    });
  }
  return out;
}
const readVillage = (v: Record<string, unknown>): Village => ({
  houses: Math.round(num(v.houses, VILLAGE.houses, 1, 400)), apart: num(v.apart, VILLAGE.apart, 0.5, 100), street: num(v.street, VILLAGE.street, 0.5, 20), vary: num(v.vary, VILLAGE.vary, 0, 1),
  ...(numbers(v.at, 2) ? { at: v.at as [number, number] } : {}), ...(v.near === 'path' || v.near === 'water' ? { near: v.near } : {}),
});
const tidy = (v: number) => Math.round(v * 1000) / 1000;
/** A place as the file has it: without what is as it usually is. */
export function writeWorld(w: World, objects: readonly SceneObject[] = []): Record<string, unknown> {
  // Moved by hand, all its things go with its land.
  const at = objects.find((o) => o.place?.of === w.name && o.place.part === 'land')?.at ?? w.at;
  const h = w.hand, hand = {
    ...(Object.keys(h.moved).length ? { moved: Object.fromEntries(Object.entries(h.moved).map(([id, p]) => [id, p.map(tidy)])) } : {}), ...(h.gone.length ? { gone: h.gone } : {}),
    ...(h.dabs.length ? { dabs: h.dabs.map((d) => ({ ...d, at: d.at.map(tidy), r: tidy(d.r) })) } : {}), ...(h.raised.length ? { raised: h.raised.map((r) => r.map(tidy)) } : {}), ...(h.yours.length ? { yours: h.yours.map((y) => ({ ...y, r: tidy(y.r), z: tidy(y.z) })) } : {}),
  };
  return {
    name: w.name, version: w.version, chance: w.chance, wide: tidy(w.wide), ...(at.some((v) => Math.abs(v) > 5e-4) ? { at: at.map(tidy) } : {}), look: w.look, land: w.land, ...(w.water ? { water: w.water } : {}), paths: w.paths,
    grows: w.grows.map((g) => { const d = HABITS[g.what]; return { ...Object.fromEntries(Object.entries(g).filter(([k, v]) => k === 'what' || k === 'thick' || k === 'apart' || d[k as keyof typeof d] !== v)), ...(!g.near && d.near ? { near: '' } : {}) }; }),
    ...(w.village ? { village: { ...w.village, ...(w.village.at ? { at: w.village.at.map(tidy) } : {}) } } : {}), ...(Object.keys(hand).length ? { hand } : {}),
  };
}

// ---- Its things in the scene. ----
const partId = (name: string, part: string) => `${name}/${part}`;
/** The things a place is drawn as, all in its group: the land, the water, and each kind of what grows as its pattern. */
export function partsOfWorld(w: World): SceneObject[] {
  const whole = { at: w.at, turn: [0, 0, 0] as Vec3, scale: [1, 1, 1] as Vec3, group: w.name, smooth: true }, mesh = { positions: [], indices: [] };
  const out: SceneObject[] = [{ id: partId(w.name, 'land'), name: 'Land', kind: 'mesh', ...whole, material: { colour: '#ffffff', metal: 0, rough: 0.95 }, mesh, place: { of: w.name, part: 'land' } }];
  out.push({ id: partId(w.name, 'side'), name: 'Side', kind: 'mesh', ...whole, smooth: false, material: { colour: '#5f4d3b', metal: 0, rough: 0.95 }, mesh, place: { of: w.name, part: 'side' } });
  if (w.water) out.push({ id: partId(w.name, 'water'), name: 'Water', kind: 'mesh', ...whole, material: { colour: LOOKS[w.look].water, metal: 0, rough: 0.06, coat: 1, surface: { kind: 'ripples', colour: LOOKS[w.look].water, size: 1.6, depth: 0.12 } }, mesh, place: { of: w.name, part: 'water' } });
  if (w.village) for (const h of houseParts(styleOf(w.look))) out.push({ id: partId(w.name, h.part), name: h.name, kind: 'mesh', ...whole, smooth: false, material: h.material, mesh, place: { of: w.name, part: 'houses' } });
  for (const g of w.grows) for (const o of patternOf(g.what, w.look).parts) out.push({ ...o, id: partId(w.name, o.id), group: w.name, place: { of: w.name, part: g.what } });
  return out;
}
interface Ready { parts: SceneObject[]; kinds: string[][] }
const ready = new Map<string, Ready>();
/** One of each kind of a ready thing, in the colours of the place's look. */
function patternOf(what: Grown, look: Look): Ready {
  const key = `${what} ${look}`, had = ready.get(key);
  if (had) return had;
  const ground: SceneObject = { id: 'ground', name: 'Ground', kind: 'plane', at: [0, 0, 0], turn: [0, 0, 0], scale: [9, 9, 1] };
  const made = newGrown({ version: 1, world: { colour: '#000000', strength: 1 }, objects: [ground] }, what, ground), tint = TINTS[look]?.[what];
  // Named by its place in the pattern, so that what is chosen stays chosen when the season changes.
  const called = new Map(made.objects.map((o, i) => [o.id, `${what}-${i + 1}`]));
  const size = SIZES[what] ?? 1, parts = made.objects.map((o) => ({ ...o, at: o.at.map((v) => v * size) as Vec3, scale: o.scale.map((v) => v * size) as Vec3, id: called.get(o.id)!, ...(tint && o.material && !/^(Trunk|Rock)/.test(o.name) ? { material: { ...o.material, colour: tint[Number(/\d+/.exec(o.name)?.[0] ?? 1) % tint.length]! } } : {}) }));
  const out = { parts, kinds: (made.place.kinds ?? [made.objects.map((o) => o.id)]).map((k) => k.map((id) => called.get(id)!)) };
  ready.set(key, out);
  return out;
}
/** Made larger than by themselves: beside a person a forest stands tall. */
const SIZES: Partial<Record<Grown, number>> = { pines: 1.7, trees: 1.3, rocks: 1.5, flowers: 1.4, grass: 1.3 };
const TINTS: Partial<Record<Look, Partial<Record<Grown, string[]>>>> = {
  spring: { trees: ['#f0b9c6', '#8dba4a', '#f6e3e6', '#a3c95a'], bushes: ['#8fbf4c', '#e9dc6a', '#7fb048'], grass: ['#7db03c', '#92bf4a', '#6fa338'], pines: ['#3c7a48', '#4a8a50', '#356f44'] },
  autumn: { trees: ['#c4622a', '#d68f2e', '#a8432a', '#8f7a2c'], bushes: ['#a35f2c', '#8d7a34'], grass: ['#a08a3e', '#b39a4a', '#8a7a35'], pines: ['#2f5a38', '#3a6440', '#2a5034'] },
  desert: { grass: ['#b79a55', '#a98b49', '#c4a862'], bushes: ['#7f8450', '#93905a'], trees: ['#7d8a4c', '#8c9455'], pines: ['#5f7a48', '#6b8350'] },
  snow: { pines: ['#c9d6dd', '#5d7c73', '#dfe8ee', '#4e6f68'], trees: ['#cfdae2', '#e2eaf0', '#bccad4'], bushes: ['#d5dfe6', '#a9b9b7'], grass: ['#c2c7b4', '#d9dccf', '#aeb5a4'] },
};

// ---- Worked out. ----
export interface Lost { id?: string; stand?: number; why: 'water' | 'outside' }
interface Answer { step: number; across: number; heights: number[]; picture: string; water: number | null; grown: { what: string; ids: string[]; spots: number[] }[]; houses?: { ids: string[]; spots: number[] }; lost: Lost[] }
/** A place worked out: its ground, and where each thing stands with the name it always has. */
export interface Made { step: number; across: number; heights: number[]; picture: string; grown: Map<Grown, { ids: string[]; spots: Spot[]; byHand: boolean[] }>; houses: House[]; lost: Lost[]; key: string }
export type WorldMaker = (ask: unknown) => Promise<Answer | { problem: string }>;
const byShell: WorldMaker = async (ask) => {
  const got = await window.mobius?.scene?.place?.(ask);
  return !got ? { problem: 'A place needs the Mobius app.' } : isNotesFailure(got) ? { problem: got.message } : (got as unknown as Answer);
};
let maker: WorldMaker = byShell;
/** Another way to work places out, for tests; null goes back to the shell. */
export function setWorldMaker(m: WorldMaker | null) { maker = m ?? byShell; answers.clear(); asking.clear(); lastOf.clear(); pictures.clear(); }

const answers = new Map<string, Made | { problem: string }>(), lastOf = new Map<string, Made>(), pictures = new Map<string, string>();
/** The rules as the library is asked about them, and what its answer is known by. */
function askOf(w: World, objects: readonly SceneObject[]) {
  const { name: _name, look, at, hand: { yours, ...hand }, grows, ...rules } = w, by = new Map(objects.map((o) => [o.id, o]));
  const stands = yours.flatMap((y) => { const o = by.get(y.id); return o ? [[tidy(o.at[0] - at[0]), tidy(o.at[1] - at[1]), y.r]] : []; });
  return { ...rules, grows: grows.map((g) => ({ ...g, kinds: patternOf(g.what, look).kinds.length })), hand: { ...hand, stands }, look: LOOKS[look].colours };
}
/** A place worked out, or null while it is; as it last was meanwhile, when `last`. */
export function madeWorld(w: World, objects: readonly SceneObject[], last = true): Made | null {
  const ask = askOf(w, objects), key = JSON.stringify(ask), had = answers.get(key);
  if (had) { if ('problem' in had) return null; lastOf.set(w.name, had); return had; }
  // One at a time: while a slider moves, the numbers in between are left out, and whoever draws asks again once this one is in.
  const busy = asking.get(w.name);
  if (busy) { fromRust(busy, () => Promise.reject(new Error('It is being worked out.'))); return last ? lastOf.get(w.name) ?? null : null; }
  const name = `place:${++made}`;
  asking.set(w.name, name);
  fromRust(name, async () => {
    const got = await maker(ask).catch((e: unknown) => ({ problem: e instanceof Error ? e.message : 'This place could not be worked out.' }));
    asking.delete(w.name);
    if (answers.size >= 12) answers.delete(answers.keys().next().value!);
    if ('problem' in got) { answers.set(key, got); return got; }
    if (pictures.size >= 16) pictures.delete(pictures.keys().next().value!);
    pictures.set(name, got.picture);
    const grown = new Map(got.grown.map((g) => [g.what as Grown, { ids: g.ids, spots: g.ids.map((_, i): Spot => { const [x, y, z, turn, size, lean, way, kind] = g.spots.slice(i * 9, i * 9 + 8) as [number, number, number, number, number, number, number, number]; return { x, y, z, turn, size, lean, way, kind }; }), byHand: g.ids.map((_, i) => !!g.spots[i * 9 + 8]) }] as const));
    const houses = (got.houses?.ids ?? []).map((id, i): House => { const [x, y, z, turn, wide, deep, floors, chance, byHand] = got.houses!.spots.slice(i * 9, i * 9 + 9) as [number, number, number, number, number, number, number, number, number]; return { id, at: [x, y, z], turn, wide, deep, floors, chance, byHand: !!byHand }; });
    answers.set(key, { step: got.step, across: got.across, heights: got.heights, picture: name, grown, houses, lost: got.lost, key: name });
    return { positions: [], indices: [] };
  });
  return last ? lastOf.get(w.name) ?? null : null;
}
let made = 0;
const asking = new Map<string, string>();
/** Why a place could not be made, or null. */
export function worldProblem(w: World, objects: readonly SceneObject[]): string | null { const had = answers.get(JSON.stringify(askOf(w, objects))); return had && 'problem' in had ? had.problem : null; }
/** The picture painted over a place's ground, by its address in a material. */
export const groundPicture = (ref: string): string | null => pictures.get(ref) ?? null;

/** How high a place's ground is, in the world; null beside it. */
export function groundAt(w: World, m: Made, x: number, y: number): number | null {
  const half = ((m.across - 1) * m.step) / 2, u = (x - w.at[0] + half) / m.step, v = (y - w.at[1] + half) / m.step;
  if (u < 0 || v < 0 || u > m.across - 1 || v > m.across - 1) return null;
  const i = Math.min(m.across - 2, Math.floor(u)), j = Math.min(m.across - 2, Math.floor(v)), a = u - i, b = v - j, h = (p: number, q: number) => m.heights[(j + q) * m.across + i + p]!;
  // On the halves each square is drawn as, split from its low corner to its high one.
  return w.at[2] + (a >= b ? h(0, 0) + (h(1, 0) - h(0, 0)) * a + (h(1, 1) - h(1, 0)) * b : h(0, 0) + (h(0, 1) - h(0, 0)) * b + (h(1, 1) - h(0, 1)) * a);
}
type Mesh = NonNullable<SceneObject['mesh']>;
const asMesh = (positions: Float32Array, indices: Uint32Array | number[], uvs?: Float32Array): Mesh => ({ positions: positions as unknown as number[], indices: indices as unknown as number[], ...(uvs ? { uvs: uvs as unknown as number[] } : {}) });
/** The ground as one sheet, with sides that go down to a level foot, as if it were cut out of the land round it. */
function landMesh(m: Made): { land: Mesh; side: Mesh } {
  const n = m.across, half = ((n - 1) * m.step) / 2, rim: number[] = [];
  for (let i = 0; i < n; i++) rim.push(i);
  for (let j = 1; j < n; j++) rim.push(j * n + n - 1);
  for (let i = n - 2; i >= 0; i--) rim.push((n - 1) * n + i);
  for (let j = n - 2; j >= 0; j--) rim.push(j * n);
  let low = Infinity;
  for (const h of m.heights) low = Math.min(low, h);
  const positions = new Float32Array(n * n * 3), uvs = new Float32Array(n * n * 2), indices = new Uint32Array((n - 1) * (n - 1) * 6);
  const place = (from: number, z: number): Vec3 => [(from % n) * m.step - half, Math.floor(from / n) * m.step - half, z];
  for (let k = 0; k < n * n; k++) { positions.set(place(k, m.heights[k]!), k * 3); uvs.set([(k % n) / (n - 1), 1 - Math.floor(k / n) / (n - 1)], k * 2); }
  let t = 0;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; indices.set([a, a + 1, a + n + 1, a, a + n + 1, a + n], t); t += 6; }
  const side: number[] = rim.flatMap((from) => [...place(from, m.heights[from]!), ...place(from, low - Math.max(0.6, half * 0.02))]), round: number[] = [];
  for (let k = 0; k + 1 < rim.length; k++) round.push(k * 2, k * 2 + 1, k * 2 + 3, k * 2, k * 2 + 3, k * 2 + 2);
  return { land: asMesh(positions, indices, uvs), side: asMesh(new Float32Array(side), round) };
}
/** Still water: the squares of the ground some of which lies under it. */
function waterMesh(m: Made, level: number): Mesh | null {
  const n = m.across, half = ((n - 1) * m.step) / 2, at = new Map<number, number>(), positions: number[] = [], indices: number[] = [];
  const corner = (k: number) => { let c = at.get(k); if (c === undefined) { c = positions.length / 3; at.set(k, c); positions.push((k % n) * m.step - half, Math.floor(k / n) * m.step - half, level); } return c; };
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i;
    if (Math.min(m.heights[a]!, m.heights[a + 1]!, m.heights[a + n]!, m.heights[a + n + 1]!) >= level) continue;
    const [p, q, r, s] = [corner(a), corner(a + 1), corner(a + n + 1), corner(a + n)];
    indices.push(p, q, r, p, r, s);
  }
  return indices.length ? asMesh(new Float32Array(positions), indices) : null;
}

/** One of a place's things as it is drawn: a sheet, or a shape and where it stands. */
type Drawn = Mesh | Growth | null;
const drawnOnce = new Map<string, Map<string, Drawn>>();
function drawnOf(w: World, m: Made): Map<string, Drawn> {
  const key = `${m.key} ${w.look} ${w.water?.level ?? ''}`, had = drawnOnce.get(key);
  if (had) return had;
  const out = new Map<string, Drawn>(Object.entries(landMesh(m)));
  if (w.water) out.set('water', waterMesh(m, w.water.level));
  if (w.village && m.houses.length) for (const [part, mesh] of housesMade(m.houses, styleOf(w.look))) out.set(part, mesh);
  for (const g of w.grows) {
    const p = patternOf(g.what, w.look), all = m.grown.get(g.what)?.spots ?? [];
    p.kinds.forEach((k, i) => {
      const own = p.parts.filter((o) => k.includes(o.id)), foot = footOf(own), mine = all.filter((s) => s.kind === i), copies = mine.length ? standingAt(mine, foot) : null;
      for (const o of own) { const shape = copies && shapeOf(o); out.set(o.id, shape ? { mesh: patternOnce(`${w.look} ${o.id}`, () => pattern(o, shape, foot)), copies } : null); }
    });
  }
  if (drawnOnce.size >= 6) drawnOnce.delete(drawnOnce.keys().next().value!);
  drawnOnce.set(key, out);
  return out;
}
const shapesOnce = new Map<string, Mesh>();
/** Each ready thing's shape is made once, whatever place it stands in. */
function patternOnce(key: string, make: () => Mesh): Mesh { let had = shapesOnce.get(key); if (!had) shapesOnce.set(key, had = make()); return had; }
/** So dark that lamps are lit indoors: no sky by day, and hardly a sun. */
const isDark = (doc: SceneDoc): boolean => doc.world.sky !== 'day' && !doc.objects.some((o) => o.kind === 'light' && o.light?.type === 'sun' && !o.hidden && o.light.power > 1);
const SHEETS = ['land', 'side', 'water'];
/** The scene with its places made: each one's things as they are drawn. */
export function madeWorlds(doc: SceneDoc): SceneDoc {
  if (!doc.worlds?.length) return doc;
  const made = new Map(doc.worlds.map((w) => { const m = madeWorld(w, doc.objects); return [w.name, m && { w, m, drawn: drawnOf(w, m) }] as const; }));
  const dark = isDark(doc);
  return { ...doc, objects: doc.objects.map((o) => {
    const at = o.place && made.get(o.place.of);
    if (!o.place) return o;
    const as = at ? at.drawn.get(SHEETS.includes(o.place.part) ? o.place.part : o.id.slice(o.place.of.length + 1)) : null;
    if (!at || !as) return { ...o, hidden: true };
    if ('copies' in as) return asGrown(o, as, at.w.at);
    return { ...o, kind: 'mesh' as const, at: at.w.at, turn: [0, 0, 0] as Vec3, scale: [1, 1, 1] as Vec3, mesh: as, ...(o.place.part === 'land' ? { material: { ...o.material!, texture: at.m.picture } } : dark && o.id.endsWith('/lit') ? { material: LIT } : {}) };
  }) };
}
/** How high the ground of the scene's places is there; null beside them all. */
export function worldHeight(doc: SceneDoc, x: number, y: number): number | null {
  let high: number | null = null;
  for (const w of doc.worlds ?? []) { const m = madeWorld(w, doc.objects), z = m && groundAt(w, m, x, y); if (z !== null && (high === null || z > high)) high = z; }
  return high;
}
/** Where a tree, a stone or a house of a place stands, from its middle; null where there is none by this name. */
export function standsAt(m: Made, id: string): Vec3 | null {
  const house = m.houses.find((h) => h.id === id);
  if (house) return house.at;
  for (const g of m.grown.values()) { const i = g.ids.indexOf(id); if (i >= 0) { const s = g.spots[i]!; return [s.x, s.y, s.z]; } }
  return null;
}
/** What of a place is under this point of its ground, or stands nearest to it within a metre or so: a tree, a stone, a house. */
export function thingAt(w: World, m: Made, x: number, y: number, reach = 1.5, only?: string): { id: string } | null {
  let best: { id: string } | null = null, far = reach;
  if (!only || only === 'houses') for (const h of m.houses) { const d = Math.max(0, Math.hypot(h.at[0] + w.at[0] - x, h.at[1] + w.at[1] - y) - h.deep / 2); if (d < far) { far = d; best = { id: h.id }; } }
  for (const [what, g] of m.grown) if (!only || only === what) g.spots.forEach((spot, i) => { const d = Math.hypot(spot.x + w.at[0] - x, spot.y + w.at[1] - y); if (d < far) { far = d; best = { id: g.ids[i]! }; } });
  return best;
}
/** Things of the person's own whose ground has moved since they were last seen, and how high it is under them now. */
export function movedGround(doc: SceneDoc): { world: string; id: string; z: number; by: number }[] {
  return (doc.worlds ?? []).flatMap((w) => {
    const m = madeWorld(w, doc.objects, false);
    return !m ? [] : w.hand.yours.flatMap((y) => { const o = doc.objects.find((v) => v.id === y.id), z = o ? groundAt(w, m, o.at[0], o.at[1]) : null; return z !== null && Math.abs(z - y.z) > 0.002 ? [{ world: w.name, id: y.id, z, by: z - y.z }] : []; });
  });
}

// ---- Making one, and saying what it is. ----
export function newWorld(doc: SceneDoc, at: Vec3 = [0, 0, 0]): World {
  const name = freshGroup(doc.objects, 'Forest');
  return { name, at, version: 1, chance: 7, wide: 120, land: { form: 'hill', high: 16, rough: 0.35, worn: 0.4 }, paths: [{ goes: 'top', wide: 1.8 }], grows: (['pines', 'bushes', 'rocks', 'flowers', 'grass'] as const).map((what) => ({ what, ...HABITS[what] })), look: 'meadow', hand: structuredClone(EMPTY) };
}
const share = (v: number, words: readonly string[]) => words[Math.min(words.length - 1, Math.floor(v * words.length))]!;
export const thickWords = (v: number): string => (v <= 0 ? 'None' : share(v, ['A few', 'Thinly', 'Scattered', 'Many', 'Close together']));
export const roughWords = (v: number): string => share(v, ['Smooth', 'A little', 'Some', 'Rough', 'Broken']);
/** Each rule in a few words, as its line in the panel says it. */
export const landWords = (w: World): string => `${FORMS[w.land.form].label}, ${Math.round(w.land.high)} m high`;
export const pathWords = (p: Path): string => `${typeof p.goes === 'string' ? WAYS[p.goes] : 'As you drew it'}, ${tidy(p.wide)} m wide`;
const NEAR = { path: 'beside a path', water: 'by the water' };
export const villageWords = (v: Village): string => `${v.houses === 1 ? 'One house' : `${v.houses} houses`}${v.near ? `, ${NEAR[v.near]}` : ''}`;
export const growsWords = (g: Grows): string => `${thickWords(g.thick)}${g.near === 'path' ? ', beside the path' : g.near === 'water' ? ', by the water' : ''}`;
export function handWords(h: Hand, objects: readonly SceneObject[]): string[] {
  const moved = Object.keys(h.moved).filter((id) => !h.gone.includes(id)).length, out: string[] = [], many = (n: number, one: string, more: string) => { if (n) out.push(`${n} ${n === 1 ? one : more}`); };
  many(moved, 'thing moved', 'things moved'); many(h.gone.length, 'thing taken away', 'things taken away');
  if (h.dabs.some((d) => !d.more)) out.push('a clearing');
  if (h.dabs.some((d) => d.more)) out.push('planting');
  if (h.raised.length) out.push('ground raised or lowered');
  for (const y of h.yours) { const o = objects.find((v) => v.id === y.id); if (o) out.push(o.group ?? o.name); }
  // Said as a sentence is: "Hut, 2 things moved, a clearing".
  return out;
}
export const GROWN_NAMES = Object.keys(HABITS) as Grown[];
