/**
 * People for the 3D app: a real human body, made from a few numbers (how old, how tall, how heavy), dressed, with hair
 * and a face that can change. The body, its shapes and bones, the clothes, hair and skins are MakeHuman's, all CC0, as
 * scripts/people/body.py keeps them. In a scene's file a person is those numbers on its character; its parts are
 * objects only while the scene is open (`partsOf`), their shapes worked out here (`bodyFor`).
 */
import { readHair, type Hair } from './scene-hair';
import { groundPicture } from './scene-worlds';
import WORN_LIST from '../../assets/people/worn.json' with { type: 'json' };
import type { Joint, Joints } from './scene-character';
import type { Material, SceneObject, Vec3 } from './scene-format';
import { fromRust } from './scene-solids';

export type Tone = 'light' | 'tan' | 'dark';
export type EyeColour = 'blue' | 'brown' | 'green' | 'grey';
export interface Person {
  /** 0 (a woman) to 1 (a man); anywhere between. */
  sex: number;
  /** In years, 18 to 90. */
  age: number;
  tone: Tone;
  /** 0 to 1, 0.5 usual: how heavy, how strong. */
  weight: number; muscle: number;
  /** How tall, in metres, without shoes and hair. */
  height: number;
  /** Its features (`FACE`), -1 to 1 each; 0 when missing. */
  face?: Record<string, number>;
  /** How it looks: smiling, surprised and so on. */
  mood?: Mood;
  eyes: EyeColour;
  /** A style by its name, or `strands`: hair grown strand by strand, as `strands` says (scene-hair.ts). */
  hair?: { style: string; colour: string; strands?: Omit<Hair, 'colour'> };
  /** What it wears, by name (`WORN`), each with its color (white: as it is made). Always at least a top and a bottom, or an outfit. */
  wear: { what: string; colour?: string }[];
}
export const FACE = { noseWide: 'Nose width', noseLong: 'Nose length', noseOut: 'Nose depth', noseHump: 'Nose bridge', mouthWide: 'Mouth width', lips: 'Lips', chinLong: 'Chin length', chinWide: 'Chin width', jaw: 'Jaw', headWide: 'Head width', headLong: 'Head length', cheeks: 'Cheeks', eyesBig: 'Eye size', eyesTurn: 'Eye tilt', eyesApart: 'Eyes apart', ears: 'Ears' } as const;
/** Each look, from the small moves of a face. */
export const MOODS = {
  smile: { name: 'Smile', units: { 'mouth-corner-puller': 0.75, 'mouth-elevation': 0.12, 'eye-left-slit': 0.25, 'eye-right-slit': 0.25 } },
  serious: { name: 'Serious', units: { 'eyebrows-left-down': 0.6, 'eyebrows-right-down': 0.6, 'mouth-compression': 0.4 } },
  sad: { name: 'Sad', units: { 'eyebrows-left-inner-up': 0.9, 'eyebrows-right-inner-up': 0.9, 'mouth-depression': 0.5 } },
  surprised: { name: 'Surprised', units: { 'eyebrows-left-up': 1, 'eyebrows-right-up': 1, 'mouth-open': 0.5, 'eye-left-opened-up': 0.8, 'eye-right-opened-up': 0.8 } },
  asleep: { name: 'Eyes closed', units: { 'eye-left-closure': 1, 'eye-right-closure': 1 } },
} as const;
export type Mood = keyof typeof MOODS;
type Kind = 'top' | 'bottom' | 'outfit' | 'shoes' | 'hat' | 'hair' | 'eyes' | 'brows' | 'lashes';
export const WORN = WORN_LIST as Record<string, { kind: Kind; name: string; /** What it is made in, for a thing of one color that takes any other. */ colour?: string }>;
export const wornOf = (kind: Kind): string[] => Object.keys(WORN).filter((k) => WORN[k]!.kind === kind);

export const NEW_PERSON: Person = { sex: 1, age: 30, tone: 'tan', weight: 0.5, muscle: 0.55, height: 1.78, eyes: 'brown', hair: { style: 'short', colour: '#4a3527' }, wear: [{ what: 'sweater', colour: '#3f6f8f' }, { what: 'trousers' }, { what: 'ankle-boots' }] };

