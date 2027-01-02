/**
 * People for the 3D app: a real human body, made from a few numbers (how old, how tall, how heavy), dressed, with hair
 * and a face that can change. The body, its shapes and bones, the clothes, hair and skins are MakeHuman's, all CC0, as
 * scripts/people/body.py keeps them. In a scene's file a person is those numbers on its character; its parts are
 * objects only while the scene is open (`partsOf`), their shapes worked out here (`bodyFor`).
 */
import { evened, finer as finerCloth, hemmed } from './scene-finer';
import { pulled, type Pull } from './scene-pull';
import { BEARDS, GROWS, MOST_FACES, USUAL, bodyPictures, bodyRough, clothPicture, faceOn, facePictures, pictureMade, strandsOn, turnEyes, type Grows, type GrowsOn, type Over, type Real } from './scene-face';
import { EXPRESS, LOOKS, gazeOf, movesFor, readLook, type Look } from './scene-express';
import { readMakeup, readMarks, type Surface } from './scene-skin';
import { readHair, type Hair } from './scene-hair';
import { groundPicture } from './scene-worlds';
import WORN_LIST from '../../assets/people/worn.json' with { type: 'json' };
import type { Joint, Joints } from './scene-character';
import { smoothNormals, type Material, type SceneObject, type Vec3 } from './scene-format';
import { MADE } from './scene-made';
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
  /** Its features (`FACE` and the finer ones in `PARTS`), -1 to 1 each; 0 when missing. One that has two sides can be said for one alone: `earsOut:l`, `earsOut:r`. */
  face?: Record<string, number>;
  /** The same for the parts of its body. */
  build?: Record<string, number>;
  /** A lifelike head, a mix of scanned ones (scene-face.ts), in place of the body's own. */
  real?: Real;
  /** How it looks: smiling, surprised and so on. */
  mood?: Mood;
  eyes: EyeColour;
  /** A style by its name, or `strands`: hair grown strand by strand, as `strands` says (scene-hair.ts). */
  hair?: { style: string; colour: string; strands?: Omit<Hair, 'colour'> };
  /** What it wears, by name (`WORN`), each with its color (white: as it is made). Always at least a top and a bottom, or an outfit. */
  wear: { what: string; colour?: string }[];
}
export const FACE = { noseWide: 'Nose width', noseLong: 'Nose length', noseOut: 'Nose depth', noseHump: 'Nose bridge', mouthWide: 'Mouth width', lips: 'Lips', chinLong: 'Chin length', chinWide: 'Chin width', jaw: 'Jaw', headWide: 'Head width', headLong: 'Head length', cheeks: 'Cheeks', eyesBig: 'Eye size', eyesTurn: 'Eye tilt', eyesApart: 'Eyes apart', ears: 'Ears' } as const;
/** Every part of a person that is shaped by hand, as it is looked for: its sliders by name, one that only goes one way with `up`, one with a left and a right with `sides`. */
type Shaping = { name: string; up?: true; sides?: true };
const two = (name: string): Shaping => ({ name, sides: true }), one = (name: string): Shaping => ({ name });
export const PARTS: Record<string, { name: string; on: 'build' | 'face'; has: Record<string, Shaping> }> = {
  chest: { name: 'Shoulders and chest', on: 'build', has: { shoulders: one('Shoulders'), chest: one('Chest'), chestDeep: one('Chest depth'), pecs: one('Chest muscle'), bust: one('Bust'), back: one('Back muscle'), taper: one('Taper'), torsoLong: one('Torso length') } },
  waist: { name: 'Waist and hips', on: 'build', has: { waist: one('Waist'), waistHigh: one('Waist height'), belly: one('Belly'), pregnant: { name: 'Pregnant', up: true }, hips: one('Hips'), hipsWide: one('Hip width'), seat: one('Seat') } },
  arms: { name: 'Arms', on: 'build', has: { upperArmLong: one('Upper length'), foreArmLong: one('Lower length'), deltoids: two('Shoulders'), upperArmMuscle: two('Upper muscle'), upperArmThick: two('Upper size'), foreArmMuscle: two('Lower muscle'), foreArmThick: two('Lower size') } },
  hands: { name: 'Hands', on: 'build', has: { wrists: one('Wrists'), handsBig: two('Hand size'), fingersLong: two('Finger length'), fingersThick: two('Finger size') } },
  legs: { name: 'Legs', on: 'build', has: { thighLong: one('Thigh length'), shinLong: one('Shin length'), thighMuscle: two('Thigh muscle'), thighThick: two('Thigh size'), knees: one('Knees'), calfMuscle: two('Calf muscle'), calfThick: two('Calf size'), legsBow: two('Knock knees') } },
  feet: { name: 'Feet', on: 'build', has: { ankles: one('Ankles'), feetBig: two('Foot size'), feetWide: two('Foot width') } },
  neck: { name: 'Neck', on: 'build', has: { neckLong: one('Neck length'), neckThick: one('Neck size'), doubleChin: one('Under chin') } },
  head: { name: 'Head and forehead', on: 'face', has: { headWide: one('Head width'), headLong: one('Head length'), headDeep: one('Head depth'), faceFull: one('Fullness'), foreheadHigh: one('Brow to hair'), foreheadOut: one('Slope'), temples: one('Temples') } },
  eyes: { name: 'Eyes and brows', on: 'face', has: { eyesBig: one('Eye size'), eyesApart: one('Eyes apart'), eyesTurn: one('Eye tilt'), eyesOpen: two('Eyes open'), eyesHigh: two('Eye height'), eyesInner: two('Inner corners'), lidFold: two('Lid fold'), eyeBags: two('Eye bags'), browsHigh: one('Brow height'), browsTilt: one('Brow tilt'), browsOut: one('Brow ridge') } },
  nose: { name: 'Nose', on: 'face', has: { noseWide: one('Nose width'), noseLong: one('Nose length'), noseOut: one('Nose depth'), noseHump: one('Nose bridge'), bridgeWide: one('Bridge width'), noseCurve: one('Nose curve'), noseTip: one('Tip height'), noseTipWide: one('Tip width'), nostrils: one('Nostrils'), noseHigh: one('Position') } },
  mouth: { name: 'Mouth', on: 'face', has: { mouthWide: one('Mouth width'), lips: one('Lips'), upperLip: one('Upper lip'), lowerLip: one('Lower lip'), cupidsBow: one('Cupid’s bow'), mouthCorners: one('Corners'), mouthHigh: one('Position'), mouthOut: one('Forward'), laughLines: one('Laugh lines') } },
  jaw: { name: 'Cheeks, jaw and chin', on: 'face', has: { cheeks: one('Cheeks'), cheekBones: two('Cheekbones'), cheeksHigh: two('Cheek height'), cheeksHollow: two('Hollow cheeks'), jaw: one('Jaw'), jawOut: one('Jaw forward'), jawDrop: one('Jaw height'), chinLong: one('Chin length'), chinWide: one('Chin width'), chinOut: one('Chin forward'), chinCleft: one('Chin cleft') } },
  ears: { name: 'Ears', on: 'face', has: { ears: one('Ears'), earsOut: two('Stand out'), earLobes: two('Ear lobes'), earsHigh: two('Ear height'), earsPointed: { name: 'Pointed', up: true, sides: true } } },
};
const SHAPINGS = new Map(Object.values(PARTS).flatMap((g) => Object.entries(g.has).map(([k, v]) => [k, { ...v, on: g.on }] as const)));
/** One person's shaping by name, of its body or its face, as shares of the shapes in the files. */
function shaped(of: Record<string, number> | undefined, add: (name: string, v: number) => void): void {
  for (const k of new Set(Object.keys(of ?? {}).map((x) => x.replace(/:[lr]$/, '')))) {
    const s = SHAPINGS.get(k), way = (v: number, side = '') => { if (v > 0 || !s!.up) add(`${k}${v < 0 ? '-' : '+'}${side}`, clamp(Math.abs(v))); };
    if (s?.sides) for (const side of ['l', 'r']) way(of![`${k}:${side}`] ?? of![k] ?? 0, side); else if (s) way(of![k] ?? 0);
  }
}
/** Each look, from the small moves of a face. */
export const MOODS = {
  smile: { name: 'Smile', units: { 'mouth-corner-puller': 0.75, 'mouth-elevation': 0.12, 'eye-left-slit': 0.25, 'eye-right-slit': 0.25 } },
  serious: { name: 'Serious', units: { 'eyebrows-left-down': 0.6, 'eyebrows-right-down': 0.6, 'mouth-compression': 0.4 } },
  sad: { name: 'Sad', units: { 'eyebrows-left-inner-up': 0.9, 'eyebrows-right-inner-up': 0.9, 'mouth-depression': 0.5 } },
  surprised: { name: 'Surprised', units: { 'eyebrows-left-up': 1, 'eyebrows-right-up': 1, 'mouth-open': 0.5, 'eye-left-opened-up': 0.8, 'eye-right-opened-up': 0.8 } },
  asleep: { name: 'Eyes closed', units: { 'eye-left-closure': 1, 'eye-right-closure': 1 } },
} as const;
export type Mood = keyof typeof MOODS;
/** What a lifelike face does: its own sliders, or one of the looks by name. */
export const lookOf = (p: Person): Look | undefined => p.real?.express ?? (p.mood && LOOKS[p.mood]?.face);
/** What a lifelike face has of its own. */
const FACE_PARTS: Record<string, string> = { face: 'Face', mouth: 'Mouth' };
type Kind = 'top' | 'bottom' | 'outfit' | 'shoes' | 'hat' | 'hair' | 'eyes' | 'brows' | 'lashes';
export const WORN = WORN_LIST as Record<string, { kind: Kind; name: string; /** How many metres of cloth its picture is across. */ across?: number; /** What it is made in, for a thing of one color that takes any other. */ colour?: string }>;
export const wornOf = (kind: Kind): string[] => Object.keys(WORN).filter((k) => WORN[k]!.kind === kind);