// ---- The files ----
// Asked for when a file is wanted, so that this module can be read outside Vite too (the e2e specs read the sample files).
let found: Record<string, string> | undefined;
const urls = () => (found ??= import.meta.glob<string>('../../assets/people/*.{bin,webp}', { eager: true, query: '?url', import: 'default' }));
type Parts = Record<string, [kind: 'f32' | 'u16' | 'i16' | 'u32' | 'u8', at: number, count: number]>;
interface File { head: Record<string, unknown> & { parts: Parts }; get: (name: string) => Float32Array | Uint16Array | Int16Array | Uint32Array | Uint8Array }
const VIEWS = { f32: Float32Array, u16: Uint16Array, i16: Int16Array, u32: Uint32Array, u8: Uint8Array };
export function readParts(file: ArrayBuffer): File {
  const size = new DataView(file).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as File['head'];
  return { head, get: (name) => { const [kind, at, count] = head.parts[name]!; return new VIEWS[kind](file, 4 + size + at, count); } };
}
const files = new Map<string, File>();
/** For tests: a file as read from the disk. */
export const setPart = (name: string, file: ArrayBuffer) => { files.set(name, readParts(file)); };
const need = async (name: string) => {
  if (files.has(name)) return;
  const r = await fetch(urls()[`../../assets/people/${name}.bin`]!);
  if (!r.ok) throw new Error('A part of a person could not be read.');
  files.set(name, readParts(await r.arrayBuffer()));
};
/** Whether its hair is grown strand by strand. */
export const grown = (p: Person): boolean => p.hair?.style === STRANDS;
export const STRANDS = 'strands';
/** Shoulder-long hair, to begin with. */
export const NEW_STRANDS: Omit<Hair, 'colour'> = { many: 14_000, long: 0.24, thick: 0.0009, curl: 0.15, tuft: 0.55, hang: 0.85, vary: 0.2, flat: 0.95 };
const wearing = (p: Person): string[] => ['eyes', 'brows', 'lashes', ...(p.hair && !grown(p) ? [p.hair.style] : []), ...p.wear.map((w) => w.what)];
const allOf = (p: Person) => ['body', ...wearing(p)];
export const peopleReady = async (people: readonly Person[]): Promise<void> => { await Promise.all([...new Set(people.flatMap(allOf))].map(need)); };
/** How many files have been read: a scene with people in it is read again when more have. */
export const peopleVersion = () => files.size;
/** Asks for the files that are not there; whoever draws shapes is told when they are (`onSolids`). False while the body itself is not. */
function here(p: Person): boolean {
  const names = allOf(p).filter((n) => !files.has(n));
  if (names.length && typeof window !== 'undefined') fromRust(`people:${names.join()}`, async () => { await Promise.all(names.map(need)); return { positions: [], indices: [] }; });
  return files.has('body');
}

/** A picture of ours a material shows, a person's ('people:…') or a place's ground, by its address; null when it is not one. */
export const ourPicture = (ref: string): string | null => (ref.startsWith('people:') ? urls()[`../../assets/people/${ref.slice(7)}.webp`] ?? null : groundPicture(ref));

/** The same as a PNG, for files other apps read. */
export async function asPng(url: string): Promise<{ dataUrl: string }> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  c.getContext('2d')!.drawImage(img, 0, 0);
  return { dataUrl: c.toDataURL('image/png') };
}

// ---- The body ----
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
/** How much of each of its shapes a body is; `taller` runs from -1 to 1. */
export function sharesOf(p: Person, taller = 0): Map<string, number> {
  const out = new Map<string, number>(), add = (name: string, v: number) => { if (v > 1e-4) out.set(name, (out.get(name) ?? 0) + v); };
  const old = clamp((p.age - 25) / 65);
  const three = (v: number): [string, number][] => (v < 0.5 ? [['min', 1 - v * 2], ['average', v * 2]] : [['average', 2 - v * 2], ['max', v * 2 - 1]]);
  for (const [sex, s] of [['male', clamp(p.sex)], ['female', 1 - clamp(p.sex)]] as const) for (const [age, a] of [['young', 1 - old], ['old', old]] as const) {
    const k = s * a;
    add(`${sex}-${age}-${p.tone}`, k);
    for (const [m, mv] of three(clamp(p.muscle))) for (const [w, wv] of three(clamp(p.weight))) add(`${sex}-${age}-${m}-${w}`, k * mv * wv);
    if (taller) add(`${sex}-${age}-${taller < 0 ? 'min' : 'max'}height`, k * Math.abs(taller));
  }
  for (const [name, v] of Object.entries(p.face ?? {})) if (name in FACE) add(`${name}${v < 0 ? '-' : '+'}`, clamp(Math.abs(v)));
  if (p.mood) for (const [unit, v] of Object.entries(MOODS[p.mood].units)) add(`face:${unit}`, v);
  return out;
}

export interface Shaped { mesh: NonNullable<SceneObject['mesh']>; bones: Uint8Array; holds: Float32Array }
export interface Bone { name: string; on: number; from: Vec3; to: Vec3 }
export interface Body { bones: Bone[]; joints: Joints; parts: Map<string, Shaped> }
const BODY_JOINTS: Record<Joint, [bone: string, end: 'from' | 'to']> = {
  hips: ['pelvis', 'from'], chest: ['spine_03', 'from'], neck: ['neck_01', 'from'], head: ['head', 'to'],
  shoulderL: ['upperarm_l', 'from'], elbowL: ['lowerarm_l', 'from'], wristL: ['hand_l', 'from'], handL: ['middle_01_l', 'from'],
  shoulderR: ['upperarm_r', 'from'], elbowR: ['lowerarm_r', 'from'], wristR: ['hand_r', 'from'], handR: ['middle_01_r', 'from'],
  hipL: ['thigh_l', 'from'], kneeL: ['calf_l', 'from'], ankleL: ['foot_l', 'from'], toeL: ['ball_l', 'from'],
  hipR: ['thigh_r', 'from'], kneeR: ['calf_r', 'from'], ankleR: ['foot_r', 'from'], toeR: ['ball_r', 'from'],
};
const made = new Map<string, Body>();
const KEEP = 24;