export const NEW_PERSON: Person = { sex: 1, age: 30, tone: 'tan', weight: 0.5, muscle: 0.55, height: 1.78, eyes: 'brown', hair: { style: 'short', colour: '#4a3527' }, wear: [{ what: 'sweater', colour: '#3f6f8f' }, { what: 'trousers' }, { what: 'ankle-boots' }] };

export const STRANDS = 'strands';
/** The body's own shapes go by three skins; a lifelike one has every color between. */
export const toneOf = (skin: number): Tone => (skin < 0.3 ? 'light' : skin < 0.62 ? 'tan' : 'dark');
const strands = (long: number, more: Partial<Omit<Hair, 'colour'>> = {}): Omit<Hair, 'colour'> => ({ many: 16_000, long, thick: 0.0009, curl: 0.12, tuft: long > 0.1 ? 0.45 : 0.2, hang: long > 0.1 ? 0.85 : 0.2, vary: long > 0.1 ? 0.12 : 0.3, flat: long > 0.1 ? 0.95 : 0.7, ...more });
/** Haircuts to begin with, for hair grown strand by strand. Each is only numbers, and every one of them can be changed after. */
export const CUTS: Record<string, { name: string; hair: Omit<Hair, 'colour'> }> = {
  shaved: { name: 'Shaved', hair: strands(0.005, { thick: 0.0004 }) },
  cropped: { name: 'Cropped', hair: strands(0.022, { way: 'forward', sides: 0.4 }) },
  'side-part': { name: 'Side parting', hair: strands(0.05, { way: 'side', part: 0.55, sides: 0.3, flat: 0.8 }) },
  'swept-up': { name: 'Swept up', hair: strands(0.05, { way: 'up', sides: 0.2, flat: 0.75 }) },
  'swept-back': { name: 'Swept back', hair: strands(0.055, { way: 'back', sides: 0.45, flat: 0.85 }) },
  fringe: { name: 'Fringe', hair: strands(0.06, { way: 'forward', sides: 0.45, flat: 0.85 }) },
  curls: { name: 'Curly top', hair: strands(0.05, { way: 'up', sides: 0.2, curl: 0.75, tuft: 0.5, flat: 0.3 }) },
  bob: { name: 'Bob', hair: strands(0.17) },
  parted: { name: 'Long, middle parting', hair: strands(0.3, { part: 0 }) },
  long: { name: 'Long, side parting', hair: strands(0.32) },
  waves: { name: 'Long waves', hair: strands(0.34, { curl: 0.5, tuft: 0.6 }) },
  'long-back': { name: 'Long, swept back', hair: strands(0.26, { way: 'back' }) },
};
/** Which of `CUTS` this hair is, when it is one as it stands. */
export const cutNamed = (h: Omit<Hair, 'colour'>): string | null => Object.keys(CUTS).find((k) => { const c = CUTS[k]!.hair as unknown as Record<string, unknown>, is = h as unknown as Record<string, unknown>; return [...new Set([...Object.keys(c), ...Object.keys(is)])].every((x) => c[x] === is[x]); }) ?? null;
type Starter = Pick<Person, 'sex' | 'age' | 'tone' | 'eyes' | 'hair' | 'real'>;
const starter = (name: string, face: number, sex: number, age: number, skin: number, eyes: EyeColour, colour: string, hair: Omit<Hair, 'colour'>, freckles?: number): { name: string; person: Starter } =>
  ({ name, person: { sex, age, tone: toneOf(skin), eyes, hair: { style: STRANDS, colour, strands: hair }, real: { faces: [{ face, share: 1 }], skin, ...(freckles ? { freckles } : {}) } } });
/** Faces to start from, each with a picture of it (`start-1` and on). None of them is anybody. */
export const STARTERS: readonly { name: string; person: Starter }[] = [
  starter('Short black hair, 32', 13, 1, 32, 0.34, 'brown', '#17110e', CUTS['side-part']!.hair),
  starter('Long red hair, freckles, 29', 14, 0, 29, 0.05, 'green', '#7c3a1c', strands(0.24), 0.7),
  starter('Cropped black hair, 27', 2, 0, 27, 0.8, 'brown', '#100c0a', strands(0.012, { curl: 0.8 })),
  starter('Short gray hair, 65', 3, 1, 65, 0.14, 'blue', '#6f6a63', { ...CUTS['swept-back']!.hair, long: 0.045 }),
  starter('Long black hair, 41', 6, 0, 41, 0.52, 'brown', '#15100d', strands(0.3)),
  starter('Short brown hair, 38', 1, 1, 38, 0.24, 'green', '#3a281c', CUTS['swept-up']!.hair),
  starter('Shaved head, 45', 9, 1, 45, 0.9, 'brown', '#0e0b09', strands(0.005, { thick: 0.0004 })),
  starter('Silver hair, 72', 10, 0, 72, 0.12, 'grey', '#8c8882', strands(0.15)),
];
/** This person with one of those heads: its clothes, its height and its build stay. */
export const startFrom = (p: Person, s: Starter): Person => { const { face: _face, mood: _mood, ...rest } = p; return { ...rest, ...s }; };