/** What its shape depends on, and which of its files are there. */
export const personKey = (p: Person): string => JSON.stringify([p.sex, p.age, p.tone, p.weight, p.muscle, p.height, p.face, p.mood, grown(p), allOf(p).filter((n) => files.has(n))]);
/** Its bones and its parts as built, standing at 0, 0, 0 on its soles; null while the body is read; what it wears is there once that is read too. */
export function bodyFor(p: Person): Body | null {
  const key = personKey(p), had = made.get(key);
  if (had) { made.delete(key); made.set(key, had); return had; }
  if (!here(p)) return null;
  const f = files.get('body')!, at = Float32Array.from(f.get('base')), most = f.head.shapes as Record<string, number>;
  const give = (shares: Map<string, number>, to: Float32Array) => { for (const [name, share] of shares) {
    if (!(name in most)) continue;
    const I = f.get(`${name}.i`), D = f.get(`${name}.d`), k = (share * most[name]!) / 32767;
    for (let n = 0; n < I.length; n++) { const i = I[n]! * 3; to[i]! += D[n * 3]! * k; to[i + 1]! += D[n * 3 + 1]! * k; to[i + 2]! += D[n * 3 + 2]! * k; }
  } };
  const plain = sharesOf(p);
  give(plain, at);
  // As tall as it is asked to be: how far its crown and soles come apart with the shape for tall, or short, says how much of it to take.
  const skin = f.get('of'), tallOf = (a: Float32Array) => { let lo = Infinity, hi = -Infinity; for (const c of skin) { const z = a[c * 3 + 2]!; if (z < lo) lo = z; if (z > hi) hi = z; } return hi - lo; };
  const now = tallOf(at), way = p.height < now ? -1 : 1, whole = Float32Array.from(at), only = (share: number) => new Map([...sharesOf(p, share)].filter(([name]) => name.endsWith('height')));
  give(only(way), whole);
  give(only(way * clamp((p.height - now) / (tallOf(whole) - now || 1), 0, 1.3)), at);
  const shapes: { name: string; at: Float32Array; of: ArrayLike<number>; uv: ArrayLike<number>; tri: ArrayLike<number> & Iterable<number>; bone: ArrayLike<number>; hold: ArrayLike<number> }[] = [], hidden = new Set<number>();
  for (const name of wearing(p)) {
    const g = files.get(name);
    if (!g) continue;
    const ref = g.get('ref'), part = g.get('part'), off = g.get('off'), n = ref.length / 3, own = new Float32Array(n * 3);
    // Its offsets grow with the body it is on.
    const grown = (g.head.scale as [number, number, number][]).map(([a, b, was], k) => (was ? Math.abs(at[a * 3 + k]! - at[b * 3 + k]!) / was : 1));
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      let v = off[i * 3 + k]! * grown[k]!;
      for (let c = 0; c < 3; c++) v += part[i * 3 + c]! * at[ref[i * 3 + c]! * 3 + k]!;
      own[i * 3 + k] = v;
    }
    if (g.head.parts.hide) for (const i of g.get('hide')) hidden.add(i);
    shapes.push({ name, at: own, of: g.get('of'), uv: g.get('uv'), tri: g.get('tri'), bone: g.get('bone'), hold: g.get('hold') });
  }
  // A shirt is worn over what is on the legs: that ends under its hem, a little nearer the body.
  const top = p.wear.find((w) => WORN[w.what]!.kind === 'top'), bottom = p.wear.find((w) => WORN[w.what]!.kind === 'bottom'), over = shapes.find((s) => s.name === top?.what), under = shapes.find((s) => s.name === bottom?.what);
  if (over && under) under.tri = tuck(under, over, at, hidden);
  // The skin its clothes cover is not there, so it never shows through them.
  const of = f.get('of'), all = f.get('tri'), seen: number[] = [];
  for (let t = 0; t < all.length; t += 3) if (!(hidden.has(of[all[t]!]!) && hidden.has(of[all[t + 1]!]!) && hidden.has(of[all[t + 2]!]!))) seen.push(all[t]!, all[t + 1]!, all[t + 2]!);
  shapes.unshift({ name: 'body', at, of, uv: f.get('uv'), tri: seen, bone: f.get('bone'), hold: f.get('hold') });
  // It stands on the lowest of what is drawn: its soles, or its shoes'.
  let floor = Infinity;
  for (const s of shapes) for (const i of s.tri) floor = Math.min(floor, s.at[s.of[i]! * 3 + 2]!);
  const mean = (list: readonly number[]): Vec3 => [0, 1, 2].map((k) => list.reduce((n, i) => n + at[i * 3 + k]!, 0) / list.length - (k === 2 ? floor : 0)) as Vec3;
  const bones = (f.head.bones as { name: string; on: number; from: number[]; to: number[] }[]).map((b): Bone => ({ name: b.name, on: b.on, from: mean(b.from), to: mean(b.to) }));
  const bald = grown(p) ? hairless(at, shapes.find((s) => s.name === 'eyes')?.at) : null;
  const parts = new Map(shapes.map((s): [string, Shaped] => {
    // Only the corners that are drawn.
    const go = new Map<number, number>(), indices: number[] = [];
    for (const i of s.tri) { let n = go.get(i); if (n === undefined) { n = go.size; go.set(i, n); } indices.push(n); }
    const N = go.size, positions = new Array<number>(N * 3), uvs = new Array<number>(N * 2), round = new Array<number>(N), b = new Uint8Array(N * 4), h = new Float32Array(N * 4), first = new Map<number, number>();
    for (const [i, n] of go) {
      const c = s.of[i]!;
      if (!first.has(c)) first.set(c, n);
      round[n] = first.get(c)!;
      for (let k = 0; k < 3; k++) positions[n * 3 + k] = s.at[c * 3 + k]! - (k === 2 ? floor : 0);
      uvs[n * 2] = s.uv[i * 2]!; uvs[n * 2 + 1] = s.uv[i * 2 + 1]!;
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += s.hold[c * 4 + k]!;
      for (let k = 0; k < 4; k++) { b[n * 4 + k] = s.bone[c * 4 + k]!; h[n * 4 + k] = s.hold[c * 4 + k]! / (sum || 1); }
    }
    const masked = bald && s.name === 'body' ? Array.from(go.keys(), (i) => bald[s.of[i]!]!) : null;
    return [s.name, { mesh: { positions, indices, uvs, round, ...(masked ? { masked } : {}) }, bones: b, holds: h }];
  }));
  const named = new Map(bones.map((b) => [b.name, b]));
  const body: Body = { bones, parts, joints: Object.fromEntries(Object.entries(BODY_JOINTS).map(([k, [bone, end]]) => [k, named.get(bone)![end]])) as unknown as Joints };
  made.set(key, body);
  if (made.size > KEEP) made.delete(made.keys().next().value!);
  return body;
}

/** How much each corner of the body is kept free of hair: all but the scalp, from the forehead over the ears to the nape. */
function hairless(at: Float32Array, eyes: Float32Array | undefined): Float32Array {
  const n = at.length / 3, out = new Float32Array(n).fill(1);
  if (!eyes?.length) return out;
  const eye = [1, 2].map((k) => { let s = 0; for (let i = k; i < eyes.length; i += 3) s += eyes[i]!; return s / (eyes.length / 3); }) as [number, number];
  let top = -Infinity, front = Infinity, back = -Infinity;
  for (let i = 0; i < n; i++) top = Math.max(top, at[i * 3 + 2]!);
  const tall = top - eye[1];
  const head = (i: number) => at[i * 3 + 2]! > eye[1] - tall && Math.abs(at[i * 3]!) < tall;
  for (let i = 0; i < n; i++) if (head(i) && at[i * 3 + 2]! > eye[1] + tall * 0.2) { front = Math.min(front, at[i * 3 + 1]!); back = Math.max(back, at[i * 3 + 1]!); }
  // Without its ears, which stand out beside it.
  let wide = 0; for (let i = 0; i < n; i++) if (head(i) && at[i * 3 + 2]! > eye[1] + tall * 0.45) wide = Math.max(wide, Math.abs(at[i * 3]!));
  for (let i = 0; i < n; i++) {
    if (!head(i)) continue;
    const y = (at[i * 3 + 1]! - front) / (back - front), z = (at[i * 3 + 2]! - eye[1]) / tall, line = y < 0.22 ? 0.62 - y * 0.5 : y < 0.5 ? 0.51 - ((y - 0.22) / 0.28) * 0.35 : y < 0.62 ? 0.16 : 0.16 - ((y - 0.62) / 0.38) * 0.95;
    if (Math.abs(at[i * 3]!) > wide * 1.02 && z < 0.4) continue;
    out[i] = 1 - clamp((z - line) / 0.06);
  }
  return out;
}

interface Cloth { at: Float32Array; of: ArrayLike<number>; tri: ArrayLike<number> & Iterable<number> }
/** How far under the hem the other goes on, in metres. */
const UNDER = 0.05;
/** What is left of `under` below the hem of `over`, round the body; its corners there are drawn in, and no skin is left there. */
function tuck(under: Cloth, over: Cloth, skin: Float32Array, hidden: Set<number>): number[] {
  const ROUND = 32, hem = new Float32Array(ROUND).fill(Infinity), way = new Float32Array(ROUND), wide = 0.3;
  const sector = (x: number, y: number) => Math.floor(((Math.atan2(y, x) / (2 * Math.PI) + 1) % 1) * ROUND) % ROUND;
  for (const i of over.tri) { const c = over.of[i]! * 3, x = over.at[c]!, y = over.at[c + 1]!, z = over.at[c + 2]!; if (Math.abs(x) > wide) continue; const s = sector(x, y); if (z < hem[s]!) { hem[s] = z; way[s] = Math.hypot(x, y); } }
  const low = Math.min(...hem);
  for (let s = 0; s < ROUND; s++) if (hem[s] === Infinity) hem[s] = low;
  const higher = (at: Float32Array, c: number) => { const x = at[c * 3]!, y = at[c * 3 + 1]!; return Math.abs(x) > wide ? -1 : at[c * 3 + 2]! - hem[sector(x, y)]!; }, above = (c: number) => higher(under.at, c), out: number[] = [], tri = under.tri;
  for (let t = 0; t < tri.length; t += 3) if (![0, 1, 2].every((k) => above(under.of[tri[t + k]!]!) > UNDER)) out.push(tri[t]!, tri[t + 1]!, tri[t + 2]!);
  const high = Array.from({ length: under.at.length / 3 }, (_, c) => above(c));
  high.forEach((h, c) => { if (h <= -0.02) return; const r = Math.hypot(under.at[c * 3]!, under.at[c * 3 + 1]!) || 1, k = 1 - Math.min(0.03, 0.03 * ((h + 0.02) / 0.04)) / r; under.at[c * 3]! *= k; under.at[c * 3 + 1]! *= k; });
  for (let c = 0; c < skin.length / 3; c++) { const h = higher(skin, c); if (h > -0.06 && h < UNDER + 0.06) hidden.add(c); }
  return out;
}