// ---- The files ----
// Asked for when a file is wanted, so that this module can be read outside Vite too (the e2e specs read the sample files).
let found: Record<string, string> | undefined;
const urls = () => (found ??= import.meta.glob<string>('../../assets/people/*.{bin,webp}', { eager: true, query: '?url', import: 'default' }));
type Parts = Record<string, [kind: 'f32' | 'u16' | 'i16' | 'u32' | 'u8' | 'i8', at: number, count: number]>;
export interface PersonFile { head: Record<string, unknown> & { parts: Parts }; get: (name: string) => Float32Array | Uint16Array | Int16Array | Uint32Array | Uint8Array | Int8Array }
const VIEWS = { f32: Float32Array, u16: Uint16Array, i16: Int16Array, u32: Uint32Array, u8: Uint8Array, i8: Int8Array };
export function readParts(file: ArrayBuffer): PersonFile {
  const size = new DataView(file).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as PersonFile['head'];
  return { head, get: (name) => { const [kind, at, count] = head.parts[name]!; return new VIEWS[kind](file, 4 + size + at, count); } };
}
const files = new Map<string, PersonFile>();
/** For tests: a file as read from the disk. */
export const setPart = (name: string, file: ArrayBuffer) => { files.set(name, readParts(file)); };
const need = async (name: string) => {
  if (files.has(name)) return;
  const r = await fetch(urls()[`../../assets/people/${name}.bin`]!);
  if (!r.ok) throw new Error('A part of a person could not be read.');
  files.set(name, readParts(await r.arrayBuffer()));
};
/** How much of a beard is left at a corner of the face, by the way it is cut. The chin is the lowest of it in front. */
function cutOf(at: ArrayLike<number>, cut: string): (k: number) => number {
  let front = Infinity; for (let i = 1; i < at.length; i += 3) front = Math.min(front, at[i]!);
  let chin = Infinity; for (let i = 0; i < at.length; i += 3) if (Math.abs(at[i]!) < 0.012 && at[i + 1]! < front + 0.035) chin = Math.min(chin, at[i + 2]!);
  const ease = (v: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  return (k) => {
    const x = Math.abs(at[k * 3]!), back = at[k * 3 + 1]! - front, up = at[k * 3 + 2]! - chin;
    // The jaw's edge climbs from the chin to the ear.
    const jaw = Math.max(0, back - 0.035) * 0.55;
    return cut === 'chin' ? 1 - ease(x + Math.max(0, up - 0.02) * 0.25, 0.014, 0.036) : cut === 'jaw' ? 1 - ease(up - jaw, 0.01, 0.026) : cut === 'sides' ? ease(x, 0.046, 0.06) * ease(up, 0.03, 0.045) : 1;
  };
}
const unders = new WeakMap<Body, Uint8Array>();
/** Which corners of its body lie under something it wears: what is over them is in the way their skin faces. */
function underOf(p: Person): Uint8Array {
  const whole = bodyFor(p)!, had = unders.get(whole); if (had) return had;
  const at = whole.parts.get('body')!.mesh, out = new Uint8Array(at.positions.length / 3), cells = new Map<number, number[]>(), C = 0.05, key = (x: number, y: number, z: number) => (x + 100) * 1e6 + (y + 100) * 1e3 + z + 100;
  for (const w of p.wear) { const P = whole.parts.get(w.what)?.mesh.positions; if (P) for (let i = 0; i < P.length; i += 3) { const k = key(Math.floor(P[i]! / C), Math.floor(P[i + 1]! / C), Math.floor(P[i + 2]! / C)), l = cells.get(k); if (l) l.push(P[i]!, P[i + 1]!, P[i + 2]!); else cells.set(k, [P[i]!, P[i + 1]!, P[i + 2]!]); } }
  const N = at.normals ?? smoothNormals(at.positions, at.indices, at.round);
  for (let i = 0; i < out.length; i++) {
    const [x, y, z] = [0, 1, 2].map((k) => at.positions[i * 3 + k]!) as Vec3, n = [0, 1, 2].map((k) => N[i * 3 + k]!) as Vec3, [a, b, c] = [x, y, z].map((v) => Math.floor(v / C)) as Vec3;
    for (let u = -2; u <= 2 && !out[i]; u++) for (let v = -2; v <= 2 && !out[i]; v++) for (let w = -2; w <= 2 && !out[i]; w++) { const l = cells.get(key(a + u, b + v, c + w)); if (l) for (let q = 0; q < l.length; q += 3) { const d: Vec3 = [l[q]! - x, l[q + 1]! - y, l[q + 2]! - z], far = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]; if (far > -0.002 && far < 0.1 && d[0] ** 2 + d[1] ** 2 + d[2] ** 2 - far ** 2 < 0.0004) { out[i] = 1; break; } } }
  }
  unders.set(whole, out); return out;
}
/** The coats of hair one of its parts has besides the head's: what each is like, where it is kept off, and the way it lies. */
export function coatsOf(p: Person, part: string): { id: GrowsOn; hair: Hair; masked: () => { off: Float32Array; many: number } | undefined; combed: (root: Vec3, n: Vec3) => Vec3 }[] {
  return (Object.entries(p.real?.grows ?? {}) as [GrowsOn, NonNullable<Grows[GrowsOn]>][]).filter(([id, g]) => GROWS[id].on === part && g.much > 0).map(([id, g]) => {
    const of = GROWS[id];
    return { id, hair: { many: Math.round(of.most * g.much), long: g.long, thick: of.thick, curl: g.curl ?? 0, tuft: id === 'beard' ? 0.3 : 0.12, hang: of.hang, vary: 0.45, flat: Math.max(0.2, of.flat - (g.long > 0.05 ? 0.2 : 0)), colour: g.colour ?? p.hair?.colour ?? '#4a3527' },
      masked: () => { const f = files.get('grows'), s = bodyFor(p)?.parts.get(part); if (!f || !s) return undefined; const grows = f.get(id), cut = g.cut ? cutOf(s.mesh.positions, g.cut) : null; // The upper lip is the moustache's own.
        const lip = id === 'beard' ? f.get('moustache') : null, grow = (i: number) => (grows[i]! / 255) * (lip ? Math.max(0, 1 - lip[i]! / 60) : 1);
        let all = 0, left = 0;
        const under = part === 'body' ? underOf(p) : null, off = Float32Array.from(s.from, (i, k) => { const kept = under?.[k] ? 0 : grow(i) * (cut ? cut(k) : 1); left += kept; return 1 - kept; });
        for (let i = 0; i < grows.length; i++) all += grow(i);
        // As thick where some of it is cut away or under clothes as where none is.
        return { off, many: Math.round(of.most * g.much * Math.min(1, left / Math.max(1, all))) }; },
      // A moustache goes out from under the nose, a beard down and a little forward, a chest's hair in and down, a limb's along it.
      combed: id === 'moustache' ? (r) => [Math.sign(r[0]) * Math.min(1, Math.abs(r[0]) * 90), 0, -0.9] : id === 'beard' ? (_, n) => [n[0] * 0.2, n[1] * 0.35, -1] : id === 'chest' ? (r) => [-r[0] * 6, 0, -0.5] : id === 'arms' ? (r, n) => [Math.sign(r[0]) * 0.55 + n[0] * 0.3, n[1] * 0.3, -0.8] : (_, n) => [n[0] * 0.25, n[1] * 0.25, -1] };
  });
}
/** Whether its hair is grown strand by strand. */
export const grown = (p: Person): boolean => p.hair?.style === STRANDS;
/** Shoulder-long hair, to begin with. */
export const NEW_STRANDS: Omit<Hair, 'colour'> = { many: 14_000, long: 0.24, thick: 0.0009, curl: 0.15, tuft: 0.55, hang: 0.85, vary: 0.2, flat: 0.95 };
const wearing = (p: Person): string[] => ['eyes', 'brows', 'lashes', ...(p.hair && !grown(p) ? [p.hair.style] : []), ...p.wear.map((w) => w.what)];
const OWN = ['eyes', 'brows', 'lashes'];
/** Its files: a lifelike face brings its own eyes, brows and lashes. */
const finer = (p: Person) => Object.keys({ ...p.face, ...p.build }).some((k) => !(k in FACE));
const allOf = (p: Person) => [...(finer(p) ? ['shapes'] : []), ...(p.real?.grows ? ['grows'] : []), ...(p.real ? ['body', 'face', ...wearing(p).filter((n) => n === 'eyes' || !OWN.includes(n))] : ['body', ...wearing(p)])];
const itsParts = (p: Person) => (p.real ? ['body', 'face', 'mouth', ...wearing(p)] : ['body', ...wearing(p)]);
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
const fileOf = (name: string) => urls()[`../../assets/people/${name}.webp`];
export const ourPicture = (ref: string, fine = false): string | Promise<string> | null => (MADE.test(ref) ? import('./scene-make').then((m) => m.madePicture(ref, fine ? m.FINE_ACROSS : m.ACROSS)) : ref.startsWith('people:made-') ? pictureMade(ref.slice(7), (f) => fileOf(f) ?? '', plainSkin) : ref.startsWith('people:') ? fileOf(ref.slice(7)) ?? null : groundPicture(ref));