// ---- Its parts in a scene ----
const skinOf = (p: Person) => `skin-${p.tone}-${p.sex >= 0.5 ? 'm' : 'f'}-${p.age < 42 ? 'young' : p.age < 64 ? 'middle' : 'old'}`;
export const AS_MADE = '#ffffff';
export interface Stands { at: Vec3; turn: Vec3; scale: Vec3; hidden?: true }
export const partId = (name: string, part: string) => `${name}:${part}`;
/** A person as things of the scene, all in its group. */
export function partsOf(p: Person, name: string, stands: Stands, taken: Set<string> = new Set()): SceneObject[] {
  const one = (part: string, called: string, material: Material): SceneObject => {
    let id = partId(name, part);
    while (taken.has(id)) id += '+';
    taken.add(id);
    return { id, name: called, kind: 'person', at: [...stands.at], turn: [...stands.turn], scale: [...stands.scale], material, smooth: true, group: name, person: { who: p, part }, ...(part === 'body' && grown(p) ? { hair: { ...NEW_STRANDS, ...p.hair!.strands, colour: p.hair!.colour } } : {}), ...(stands.hidden ? { hidden: true } : {}) };
  };
  return ['body', ...wearing(p)].map((part) => one(part, part === 'body' ? 'Skin' : WORN[part]!.name, lookOfPart(p, part)));
}
/** What a part is made of when nobody has changed it. */
function lookOfPart(p: Person, part: string): Material {
  const kind = WORN[part]?.kind, look = (rough: number, colour = AS_MADE, texture = part, cut = false): Material => ({ colour, metal: 0, rough, texture: `people:${texture}`, ...(cut ? { cut: true as const } : {}) });
  if (part === 'body') return { ...look(0.5, AS_MADE, skinOf(p)), soft: 0.2, relief: 0.3 };
  if (kind === 'eyes') return look(0.1, AS_MADE, `eyes-${p.eyes}`, true);
  if (kind === 'lashes') return look(0.8, '#1c1512', part, true);
  if (kind === 'brows' || kind === 'hair') return look(kind === 'hair' ? 0.7 : 0.8, p.hair?.colour ?? '#4a3527', part, true);
  return { ...look(kind === 'shoes' ? 0.5 : 0.85, p.wear.find((w) => w.what === part)?.colour ?? asMade(part)), relief: kind === 'shoes' ? 0.2 : 0.4 };
}
const asMade = (part: string) => WORN[part]?.colour ?? AS_MADE;

const num = (v: unknown, d: number, lo = 0, hi = 1) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const hex = (v: unknown): string | undefined => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
const uncoloured = ({ colour: _colour, ...rest }: Hair): Omit<Hair, 'colour'> => rest;
/** A person from the file's numbers. Someone with too little on is given a T-shirt or trousers. */
export function readPerson(v: unknown): Person | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>, one = <T extends string>(x: unknown, list: readonly T[], d: T): T => (list.includes(x as T) ? (x as T) : d);
  const wear = (Array.isArray(r.wear) ? r.wear : []).flatMap((w: unknown): Person['wear'] => {
    const what = typeof w === 'string' ? w : (w as { what?: unknown } | null)?.what, c = hex((w as { colour?: unknown } | null)?.colour);
    return typeof what === 'string' && what in WORN && !['hair', 'eyes', 'brows', 'lashes'].includes(WORN[what]!.kind) ? [{ what, ...(c && c !== asMade(what) ? { colour: c } : {}) }] : [];
  });
  const hair = r.hair as { style?: unknown; colour?: unknown } | null | undefined, style = typeof hair?.style === 'string' && (hair.style === STRANDS || WORN[hair.style]?.kind === 'hair') ? hair.style : null, strands = style === STRANDS ? readHair({ ...NEW_STRANDS, ...(hair as { strands?: object }).strands }) : undefined;
  const face = Object.fromEntries(Object.entries((r.face ?? {}) as Record<string, unknown>).filter(([k, x]) => k in FACE && typeof x === 'number' && x !== 0).map(([k, x]) => [k, num(x, 0, -1, 1)]));
  return {
    sex: num(r.sex, 0.5), age: num(r.age, 30, 18, 90), tone: one(r.tone, ['light', 'tan', 'dark'] as const, 'tan'), weight: num(r.weight, 0.5), muscle: num(r.muscle, 0.5), height: num(r.height, num(r.sex, 0.5) >= 0.5 ? 1.76 : 1.64, 1.3, 2.2),
    ...(Object.keys(face).length ? { face } : {}), ...(typeof r.mood === 'string' && r.mood in MOODS ? { mood: r.mood as Mood } : {}), eyes: one(r.eyes, ['blue', 'brown', 'green', 'grey'] as const, 'brown'),
    ...(style ? { hair: { style, colour: hex(hair?.colour) ?? '#4a3527', ...(strands ? { strands: uncoloured(strands) } : {}) } } : {}), wear: dressed(wear),
  };
}
/** One of each kind; an outfit in place of a top and a bottom, and never without either. */
export function dressed(wear: Person['wear']): Person['wear'] {
  const by = new Map<Kind, Person['wear'][number]>();
  for (const w of wear) {
    const kind = WORN[w.what]!.kind;
    if (kind === 'outfit') { by.delete('top'); by.delete('bottom'); } else if (kind === 'top' || kind === 'bottom') by.delete('outfit');
    by.set(kind, w);
  }
  if (!by.has('outfit')) { if (!by.has('top')) by.set('top', { what: 'tee' }); if (!by.has('bottom')) by.set('bottom', { what: 'trousers' }); }
  return [...by.values()];
}
const tidy = (v: Vec3): Vec3 => v.map((x) => Math.round(x * 1e4) / 1e4 + 0) as Vec3;
/** A person as the file has it, from its things as they are now: their colors, and without the ones taken away. */
export function writePerson(things: readonly SceneObject[]): Record<string, unknown> {
  const by = new Map(things.map((o) => [o.person!.part, o])), body = by.get('body') ?? things[0]!, p = body.person!.who, colour = (part: string) => by.get(part)?.material?.colour, looks: Record<string, unknown> = {};
  const { hair, wear, ...rest } = p, style = hair && (grown(p) ? body : by.get(hair.style));
  const now: Person = { ...rest, ...(hair && style ? { hair: grown(p) ? hair : { style: hair.style, colour: colour(hair.style) ?? hair.colour } } : {}), wear: wear.filter((w) => by.has(w.what)).map((w) => { const c = colour(w.what); return { what: w.what, ...(c && c !== asMade(w.what) ? { colour: c } : {}) }; }) };
  for (const [part, o] of by) {
    const is = o.material, was = lookOfPart(now, part);
    if (is && [...new Set([...Object.keys(is), ...Object.keys(was)])].some((k) => is[k as keyof Material] !== was[k as keyof Material])) { const { texture: _texture, cut: _cut, ...own } = is; looks[part] = own; }
  }
  const still = (v: Vec3, or: number) => v.every((x) => x === or), scale = tidy(body.scale), turn = tidy(body.turn);
  return { person: now, at: tidy(body.at), ...(still(turn, 0) ? {} : { turn }), ...(still(scale, 1) ? {} : { scale }), ...(body.hidden ? { hidden: true } : {}), ...(Object.keys(looks).length ? { looks } : {}) };
}
/** The person a character is, or null for one that is not. */
export const personOf = (objects: readonly SceneObject[], name: string): Person | null => objects.find((o) => o.person && o.group === name)?.person!.who ?? null;
/** A new person to add to a scene, standing at a place. */
export function newPerson(objects: readonly SceneObject[], at: Vec3): { name: string; objects: SceneObject[] } {
  const names = new Set(objects.map((o) => o.group));
  let name = 'Person';
  for (let n = 2; names.has(name); n++) name = `Person ${n}`;
  return { name, objects: partsOf(NEW_PERSON, name, { at, turn: [0, 0, 0], scale: [1, 1, 1] }) };
}
/** The scene's things with a character made into this person: its parts are new, where it stands and what else it has stay. */
export function withPerson(objects: readonly SceneObject[], name: string, p: Person): SceneObject[] {
  const had = objects.filter((o) => o.person && o.group === name), body = had.find((o) => o.person!.part === 'body') ?? had[0], first = body ? objects.indexOf(had[0]!) : objects.length;
  const made = partsOf(p, name, body ? { at: body.at, turn: body.turn, scale: body.scale, ...(body.hidden ? { hidden: true } : {}) } : { at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1] });
  return [...objects.slice(0, first).filter((o) => !had.includes(o)), ...made, ...objects.slice(first).filter((o) => !had.includes(o))];
}
/** The people a scene's text has in it, their files read: for whoever draws it once and cannot be told when they come. */
export async function peopleIn(text: string): Promise<void> {
  if (!text.includes('"person"')) return;
  let raw: { characters?: unknown } | null;
  try { raw = JSON.parse(text) as { characters?: unknown } | null; } catch { return; }
  await peopleReady((Array.isArray(raw?.characters) ? raw.characters as ({ person?: unknown } | null)[] : []).flatMap((c) => readPerson(c?.person) ?? [])).catch(() => undefined);
}