/** The skin nobody in particular has: marks are laid on it, so that one picture does for any build. */
let plain: { face: Surface & { over: Over }; body: Surface } | undefined;
async function plainSkin(on: 'face' | 'body'): Promise<Surface> {
  if (!plain) {
    await Promise.all([need('body'), need('face')]);
    const b = files.get('body')!, f = files.get('face')!, at = middling(b), lay = (P: ArrayLike<number>, of: ArrayLike<number>, uvs: ArrayLike<number>, indices: ArrayLike<number>): Surface => { const first = new Map<number, number>(), positions = new Float32Array(of.length * 3); return { positions, indices, uvs, round: Array.from(of, (c, i) => { for (let k = 0; k < 3; k++) positions[i * 3 + k] = P[c * 3 + k]!; if (!first.has(c)) first.set(c, i); return first.get(c)!; }) }; };
    // Where the face lies on the body, and how far it has gone over into it there.
    const own = f.get('own'), near = f.get('near'), part = f.get('nearPart'), of = f.get('face.of'), uv = b.get('uv'), first = new Map<number, number>(); b.get('of').forEach((c: number, i: number) => { if (!first.has(c)) first.set(c, i); });
    const over: Over = { much: Float32Array.from(of, (c: number) => 1 - own[c]! / 255), places: new Float32Array(of.length * 9) };
    of.forEach((c: number, i: number) => { for (let j = 0; j < 3; j++) { const u = first.get(near[c * 3 + j]!)!; over.places.set([uv[u * 2]!, uv[u * 2 + 1]!, part[c * 3 + j]!], i * 9 + j * 3); } });
    plain = { body: lay(at, b.get('of'), b.get('uv'), b.get('tri')), face: { ...lay(f.get('at'), of, f.get('face.uv'), f.get('face.tri')), over } };
  }
  return plain[on];
}

/** The same as a PNG, for files other apps read; or as a JPEG, no larger than `most`, for a game's. */
export async function asPng(url: string, most = Infinity, plainly = false): Promise<{ dataUrl: string }> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  const by = Math.min(1, most / Math.max(img.naturalWidth, img.naturalHeight));
  c.width = Math.round(img.naturalWidth * by); c.height = Math.round(img.naturalHeight * by);
  const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height);
  if (most < Infinity && !plainly) {
    // What is see-through gets the color beside it: a game that draws it small mixes that in, and black would darken it all.
    const d = x.getImageData(0, 0, c.width, c.height), D = d.data, sum = [0, 0, 0]; let all = 0;
    for (let i = 0; i < D.length; i += 4) { const a = D[i + 3]!; all += a; for (let k = 0; k < 3; k++) sum[k]! += D[i + k]! * a; }
    for (let i = 0; i < D.length; i += 4) if (D[i + 3]! < 12) { for (let k = 0; k < 3; k++) D[i + k] = sum[k]! / (all || 1); D[i + 3] = 12; }
    x.putImageData(d, 0, 0);
  }
  return { dataUrl: plainly ? c.toDataURL('image/jpeg', 0.9) : c.toDataURL('image/png') };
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
  shaped(p.face, add); shaped(p.build, add);
  if (p.mood && !p.real) for (const [unit, v] of Object.entries(MOODS[p.mood].units)) add(`face:${unit}`, v);
  return out;
}

export interface Shaped { mesh: NonNullable<SceneObject['mesh']>; bones: Uint8Array; holds: Float32Array; /** The corner of its file each of its corners is. */ from: Uint32Array }
export interface Bone { name: string; on: number; from: Vec3; to: Vec3 }
export interface Body { bones: Bone[]; joints: Joints; parts: Map<string, Shaped>; /** All corners of a lifelike head as it is, but looking straight ahead, in the order of its file. */ face?: Float32Array }
export const faceFile = (): PersonFile | undefined => files.get('face');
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
export const personKey = (p: Person): string => JSON.stringify([p.sex, p.age, p.tone, p.weight, p.muscle, p.height, p.face, p.build, p.real?.faces, p.real?.express, p.mood, grown(p), allOf(p).filter((n) => files.has(n))]);
/** Its bones and its parts as built, standing at 0, 0, 0 on its soles; null while the body is read; what it wears is there once that is read too. */
export function bodyFor(p: Person): Body | null {
  const key = personKey(p), had = made.get(key);
  if (had) { made.delete(key); made.set(key, had); return had; }
  if (!here(p)) return null;
  const f = files.get('body')!, at = Float32Array.from(f.get('base')), most = f.head.shapes as Record<string, number>;
  const more = files.get('shapes'), mostMore = (more?.head.shapes ?? {}) as Record<string, number>;
  const give = (shares: Map<string, number>, to: Float32Array) => { for (const [name, share] of shares) {
    const from = name in most ? f : name in mostMore ? more : undefined;
    if (!from) continue;
    const I = from.get(`${name}.i`), D = from.get(`${name}.d`), k = (share * (most[name] ?? mostMore[name]!)) / 32767;
    for (let n = 0; n < I.length; n++) { const i = I[n]! * 3; to[i]! += D[n * 3]! * k; to[i + 1]! += D[n * 3 + 1]! * k; to[i + 2]! += D[n * 3 + 2]! * k; }
  } };
  const plain = sharesOf(p);
  give(plain, at);
  // As tall as it is asked to be: how far its crown and soles come apart with the shape for tall, or short, says how much of it to take.
  const skin = f.get('of'), tallOf = (a: Float32Array) => { let lo = Infinity, hi = -Infinity; for (const c of skin) { const z = a[c * 3 + 2]!; if (z < lo) lo = z; if (z > hi) hi = z; } return hi - lo; };
  const now = tallOf(at), way = p.height < now ? -1 : 1, whole = Float32Array.from(at), only = (share: number) => new Map([...sharesOf(p, share)].filter(([name]) => name.endsWith('height')));
  give(only(way), whole);
  give(only(way * clamp((p.height - now) / (tallOf(whole) - now || 1), 0, 1.3)), at);
  const shapes: { name: string; at: Float32Array; of: ArrayLike<number>; uv: ArrayLike<number>; tri: ArrayLike<number> & Iterable<number>; bone: ArrayLike<number>; hold: ArrayLike<number>; was?: Uint32Array }[] = [], hidden = new Set<number>();
  const life = p.real ? files.get('face') : undefined, ways = life && waysOf(f, at), faced = life && faceOn(life, p.real!, lookOf(p), at, middling(f), ways!), face = faced?.face;
  for (const name of wearing(p)) {
    if (face && OWN.includes(name)) continue;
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
  const whole_ = face ? waysOf(f, at) : null, scalp = face && life ? addFace(life, face, faced!.calm, f, at, ways!, hidden, shapes) : null;
  // A shirt is worn over what is on the legs: that ends under its hem, a little nearer the body.
  const top = p.wear.find((w) => WORN[w.what]!.kind === 'top'), bottom = p.wear.find((w) => WORN[w.what]!.kind === 'bottom'), over = shapes.find((s) => s.name === top?.what), under = shapes.find((s) => s.name === bottom?.what);
  if (over && under) under.tri = tuck(under, over, at, hidden);
  let skinWays: Float32Array | undefined;
  for (const [i, s] of shapes.entries()) if (['top', 'bottom', 'outfit'].includes(WORN[s.name]?.kind ?? '')) shapes[i] = evened(s) as typeof s;
  // Clothes of few corners get more, so that a collar is round.
  for (const [i, s] of shapes.entries()) if (['top', 'bottom', 'outfit'].includes(WORN[s.name]?.kind ?? '') && s.tri.length < 21_000) shapes[i] = finerCloth(s) as typeof s;
  for (const [i, s] of shapes.entries()) if (['top', 'bottom', 'outfit'].includes(WORN[s.name]?.kind ?? '')) { const ref = files.get(s.name)!.get('ref'), out = (skinWays ??= waysOf(f, at)); shapes[i] = hemmed(s, (c) => { const r = ref[c * 3]! * 3; return [out[r]!, out[r + 1]!, out[r + 2]!]; }) as typeof s; }
  // The skin its clothes cover is not there, so it never shows through them.
  const of = f.get('of'), all = f.get('tri'), seen: number[] = [];
  for (let t = 0; t < all.length; t += 3) if (!(hidden.has(of[all[t]!]!) && hidden.has(of[all[t + 1]!]!) && hidden.has(of[all[t + 2]!]!))) seen.push(all[t]!, all[t + 1]!, all[t + 2]!);
  shapes.unshift({ name: 'body', at, of, uv: f.get('uv'), tri: seen, bone: f.get('bone'), hold: f.get('hold') });
  // It stands on the lowest of what is drawn: its soles, or its shoes'.
  let floor = Infinity;
  for (const s of shapes) for (const i of s.tri) floor = Math.min(floor, s.at[s.of[i]! * 3 + 2]!);
  const mean = (list: readonly number[]): Vec3 => [0, 1, 2].map((k) => list.reduce((n, i) => n + at[i * 3 + k]!, 0) / list.length - (k === 2 ? floor : 0)) as Vec3;
  const bones = (f.head.bones as { name: string; on: number; from: number[]; to: number[] }[]).map((b): Bone => ({ name: b.name, on: b.on, from: mean(b.from), to: mean(b.to) }));
  const bald = grown(p) && !scalp ? hairless(at, shapes.find((s) => s.name === 'eyes')?.at) : grown(p) && scalp ? Float32Array.from(scalp, (v) => 1 - v / 255) : null, hairy = scalp ? 'face' : 'body';
  const parts = new Map(shapes.map((s): [string, Shaped] => {
    // Only the corners that are drawn.
    const go = new Map<number, number>(), indices: number[] = [];
    for (const i of s.tri) { let n = go.get(i); if (n === undefined) { n = go.size; go.set(i, n); } indices.push(n); }
    const N = go.size, from = new Uint32Array(N), positions = new Array<number>(N * 3), uvs = new Array<number>(N * 2), round = new Array<number>(N), b = new Uint8Array(N * 4), h = new Float32Array(N * 4), first = new Map<number, number>();
    for (const [i, n] of go) {
      const c = s.of[i]!; from[n] = s.was?.[c] ?? c;
      if (!first.has(c)) first.set(c, n);
      round[n] = first.get(c)!;
      for (let k = 0; k < 3; k++) positions[n * 3 + k] = s.at[c * 3 + k]! - (k === 2 ? floor : 0);
      uvs[n * 2] = s.uv[i * 2]!; uvs[n * 2 + 1] = s.uv[i * 2 + 1]!;
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += s.hold[c * 4 + k]!;
      for (let k = 0; k < 4; k++) { b[n * 4 + k] = s.bone[c * 4 + k]!; h[n * 4 + k] = s.hold[c * 4 + k]! / (sum || 1); }
    }
    const masked = bald && s.name === hairy ? Array.from(go.keys(), (i) => bald[s.of[i]!]!) : null;
    return [s.name, { mesh: { positions, indices, uvs, round, ...(masked ? { masked } : {}) }, bones: b, holds: h, from }];
  }));
  // Where the head's skin goes over into the body's, both are shaded as the one they look like.
  if (whole_ && life) {
    const lean = (part: string, want: (c: number, now: Vec3) => ArrayLike<number> | null) => { const s = parts.get(part); if (!s) return; const N = smoothNormals(s.mesh.positions, s.mesh.indices, s.mesh.round), by = new Float32Array(N.length); for (let i = 0; i < N.length; i += 3) { const w = want(s.from[i / 3]!, [N[i]!, N[i + 1]!, N[i + 2]!]); if (w) for (let k = 0; k < 3; k++) by[i + k] = w[k]! - N[i + k]!; } s.mesh.lean = by; };
    const own = life.get('own'), near = life.get('near'), part = life.get('nearPart');
    lean('body', (c) => whole_.subarray(c * 3, c * 3 + 3));
    lean('face', (c, now) => { const o = own[c]! / 255; if (o === 1) return null; const v = now.map((n, k) => { let b = 0; for (let j = 0; j < 3; j++) b += whole_[near[c * 3 + j]! * 3 + k]! * part[c * 3 + j]!; return n * o + b * (1 - o); }), l = Math.hypot(...v) || 1; return v.map((x) => x / l); });
  }
  const named = new Map(bones.map((b) => [b.name, b]));
  const body: Body = { bones, parts, ...(faced ? { face: faced.straight } : {}), joints: Object.fromEntries(Object.entries(BODY_JOINTS).map(([k, [bone, end]]) => [k, named.get(bone)![end]])) as unknown as Joints };
  made.set(key, body);
  if (made.size > KEEP) made.delete(made.keys().next().value!);
  return body;
}

/** The way each corner of a body faces. */
function waysOf(f: PersonFile, at: Float32Array): Float32Array { const of = f.get('of'); return smoothNormals(at, Uint32Array.from(f.get('tri'), (i) => of[i]!)); }
/** The body a lifelike head was laid over: neither a man nor a woman, neither young nor old. */
let middle: Float32Array | undefined;
function middling(f: PersonFile): Float32Array {
  if (middle) return middle;
  const at = Float32Array.from(f.get('base'));
  for (const sex of ['male', 'female']) for (const name of [`${sex}-young-tan`, `${sex}-young-average-average`]) { const I = f.get(`${name}.i`), D = f.get(`${name}.d`), k = (0.5 * (f.head.shapes as Record<string, number>)[name]!) / 32767; for (let n = 0; n < I.length; n++) for (let c = 0; c < 3; c++) at[I[n]! * 3 + c]! += D[n * 3 + c]! * k; }
  return (middle = at);
}
/** A lifelike face with its eyes, mouth, brows and lashes, hung on the body's bones as the skin under it is. Gives where hair grows on it. */
function addFace(life: PersonFile, face: Float32Array, calm: Float32Array, body: PersonFile, at: Float32Array, faces: Float32Array, hidden: Set<number>, shapes: { name: string; at: Float32Array; of: ArrayLike<number>; uv: ArrayLike<number>; tri: ArrayLike<number> & Iterable<number>; bone: ArrayLike<number>; hold: ArrayLike<number> }[]): ArrayLike<number> {
  const n = face.length / 3, near = life.get('near'), part = life.get('nearPart'), B = body.get('bone'), H = body.get('hold'), bone = new Uint8Array(n * 4), hold = new Float32Array(n * 4), by = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    by.clear();
    for (let c = 0; c < 3; c++) { const b = near[i * 3 + c]! * 4; for (let k = 0; k < 4; k++) { const v = H[b + k]! * part[i * 3 + c]!; if (v) by.set(B[b + k]!, (by.get(B[b + k]!) ?? 0) + v); } }
    [...by].sort((x, y) => y[1] - x[1]).slice(0, 4).forEach(([b, v], k) => { bone[i * 4 + k] = b; hold[i * 4 + k] = v; });
  }
  for (const name of ['face', 'eyes', 'mouth']) shapes.push({ name, at: face, of: life.get(`${name}.of`), uv: life.get(`${name}.uv`), tri: life.get(`${name}.tri`), bone, hold });
  for (const name of ['brows', 'lashes'] as const) {
    const s = strandsOn(life, face, calm, name), m = s.root.length, b = new Uint8Array(m * 4), h = new Float32Array(m * 4);
    for (let i = 0; i < m; i++) for (let k = 0; k < 4; k++) { b[i * 4 + k] = bone[s.root[i]! * 4 + k]!; h[i * 4 + k] = hold[s.root[i]! * 4 + k]!; }
    shapes.push({ name, at: s.at, of: Uint32Array.from({ length: m }, (_, i) => i), uv: s.uv, tri: s.tri, bone: b, hold: h });
  }
  // The body's own head is not there, and what is left of it at the neck goes in under the face: no more than that, or it leans and catches the light.
  for (const i of life.get('hide')) hidden.add(i);
  for (const i of life.get('sink')) for (let k = 0; k < 3; k++) at[i * 3 + k]! -= faces[i * 3 + k]! * 0.0018;
  return life.get('scalp');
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
    return { id, name: called, kind: 'person', at: [...stands.at], turn: [...stands.turn], scale: [...stands.scale], material, smooth: true, group: name, person: { who: p, part }, ...(part === (p.real ? 'face' : 'body') && grown(p) ? { hair: { ...NEW_STRANDS, ...p.hair!.strands, colour: p.hair!.colour } } : {}), ...(stands.hidden ? { hidden: true } : {}) };
  };
  return itsParts(p).map((part) => one(part, part === 'body' ? 'Skin' : FACE_PARTS[part] ?? WORN[part]!.name, lookOfPart(p, part)));
}
/** How much of a scalp its hair hides, in tenths. */
const underHair = (p: Person): number => { const s = p.hair?.strands ?? NEW_STRANDS; return grown(p) ? Math.round(Math.min(1, (s.many * s.thick * Math.min(s.long, 0.03)) / 0.3) * 10) / 10 : 0.8; };
/** What a part is made of when nobody has changed it. */
function lookOfPart(p: Person, part: string): Material {
  const kind = WORN[part]?.kind, look = (rough: number, colour = AS_MADE, texture = part, cut = false): Material => ({ colour, metal: 0, rough, texture: `people:${texture}`, ...(cut ? { cut: true as const } : {}) });
  if (p.real) {
    if (part === 'body') return { ...look(bodyRough(p.real.oil)), ...bodyPictures(p.real, skinOf(p)), soft: 0.35 };
    if (part === 'face') return { ...look(1), ...facePictures(p.real, p.age, p.sex >= 0.5, p.hair && { colour: p.hair.colour, under: underHair(p) }, skinOf(p)), soft: 0.35 };
    if (part === 'eyes') return { ...look(0.35, AS_MADE, `face-eyes-${p.eyes}`), coat: 1, soft: 0.05 };
    if (part === 'mouth') return { ...look(1, AS_MADE, 'face-mouth'), shine: 'people:face-mouth-shine', soft: 0.1 };
    if (part === 'brows' || part === 'lashes') return { ...look(0.4, part === 'lashes' ? '#120d0b' : darker(p.hair?.colour ?? '#4a3527'), 'hair-lock', true), strands: true };
  }
  if (part === 'body') return { ...look(0.5, AS_MADE, skinOf(p)), soft: 0.2, relief: 0.3 };
  if (kind === 'eyes') return look(0.1, AS_MADE, `eyes-${p.eyes}`, true);
  if (kind === 'lashes') return look(0.8, '#1c1512', part, true);
  if (kind === 'brows' || kind === 'hair') return look(kind === 'hair' ? 0.7 : 0.8, p.hair?.colour ?? '#4a3527', part, true);
  return { ...look(kind === 'shoes' ? 0.5 : 0.85, p.wear.find((w) => w.what === part)?.colour ?? asMade(part)), relief: kind === 'shoes' ? 0.2 : 0.4, ...(clothPicture(part, WORN[part]?.across) ? { bumps: clothPicture(part, WORN[part]?.across)! } : {}) };
}
const darker = (c: string) => `#${[1, 3, 5].map((k) => Math.round(parseInt(c.slice(k, k + 2), 16) * 0.7).toString(16).padStart(2, '0')).join('')}`;
const asMade = (part: string) => WORN[part]?.colour ?? AS_MADE;

const num = (v: unknown, d: number, lo = 0, hi = 1) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const hex = (v: unknown): string | undefined => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
const uncoloured = ({ colour: _colour, ...rest }: Hair): Omit<Hair, 'colour'> => rest;
/** A person from the file's numbers. Someone with too little on is given a T-shirt or trousers. */
export function readPerson(v: unknown): Person | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>, oneOf = <T extends string>(x: unknown, list: readonly T[], d: T): T => (list.includes(x as T) ? (x as T) : d);
  const wear = (Array.isArray(r.wear) ? r.wear : []).flatMap((w: unknown): Person['wear'] => {
    const what = typeof w === 'string' ? w : (w as { what?: unknown } | null)?.what, c = hex((w as { colour?: unknown } | null)?.colour);
    return typeof what === 'string' && what in WORN && !['hair', 'eyes', 'brows', 'lashes'].includes(WORN[what]!.kind) ? [{ what, ...(c && c !== asMade(what) ? { colour: c } : {}) }] : [];
  });
  const hair = r.hair as { style?: unknown; colour?: unknown } | null | undefined, style = typeof hair?.style === 'string' && (hair.style === STRANDS || WORN[hair.style]?.kind === 'hair') ? hair.style : null, said = (hair as { strands?: unknown } | null | undefined)?.strands, strands = style === STRANDS ? readHair({ ...(typeof said === 'string' && Object.hasOwn(CUTS, said) ? CUTS[said]!.hair : NEW_STRANDS), ...(said && typeof said === 'object' ? said : {}) }) : undefined;
  const shaping = (v: unknown, on: 'face' | 'build') => Object.fromEntries(Object.entries((v ?? {}) as Record<string, unknown>).filter(([k, x]) => { const s = SHAPINGS.get(k.replace(/:[lr]$/, '')); return s?.on === on && (!k.includes(':') || s.sides) && typeof x === 'number' && (x !== 0 || k.includes(':')); }).map(([k, x]) => [k, num(x, 0, -1, 1)]));
  const face = shaping(r.face, 'face'), build = shaping(r.build, 'build');
  const real = readReal(r.real);
  return {
    sex: num(r.sex, 0.5), age: num(r.age, 30, 18, 90), tone: oneOf(r.tone, ['light', 'tan', 'dark'] as const, 'tan'), weight: num(r.weight, 0.5), muscle: num(r.muscle, 0.5), height: num(r.height, num(r.sex, 0.5) >= 0.5 ? 1.76 : 1.64, 1.3, 2.2),
    ...(Object.keys(face).length ? { face } : {}), ...(Object.keys(build).length ? { build } : {}), ...(real ? { real } : {}), ...(typeof r.mood === 'string' && r.mood in MOODS ? { mood: r.mood as Mood } : {}), eyes: oneOf(r.eyes, ['blue', 'brown', 'green', 'grey'] as const, 'brown'),
    ...(style ? { hair: { style, colour: hex(hair?.colour) ?? '#4a3527', ...(strands ? { strands: uncoloured(strands) } : {}) } } : {}), wear: dressed(wear),
  };
}
function readGrows(v: unknown): Grows | undefined {
  const r = (v ?? {}) as Record<string, { much?: unknown; long?: unknown; curl?: unknown; colour?: unknown; cut?: unknown } | undefined>, out: Grows = {};
  for (const id of Object.keys(GROWS) as GrowsOn[]) { const g = r[id], of = GROWS[id]; if (!g || typeof g !== 'object') continue; const much = num(g.much, of.start.much), c = hex(g.colour), curl = num(g.curl, of.start.curl ?? 0); if (much) out[id] = { much, long: num(g.long, of.start.long, 0.002, of.longest), ...(curl ? { curl } : {}), ...(c ? { colour: c } : {}), ...(id === 'beard' && typeof g.cut === 'string' && g.cut !== 'full' && Object.hasOwn(BEARDS, g.cut) ? { cut: g.cut } : {}) }; }
  return Object.keys(out).length ? out : undefined;
}
function readReal(v: unknown): Real | null {
  const r = v as Record<string, unknown> | null | undefined, faces = (Array.isArray(r?.faces) ? r.faces : []).flatMap((x: unknown): Real['faces'] => {
    const face = typeof x === 'number' ? x : (x as { face?: unknown } | null)?.face;
    return typeof face === 'number' && Number.isInteger(face) && Math.abs(face) < 2 ** 31 ? [{ face, share: num((x as { share?: unknown }).share, 1, 0.01) }] : [];
  }).slice(0, MOST_FACES);
  if (!faces.length) return null;
  const own = (k: keyof typeof USUAL) => (num(r![k], USUAL[k]) !== USUAL[k] ? { [k]: num(r![k], USUAL[k]) } : {}), makeup = readMakeup(r!.makeup), express = readLook(r!.express), grows = readGrows(r!.grows), nails = r!.nails as { colour?: unknown; much?: unknown } | null | undefined, marks = readMarks(r!.marks);
  return { faces, skin: num(r!.skin, 0.3), ...(num(r!.freckles, 0) ? { freckles: num(r!.freckles, 0) } : {}), ...own('red'), ...own('pores'), ...own('oil'), ...own('tired'), ...own('moles'), ...(typeof r!.stubble === 'number' ? { stubble: num(r!.stubble, 0) } : {}), ...(express ? { express } : {}), ...(makeup ? { makeup } : {}), ...(grows ? { grows } : {}), ...(hex(nails?.colour) ? { nails: { colour: hex(nails!.colour)!, much: num(nails!.much, 1) } } : {}), ...(marks ? { marks } : {}) };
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
    if (is && [...new Set([...Object.keys(is), ...Object.keys(was)])].some((k) => is[k as keyof Material] !== was[k as keyof Material])) { const { texture: _texture, cut: _cut, bumps: _bumps, shine: _shine, strands: _strands, ...own } = is; looks[part] = own.made ? { made: own.made } : own; }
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
  // Each new one starts from another face.
  const many = new Set(objects.flatMap((o) => (o.person ? [o.group] : []))).size;
  return { name, objects: partsOf(startFrom(NEW_PERSON, STARTERS[many % STARTERS.length]!.person), name, { at, turn: [0, 0, 0], scale: [1, 1, 1] }) };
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

// ---- Pulled at by hand ----
/** How much of the person each shape moves: the squares of how far it moves every corner, added up. */
const wholes = new Map<string, number>();
const sliceAt = (name: string, corners: readonly (readonly [number, number])[]): [number, number, number] | null => {
  for (const file of ['body', 'shapes']) {
    const f = files.get(file), most = (f?.head.shapes as Record<string, number> | undefined)?.[name]; if (!f || most === undefined) continue;
    const I = f.get(`${name}.i`), D = f.get(`${name}.d`), k = most / 32767, out: [number, number, number] = [0, 0, 0];
    if (!wholes.has(name)) { let t = 0; for (let n = 0; n < D.length; n++) t += (D[n]! * k) ** 2; wholes.set(name, t); }
    for (const [c, share] of corners) { let lo = 0, hi = I.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (I[m]! === c) { for (let a = 0; a < 3; a++) out[a]! += D[m * 3 + a]! * k * share; break; } if (I[m]! < c) lo = m + 1; else hi = m - 1; } }
    return out;
  }
  return null;
};
/** What every slider does to one corner of a part as it is drawn (scene-pull.ts). `apart`: each side by itself. */
export function pullsAt(p: Person, part: string, corner: number, apart = false): Pull[] {
  const drawn = bodyFor(p)?.parts.get(part); if (!drawn) return [];
  const life = files.get('face'), ofFace = !!p.real && ['face', 'eyes', 'mouth', 'brows', 'lashes'].includes(part); let c = drawn.from[corner]!, corners: [number, number][];
  if (part === 'body') corners = [[c, 1]];
  else {
    if (ofFace && (part === 'brows' || part === 'lashes')) { const s = life!.head.strands as { rows: number; brows: number }; c = life!.get('strand.ref')[((part === 'brows' ? 0 : s.brows) + Math.floor(c / (s.rows * 2))) * 3]!; }
    const g = ofFace ? life! : files.get(part)!, ref = g.get('ref'), share = g.get('part'), held = ofFace ? ref.length / (life!.get('at').length / 3) : 3;
    corners = Array.from({ length: held }, (_, k) => [ref[c * held + k]!, share[c * held + k]!]);
  }
  return [...SHAPINGS].flatMap(([k, s]): Pull[] => {
    const sides = s.sides ? ['l', 'r'] : [''], give = (key: string, of: string[]): Pull[] => {
      const add = (way: '+' | '-') => of.reduce<[number, number, number] | null>((t, side) => { const d = sliceAt(`${k}${way}${side}`, corners); return d ? [(t?.[0] ?? 0) + d[0], (t?.[1] ?? 0) + d[1], (t?.[2] ?? 0) + d[2]] : t; }, null);
      const plus = add('+'), minus = s.up ? null : add('-'); if (!plus || Math.hypot(...plus) + Math.hypot(...(minus ?? [0, 0, 0])) < 2e-4) return [];
      return [{ key, on: s.on, plus, minus, whole: Math.max(1e-7, of.reduce((t, side) => t + (wholes.get(`${k}+${side}`) ?? 0) + (wholes.get(`${k}-${side}`) ?? 0), 0)) }];
    };
    return s.sides && apart ? sides.flatMap((side) => give(`${k}:${side}`, [side])) : give(k, sides);
  });
}
/** The sliders of its expression that move one spot of its face, for `pulled`. */
export function facesAt(p: Person, part: string, corner: number, apart = false): Pull[] {
  const drawn = bodyFor(p)?.parts.get(part), life = files.get('face'); if (!drawn || !life || !['face', 'brows', 'lashes'].includes(part)) return [];
  let c = drawn.from[corner]!; if (part !== 'face') { const s = life.head.strands as { rows: number; brows: number }; c = life.get('strand.ref')[((part === 'brows' ? 0 : s.brows) + Math.floor(c / (s.rows * 2))) * 3]!; }
  const most = life.head.moves as Record<string, number>, of = (look: Look): { by: [number, number, number]; whole: number } => {
    const by: [number, number, number] = [0, 0, 0]; let whole = 0;
    for (const [name, v] of movesFor(look, 0)) { const k = (v * (most[name] ?? 0)) / 32767; if (!k) continue; const I = life.get(`${name}.i`), D = life.get(`${name}.d`), i = I.indexOf(c); if (i >= 0) for (let a = 0; a < 3; a++) by[a]! += D[i * 3 + a]! * k; whole += v * (weighs.get(name) ?? weigh(life, name)); }
    return { by, whole };
  };
  return Object.values(EXPRESS).flatMap((g) => Object.entries(g.has)).flatMap(([k, e]): Pull[] => (e.sides && apart ? [`${k}:l`, `${k}:r`] : [k]).flatMap((key): Pull[] => {
    const plus = of({ [key]: 1 }), minus = e.up ? null : of({ [key]: -1 }); if (Math.hypot(...plus.by) + Math.hypot(...(minus?.by ?? [0, 0, 0])) < 4e-4) return [];
    return [{ key, on: 'express', plus: plus.by, minus: minus && minus.by, whole: Math.max(1e-7, plus.whole + (minus?.whole ?? 0)) }];
  }));
}
/** How far each corner of the head's own shape goes with its movements. Its skin, mouth, brows and lashes ask for the same one. */
let shifted: { face: Float32Array; moves: ReadonlyMap<string, number>; by: Float32Array | null; now?: Float32Array } | null = null;
function shiftOf(life: PersonFile, face: Float32Array, own: Look | undefined, moves: ReadonlyMap<string, number>): Float32Array | null {
  if (shifted?.face === face && shifted.moves === moves) return shifted.by;
  const was = movesFor(own), by = new Float32Array(face.length), firm = life.get('own'), most = life.head.moves as Record<string, number>; let any = false;
  for (const name of new Set([...was.keys(), ...moves.keys()])) { const v = (moves.get(name) ?? 0) - (was.get(name) ?? 0); if (Math.abs(v) < 1e-4 || !(name in most)) continue; any = true; const I = life.get(`${name}.i`), D = life.get(`${name}.d`), k = (v * most[name]!) / 32767 / 255; for (let j = 0; j < I.length; j++) { const c = I[j]! * 3, w = k * firm[I[j]!]!; by[c]! += D[j * 3]! * w; by[c + 1]! += D[j * 3 + 1]! * w; by[c + 2]! += D[j * 3 + 2]! * w; } }
  shifted = { face, moves, by: any ? by : null }; return shifted.by;
}
function shiftedFace(face: Float32Array, by: Float32Array): Float32Array { if (shifted?.by === by && shifted.now) return shifted.now; const now = face.slice(); for (let i = 0; i < now.length; i++) now[i]! += by[i]!; if (shifted?.by === by) shifted.now = now; return now; }
/** A person's brows or lashes with their face as it was built. */
const calm = new WeakMap<Float32Array, Partial<Record<'brows' | 'lashes', Float32Array>>>();
function calmStrands(life: PersonFile, face: Float32Array, part: 'brows' | 'lashes'): Float32Array { let c = calm.get(face); if (!c) calm.set(face, (c = {})); return (c[part] ??= strandsOn(life, face, face, part).at); }
/** How far each corner of one part of a lifelike head is from where it was built when its face does this (`scene-speech.ts`). Null for what stays. */
export function movedPart(who: Person, part: string, moves: ReadonlyMap<string, number>, gaze: Look): Float32Array | null {
  const life = files.get('face'), body = bodyFor(who), shape = body?.parts.get(part), face = body?.face; if (!life || !shape || !face || !['face', 'eyes', 'mouth', 'brows', 'lashes'].includes(part)) return null;
  const out = new Float32Array(shape.from.length * 3), own = lookOf(who);
  if (part === 'eyes') { const a = face.slice(), b = face.slice(); turnEyes(life, a, gazeOf(gaze)); turnEyes(life, b, gazeOf(own)); shape.from.forEach((c, i) => { for (let k = 0; k < 3; k++) out[i * 3 + k] = a[c * 3 + k]! - b[c * 3 + k]!; }); return out; }
  const by = shiftOf(life, face, own, moves); if (!by) return null;
  if (part === 'brows' || part === 'lashes') { const now = shiftedFace(face, by), a = strandsOn(life, now, face, part).at, b = calmStrands(life, face, part); shape.from.forEach((c, i) => { for (let k = 0; k < 3; k++) out[i * 3 + k] = a[c * 3 + k]! - b[c * 3 + k]!; }); }
  else { const from = shape.from; for (let i = 0, q = 0; i < from.length; i++) { const c = from[i]! * 3; out[q++] = by[c]!; out[q++] = by[c + 1]!; out[q++] = by[c + 2]!; } }
  return out;
}
/** How much of a face goes with each of its movements, all corners together. */
const weighs = new Map<string, number>();
function weigh(life: PersonFile, name: string): number { const D = life.get(`${name}.d`), k = (life.head.moves as Record<string, number>)[name]! / 32767; let t = 0; for (let i = 0; i < D.length; i++) t += (D[i]! * k) ** 2; weighs.set(name, t); return t; }
/** The person with one spot pulled `by` metres. */
export function pulledPerson(p: Person, pulls: readonly Pull[], by: Vec3): Person {
  const of = (on: Pull['on']): Look => (on === 'express' ? lookOf(p) : p[on]) ?? {};
  const was = Object.fromEntries(pulls.map((x) => { const all = of(x.on), k = x.key.replace(/:[lr]$/, ''); return [x.key, all[x.key] ?? all[k] ?? all[`${k}:l`] ?? 0]; })), to = pulled(pulls, was, by), next: Person = { ...p };
  for (const on of ['build', 'face', 'express'] as const) {
    const mine = pulls.filter((x) => x.on === on && Math.abs(to[x.key]! - was[x.key]!) > 0.002); if (!mine.length) continue;
    const all: Record<string, number> = { ...of(on) };
    for (const x of mine) { if (!x.key.includes(':')) { delete all[`${x.key}:l`]; delete all[`${x.key}:r`]; } if (to[x.key] || x.key.includes(':')) all[x.key] = to[x.key]!; else delete all[x.key]; }
    if (on === 'express') { delete next.mood; next.real = { ...next.real!, express: all }; } else next[on] = all;
  }
  return next;
}
