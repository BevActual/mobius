/**
 * Lifelike faces for the 3D app's people. Each is a number, and a person is a mix of one or more, so that a face nobody
 * has is made by picking two and sliding between them. The head is Google's GNM v4 (Apache-2.0), laid over the body's own
 * by scripts/people/face.py: what age, weight and the sliders do to the body's head they do to this one, and the
 * body's head under it is drawn into its shape, so that hair and hats made for the body fit it. What its skin looks like
 * is worked out here, for any color of skin, from where on a face each place is.
 */
import type { PersonFile } from './scene-people';
import { WEAVES, clothBumps, type ClothBumps } from './scene-weave';
import { gazeOf, movesFor, type Look } from './scene-express';
import { layMarks, layNails, raises, type Made as Paint, type Makeup, type Mark, type Surface } from './scene-skin';

export interface Real {
  /** The faces it is a mix of, each by its number and how much of it there is. */
  faces: { face: number; share: number }[];
  /** How dark its skin is, 0 to 1. */
  skin: number;
  /** 0 to 1. */
  freckles?: number;
  /** 0 to 1, as most are in the middle (`USUAL`): how red, how deep its pores, how much its skin shines, how dark under its eyes, its moles; and how much beard shows after a shave. */
  red?: number; pores?: number; oil?: number; tired?: number; moles?: number; stubble?: number;
  makeup?: Makeup;
  /** Polish on its nails. */
  nails?: Paint;
  /** What its face does (`EXPRESS`). */
  express?: Look;
  /** Hair anywhere but on its head, strand by strand. */
  grows?: Grows;
  /** Scars, tattoos and the like, where they are. */
  marks?: Mark[];
}
export type GrowsOn = 'beard' | 'moustache' | 'chest' | 'arms' | 'legs';
/** How thick it grows, 0 to 1, how long, in metres, and how much it curls. Its color is the head's when none is said. */
export interface Growth { much: number; long: number; curl?: number; colour?: string; /** How a beard is cut (`BEARDS`); all over when not said. */ cut?: string }
export const BEARDS: Record<string, string> = { full: 'Full', chin: 'Chin', jaw: 'Jawline', sides: 'Sideburns' };
export type Grows = Partial<Record<GrowsOn, Growth>>;
/** Where hair grows: on which skin, how many strands there are at the most, how it is to begin with, and how it lies. */
export const GROWS: Record<GrowsOn, { name: string; on: 'face' | 'body'; most: number; longest: number; start: Growth; thick: number; flat: number; hang: number }> = {
  beard: { name: 'Beard', on: 'face', most: 12_000, longest: 0.3, start: { much: 0.6, long: 0.014, curl: 0.25 }, thick: 0.00032, flat: 0.55, hang: 0.5 },
  moustache: { name: 'Moustache', on: 'face', most: 2600, longest: 0.08, start: { much: 0.6, long: 0.011, curl: 0.1 }, thick: 0.00032, flat: 0.75, hang: 0.4 },
  chest: { name: 'Chest', on: 'body', most: 6000, longest: 0.06, start: { much: 0.4, long: 0.02, curl: 0.5 }, thick: 0.00022, flat: 0.7, hang: 0.2 },
  arms: { name: 'Arms', on: 'body', most: 9000, longest: 0.04, start: { much: 0.4, long: 0.013, curl: 0.1 }, thick: 0.00016, flat: 0.8, hang: 0.25 },
  legs: { name: 'Legs', on: 'body', most: 12_000, longest: 0.05, start: { much: 0.4, long: 0.016, curl: 0.15 }, thick: 0.00018, flat: 0.7, hang: 0.3 },
};
/** What a skin has when nothing is said. */
export const USUAL = { red: 0.5, pores: 0.5, oil: 0.5, tired: 0.5, moles: 0.5 } as const;
export const stubbleOf = (real: Real, man: boolean): number => real.stubble ?? (man ? 0.25 : 0);
/** The most faces one is a mix of. */
export const MOST_FACES = 3;

// ---- Its shape ----
const KEPT = 100;
/** The same numbers for the same face, always: 0 on the whole, most within 1 either way. */
function whoIs(face: number): Float32Array {
  let s = (Math.imul(face | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Float32Array.from({ length: KEPT }, () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()) * 0.8);
}
/** Where the face's corners are with the body as it is now (`at`, `was` being the body the head was laid over); `at` has its own head drawn into the face's shape. */
export function faceOn(f: PersonFile, real: Real, look: Look | undefined, at: Float32Array, was: Float32Array, /** Which way the body's corners face. */ ways: Float32Array): { face: Float32Array; /** The same with nothing going on in it. */ calm: Float32Array; /** The same, looking straight ahead. */ straight: Float32Array } {
  const base = f.get('at'), n = base.length / 3, mine = new Float32Array(base), total = real.faces.reduce((t, x) => t + x.share, 0) || 1, sizes = f.head.who as number[];
  const who = new Float32Array(KEPT);
  for (const { face, share } of real.faces) { const w = whoIs(face); for (let i = 0; i < KEPT; i++) who[i]! += (w[i]! * share) / total; }
  for (let i = 0; i < KEPT; i++) { const d = f.get(`who${i}`), k = (who[i]! * sizes[i]!) / (d instanceof Int8Array ? 127 : 32767); for (let j = 0; j < d.length; j++) mine[j]! += d[j]! * k; }
  // The body's head takes this one's shape, where hair and hats are hung.
  const near = f.get('near'), nearPart = f.get('nearPart'), on = (a: Float32Array, i: number, k: number) => a[near[i * 3]! * 3 + k]! * nearPart[i * 3]! + a[near[i * 3 + 1]! * 3 + k]! * nearPart[i * 3 + 1]! + a[near[i * 3 + 2]! * 3 + k]! * nearPart[i * 3 + 2]!;
  const go = f.get('go'), goRef = f.get('goRef'), goPart = f.get('goPart'), body = Float32Array.from(at);
  for (let j = 0; j < go.length; j++) for (let k = 0; k < 3; k++) { let v = 0; for (let c = 0; c < 3; c++) { const i = goRef[j * 3 + c]!; v += goPart[j * 3 + c]! * (mine[i * 3 + k]! - on(was, i, k)); } body[go[j]! * 3 + k]! += v; }
  // What the body's numbers do to its head, this does too.
  const ref = f.get('ref'), part = f.get('part'), held = ref.length / n, move = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < held; c++) { const r = ref[i * held + c]! * 3, p = part[i * held + c]!; for (let k = 0; k < 3; k++) move[i * 3 + k]! += p * (at[r + k]! - was[r + k]!); }
  for (let g = 0; g < 3; g++) { const by = f.get(`by${g}`), whole = f.get(`whole${g}`); for (let k = 0; k < 3; k++) { let m = 0; for (const i of by) m += move[i * 3 + k]! / by.length; for (const i of whole) move[i * 3 + k] = m; } }
  const calm = Float32Array.from(move), moves = movesFor(look), known = f.head.moves as Record<string, number>;
  for (const [name, share] of moves) { if (!(name in known)) continue; const I = f.get(`${name}.i`), D = f.get(`${name}.d`), k = (share * known[name]!) / 32767; for (let j = 0; j < I.length; j++) for (let c = 0; c < 3; c++) move[I[j]! * 3 + c]! += D[j * 3 + c]! * k; }
  // Down the neck it goes over into the body's own skin: rounder than the body's few flat faces, as its corners face.
  const bulge = (i: number): number[] => {
    const p = [0, 1, 2].map((k) => on(at, i, k)), out = [0, 0, 0];
    for (let c = 0; c < 3; c++) { const r = near[i * 3 + c]! * 3; let d = 0; for (let k = 0; k < 3; k++) d += (at[r + k]! - p[k]!) * ways[r + k]!; for (let k = 0; k < 3; k++) out[k]! += nearPart[i * 3 + c]! * d * ways[r + k]! * 0.7; }
    return out;
  };
  const own = f.get('own'), still = Float32Array.from(mine);
  for (let i = 0; i < n; i++) { const o = own[i]! / 255, round = o < 1 ? bulge(i) : null; for (let k = 0; k < 3; k++) { const v = mine[i * 3 + k]! + move[i * 3 + k]!; const u = still[i * 3 + k]! + calm[i * 3 + k]!, under = o === 1 ? 0 : (on(at, i, k) + (round?.[k] ?? 0)) * (1 - o); mine[i * 3 + k] = v * o + under; still[i * 3 + k] = u * o + under; } }
  const straight = Float32Array.from(mine); turnEyes(f, mine, gazeOf(look));
  at.set(body);
  return { face: mine, calm: still, straight };
}
/** Each eye turned in its socket, about the middle of its ball. */
export function turnEyes(f: PersonFile, face: Float32Array, [across, up]: readonly [number, number]): void {
  if (!across && !up) return;
  for (const who of ['whole0', 'whole1']) {
    const all = f.get(who), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const i of all) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, face[i * 3 + k]!); hi[k] = Math.max(hi[k]!, face[i * 3 + k]!); }
    // Its ball is round but for the clear front, which stands out of it.
    const r = (hi[2]! - lo[2]!) / 2, mid = [(lo[0]! + hi[0]!) / 2, hi[1]! - r, (lo[2]! + hi[2]!) / 2], ca = Math.cos(across), sa = Math.sin(across), cu = Math.cos(up), su = Math.sin(up);
    for (const i of all) { const x = face[i * 3]! - mid[0]!, y = face[i * 3 + 1]! - mid[1]!, z = face[i * 3 + 2]! - mid[2]!, y1 = y * cu + z * su, z1 = -y * su + z * cu; face[i * 3] = mid[0]! + x * ca - y1 * sa; face[i * 3 + 1] = mid[1]! + x * sa + y1 * ca; face[i * 3 + 2] = mid[2]! + z1; }
  }
}

/** How the skin at three corners has turned from one face to another (row by row); null where it has not. */
export function leansOn(from: Float32Array, to: Float32Array, a: number, b: number, c: number): number[] | null {
  const frame = (at: Float32Array) => { const e = [0, 1, 2].map((k) => at[b * 3 + k]! - at[a * 3 + k]!), g = [0, 1, 2].map((k) => at[c * 3 + k]! - at[a * 3 + k]!), l = Math.hypot(...e) || 1, x = e.map((v) => v / l), n = [x[1]! * g[2]! - x[2]! * g[1]!, x[2]! * g[0]! - x[0]! * g[2]!, x[0]! * g[1]! - x[1]! * g[0]!], m = Math.hypot(...n) || 1, z = n.map((v) => v / m); return [x, [z[1]! * x[2]! - z[2]! * x[1]!, z[2]! * x[0]! - z[0]! * x[2]!, z[0]! * x[1]! - z[1]! * x[0]!], z]; };
  const was = frame(from), now = frame(to), out: number[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push(now[0]![i]! * was[0]![j]! + now[1]![i]! * was[1]![j]! + now[2]![i]! * was[2]![j]!);
  return out[0]! + out[4]! + out[8]! > 2.9999 ? null : out;
}
/** Its brows and lashes, strand by strand, on the face as it is. */
export function strandsOn(f: PersonFile, face: Float32Array, calm: Float32Array, part: 'brows' | 'lashes'): { at: Float32Array; root: Uint16Array; uv: Float32Array; tri: Uint32Array } {
  const s = f.head.strands as { rows: number; brows: number; lashes: number }, from = part === 'brows' ? 0 : s.brows, many = s[part], each = s.rows * 2;
  const ref = f.get('strand.ref'), share = f.get('strand.part'), off = f.get('strand.off'), at = new Float32Array(many * each * 3), root = new Uint16Array(many * each), uv = new Float32Array(many * each * 2), tri = new Uint32Array(many * (s.rows - 1) * 6);
  for (let i = 0; i < many; i++) {
    const j = from + i, a = i * each, lean = leansOn(calm, face, ref[j * 3]!, ref[j * 3 + 1]!, ref[j * 3 + 2]!);
    // Each is as wide as the piece of the picture of hair it shows: a few fine ones in a brow, one alone for a lash.
    const wide = part === 'brows' ? 2.6 : 4.5, across = part === 'brows' ? (i % 4 ? 5 : i % 5) : 7;
    for (let v = 0; v < each; v++) {
      const o = (j * each + v) * 3, pair = (j * each + (v ^ 1)) * 3, [dx, dy, dz] = [0, 1, 2].map((c) => { const mid = (off[o + c]! + off[pair + c]!) / 2; return mid + (off[o + c]! - mid) * wide; }) as [number, number, number];
      for (let k = 0; k < 3; k++) { let x = lean ? lean[k * 3]! * dx + lean[k * 3 + 1]! * dy + lean[k * 3 + 2]! * dz : k === 0 ? dx : k === 1 ? dy : dz; for (let c = 0; c < 3; c++) x += share[j * 3 + c]! * face[ref[j * 3 + c]! * 3 + k]!; at[(a + v) * 3 + k] = x; }
      root[a + v] = ref[j * 3]!; uv[(a + v) * 2] = (across + (v % 2)) / 8; uv[(a + v) * 2 + 1] = Math.floor(v / 2) / (s.rows - 1);
    }
    for (let r = 0; r < s.rows - 1; r++) { const q = a + r * 2; tri.set([q, q + 1, q + 2, q + 1, q + 3, q + 2], (i * (s.rows - 1) + r) * 6); }
  }
  return { at, root, uv, tri };
}

// ---- Its skin ----
type Colour = readonly [number, number, number];
/** From the lightest to the darkest, as light comes back from them (linear). */
const SKINS: readonly Colour[] = [[0.80, 0.56, 0.45], [0.70, 0.455, 0.345], [0.56, 0.33, 0.23], [0.36, 0.19, 0.115], [0.17, 0.082, 0.05], [0.085, 0.041, 0.027]];
const LIPS: readonly Colour[] = [[0.56, 0.24, 0.21], [0.52, 0.21, 0.18], [0.42, 0.16, 0.13], [0.29, 0.11, 0.085], [0.15, 0.058, 0.046], [0.085, 0.036, 0.03]];
const along = (list: readonly Colour[], v: number): Colour => { const t = Math.min(1, Math.max(0, v)) * (list.length - 1), i = Math.min(list.length - 2, Math.floor(t)), u = t - i; return [0, 1, 2].map((k) => list[i]![k]! * (1 - u) + list[i + 1]![k]! * u) as unknown as Colour; };
const light = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), shown = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const LIGHT = Float32Array.from({ length: 256 }, (_, i) => light(i / 255)), SHOWN = Uint8ClampedArray.from({ length: 4097 }, (_, i) => Math.round(shown(i / 4096) * 255));
export const skinColour = (v: number): string => `#${along(SKINS, v).map((c) => Math.round(shown(c) * 255).toString(16).padStart(2, '0')).join('')}`;

const two = (v: number) => Math.round(v * 100) / 100;
/** What a picture is made from, in its name: short ones as they are, long ones by a number of their own. */
const long = new Map<string, string>();
const named = (kind: string, of: object): string => {
  const say = JSON.stringify(of); if (say.length < 120) return `people:made-${kind}?${encodeURIComponent(say)}`;
  let a = 0x811c9dc5, b = 5381; for (let i = 0; i < say.length; i++) { a = Math.imul(a ^ say.charCodeAt(i), 16777619); b = (Math.imul(b, 33) + say.charCodeAt(i)) | 0; }
  const key = `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`; long.set(key, say); return `people:made-${kind}?h${key}`;
};
const saidBy = (name: string): unknown => JSON.parse(name.startsWith('h') ? long.get(name.slice(1)) ?? '{}' : decodeURIComponent(name));
const onThe = (real: Real, on: 'face' | 'body', all = true) => { const of = real.marks?.filter((m) => m.on === on && (all || raises(m))); return of?.length ? { marks: of } : {}; };
const set = (real: Real, ...keys: (keyof typeof USUAL)[]) => Object.fromEntries(keys.filter((k) => (real[k] ?? USUAL[k]) !== USUAL[k]).map((k) => [k, two(real[k]!)]));
/** The names of the pictures its skin shows; `pictureMade` makes them. */
export const facePictures = (real: Real, age: number, man: boolean, hair: { colour: string; /** How much of the scalp it hides, 0 to 1. */ under: number } | undefined, /** The picture its body shows. */ of: string) => ({
  texture: named('face', { skin: two(real.skin), of, ...(real.freckles ? { freckles: two(real.freckles) } : {}), ...set(real, 'red', 'tired', 'moles', 'pores'), ...(stubbleOf(real, man) ? { stubble: two(stubbleOf(real, man)) } : {}), ...(hair ? { hair: hair.colour, under: hair.under } : {}), ...(real.makeup ? { makeup: real.makeup } : {}), ...onThe(real, 'face') } satisfies FaceSkin),
  bumps: named('bumps', { old: lined(age), ...set(real, 'pores'), ...onThe(real, 'face', false) } satisfies Bumps),
  shine: named('shine', { ...set(real, 'oil'), ...(real.makeup?.lips?.gloss ? { gloss: two(real.makeup.lips.gloss * real.makeup.lips.much) } : {}) } satisfies Shine),
});
/** The same for the body: its color, and what stands up from it. */
export const bodyPictures = (real: Real, of: string) => ({
  texture: named('body', { skin: two(real.skin), of, ...(real.nails ? { nails: real.nails } : {}), ...onThe(real, 'body') } satisfies BodySkin),
  bumps: named('grain', { of, ...set(real, 'pores'), ...onThe(real, 'body', false) } satisfies Grain),
});
/** The bumps of something worn; null for what is not cloth. */
export const clothPicture = (of: string, across: number | undefined): string | null => (WEAVES[of] && across ? named('cloth', { of, weave: WEAVES[of], across } satisfies ClothBumps) : null);
interface FaceSkin { skin: number; of?: string; pores?: number; freckles?: number; red?: number; tired?: number; moles?: number; stubble?: number; hair?: string; under?: number; makeup?: Makeup; marks?: Mark[] }
interface Bumps { old: number; pores?: number; marks?: Mark[] }
interface Shine { oil?: number; gloss?: number }
interface BodySkin { skin: number; of: string; nails?: Paint; marks?: Mark[] }
interface Grain { of: string; pores?: number; marks?: Mark[] }
const lined = (age: number) => two(Math.min(1, Math.max(0, (age - 28) / 45)));

const pixels = async (url: string, size: number): Promise<Uint8ClampedArray> => {
  const img = new Image(); img.src = url; await img.decode();
  const c = new OffscreenCanvas(size, size), x = c.getContext('2d', { willReadFrequently: true })!; x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, size, size);
  return x.getImageData(0, 0, size, size).data;
};
const made = new Map<string, Promise<string>>();
const MOST = 24;
/** One of a person's pictures that is worked out, as an address; `url` has those that are files, `skin` the shape it is laid on. */
export function pictureMade(name: string, url: (file: string) => string, skinOf: (on: 'face' | 'body') => Promise<Surface | null>): Promise<string> {
  const had = made.get(name);
  if (had) { made.delete(name); made.set(name, had); return had; }
  const at = name.indexOf('?'), kind = name.slice(0, at), of = saidBy(name.slice(at + 1));
  const now = (async () => {
    const work = { 'made-face': () => faceSkin(of as FaceSkin, url, skinOf), 'made-bumps': () => bumpsAt(of as Bumps, url, skinOf), 'made-shine': () => shineAt(of as Shine, url, skinOf), 'made-body': () => bodySkin(of as BodySkin, url, skinOf), 'made-grain': () => grainAt(of as Grain, url, skinOf), 'made-cloth': async () => clothBumps(of as ClothBumps, await pixels(url(`${(of as ClothBumps).of}-folds`), SIZE)) }[kind]; if (!work) throw new Error('No such picture.');
    const [d, size, quality] = await work(), c = new OffscreenCanvas(size, size); c.getContext('2d')!.putImageData(new ImageData(d, size, size), 0, 0);
    return URL.createObjectURL(await c.convertToBlob({ type: 'image/jpeg', quality }));
  })();
  made.set(name, now); now.catch(() => made.delete(name));
  // What is shown has been read by then: an address is only for reading it.
  while (made.size > MOST) { const [first, old] = made.entries().next().value!; made.delete(first); void old.then((u) => URL.revokeObjectURL(u), () => undefined); }
  return now;
}
type Made = [data: Uint8ClampedArray<ArrayBuffer>, size: number, quality: number];
const SIZE = 2048;
const rgb = (c: string): Colour => [1, 3, 5].map((k) => light(parseInt(c.slice(k, k + 2), 16) / 255)) as unknown as Colour;
/** From 0 to 1, always the same for a dot: what scatters hairs and grain. */
const scattered = (x: number, y: number): number => { let h = Math.imul(x + 0x51ed27, 0x9e3779b1); h = Math.imul(h ^ (h >>> 15) ^ Math.imul(y + 0x1b873, 0x85ebca77), 0xc2b2ae3d); h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Where the face goes over into the body: for each corner of its picture how far it has (0 to 1), and the three places of the body's picture it lies on, with their shares. */
export interface Over { much: Float32Array; places: Float32Array }
/** What the corners have, spread over the face's picture; `dot` gets each dot that has gone over at all. */
function goneOver(s: Surface & { over?: Over }, size: number, has: Float32Array, dot: (i: number, much: number, r: number, g: number, b: number) => void): void {
  const { uvs, indices, over } = s; if (!over) return; const m = over.much;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]!, b = indices[t + 1]!, c = indices[t + 2]!; if (!(m[a]! + m[b]! + m[c]!)) continue;
    const ax = uvs[a * 2]! * size, ay = uvs[a * 2 + 1]! * size, bx = uvs[b * 2]! * size - ax, by = uvs[b * 2 + 1]! * size - ay, cx = uvs[c * 2]! * size - ax, cy = uvs[c * 2 + 1]! * size - ay, d = bx * cy - cx * by; if (Math.abs(d) < 1e-6) continue;
    // A little past its edges, so that none shows where the picture is made smaller.
    for (let y = Math.max(0, Math.floor(ay + Math.min(0, by, cy)) - 3); y <= Math.min(size - 1, ay + Math.max(0, by, cy) + 3); y++) for (let x = Math.max(0, Math.floor(ax + Math.min(0, bx, cx)) - 3); x <= Math.min(size - 1, ax + Math.max(0, bx, cx) + 3); x++) {
      const px = x + 0.5 - ax, py = y + 0.5 - ay, u = (px * cy - cx * py) / d, v = (bx * py - px * by) / d, w = 1 - u - v, low = Math.min(u, v, w); if (low * Math.sqrt(Math.abs(d)) < -3) continue;
      const on = (q: Float32Array, k: number, n: number) => q[a * n + k]! * w + q[b * n + k]! * u + q[c * n + k]! * v;
      dot(y * size + x, Math.min(1, Math.max(0, on(m, 0, 1))), on(has, 0, 3), on(has, 1, 3), on(has, 2, 3));
    }
  }
}
/** How the body's picture is brought to a skin's color: as light on the whole where the neck is. */
function toned(d: Uint8ClampedArray, size: number, skin: number): number[] {
  const tone = along(SKINS, skin), mean = [0, 0, 0], [x0, y0, x1, y1] = NECK; let n = 0;
  for (let y = Math.round(y0 * size); y < y1 * size; y += 3) for (let x = Math.round(x0 * size); x < x1 * size; x += 3) { for (let k = 0; k < 3; k++) mean[k]! += LIGHT[d[(y * size + x) * 4 + k]!]!; n++; }
  return [0, 1, 2].map((k) => (tone[k]! * [0.985, 0.93, 0.91][k]!) / (mean[k]! / n));
}
/** The pore nearest a dot of the face's picture: how far into it, 0 to 1, and which way its middle is. */
const PORE = 6, pore = { in: 0, x: 0, y: 0 };
function poreAt(x: number, y: number): typeof pore {
  const cx = (x / PORE) | 0, cy = (y / PORE) | 0; pore.in = 0;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const r = scattered(cx + a, cy + b); if (r > 0.8) continue; const dx = (cx + a + ((r * 7.3) % 1)) * PORE - x, dy = (cy + b + ((r * 91.7) % 1)) * PORE - y, e = Math.exp(-(dx * dx + dy * dy) / (1.1 + r * 1.9)); if (e > pore.in) { pore.in = e; pore.x = dx; pore.y = dy; } }
  return pore;
}
async function faceSkin(f: FaceSkin, url: (file: string) => string, skinOf: (on: 'face') => Promise<(Surface & { over?: Over }) | null>): Promise<Made> {
  const [blood, marks, dark, paint] = await Promise.all(['face-blood', 'face-marks', 'face-dark', ...(f.makeup ? ['face-paint'] : [])].map((n) => pixels(url(n), SIZE)));
  const s = f.skin, tone = along(SKINS, s), lip = along(LIPS, s), sun = f.freckles ?? 0, shave = f.stubble ?? 0, out = new Uint8ClampedArray(SIZE * SIZE * 4), hex = f.hair ? rgb(f.hair) : null, red = (f.red ?? USUAL.red) * 2, tired = (f.tired ?? USUAL.tired) * 2, moles = (f.moles ?? USUAL.moles) * 2;
  const on = f.makeup ?? {}, [lids, line, cheeks, lips] = [on.lids, on.line, on.cheeks, on.lips].map((m) => (m ? { c: rgb(m.colour), much: m.much } : null)), beard = hex ?? rgb('#2a1d16'), root = [0, 1, 2].map((k) => beard[k]! * 0.5 + tone[k]! * 0.04);
  const pores = (f.pores ?? USUAL.pores) * 0.75, lips_ = (p: number) => marks![p]! > 60 || dark![p + 2]! > 20;
  // Down the neck it takes the body's own color, so that where one ends and the other begins nothing shows.
  const skin = f.of ? await skinOf('face') : null, body = skin?.over ? new Float32Array(SIZE * SIZE * 4) : null;
  if (body) {
    const WIDE = 1024, d = await pixels(url(f.of!), WIDE), by = toned(d, WIDE, s), { much, places } = skin!.over!, has = new Float32Array(much.length * 3);
    for (let c = 0; c < much.length; c++) if (much[c]) for (let j = 0; j < 3; j++) { const x = Math.round(places[c * 9 + j * 3]! * WIDE), y = Math.round(places[c * 9 + j * 3 + 1]! * WIDE), w = places[c * 9 + j * 3 + 2]! / 9; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = (Math.min(WIDE - 1, Math.max(0, y + b)) * WIDE + Math.min(WIDE - 1, Math.max(0, x + a))) * 4; for (let k = 0; k < 3; k++) has[c * 3 + k]! += LIGHT[d[q + k]!]! * by[k]! * w; } }
    goneOver(skin!, SIZE, has, (i, m, r, g, b) => { body[i * 4] = r; body[i * 4 + 1] = g; body[i * 4 + 2] = b; body[i * 4 + 3] = m; });
  }
  for (let p = 0, i = 0; p < out.length; p += 4, i++) {
    // A beard just shaved: a shadow, and in it the ends of the hairs.
    const hairy = shave ? (dark![p + 1]! / 255) : 0; let end = 0;
    if (hairy > 0.06) { const x = i % SIZE, y = (i / SIZE) | 0, a = (x / 3) | 0, b = (y / 3) | 0, r = scattered(a, b); if (r < 0.75) { const hx = a * 3 + ((r * 97) % 1) * 2, hy = b * 3 + ((r * 57) % 1) * 2, d = Math.abs(x - hx) * 1.1 + Math.abs(y - hy) * 0.7; end = Math.max(0, 1 - d) * Math.min(1, hairy * 1.5) * Math.min(1, 0.25 + shave * 0.9) * (0.4 + 0.6 * ((r * 31) % 1)); } }
    const hole = lips_(p) ? 0 : poreAt(i % SIZE, (i / SIZE) | 0).in * (0.3 + 0.7 * (blood![p + 1]! / 255)) * pores;
    for (let k = 0; k < 3; k++) {
      const t = tone[k]!; let c = t;
      const to = (v: number, part: number) => { c += (v - c) * part; };
      to(t * [1, 0.74, 0.68][k]!, Math.min(1, (blood![p]! / 255) * 0.9 * (0.5 + red * 0.5))); to(t * [0.9, 0.78, 0.74][k]!, Math.min(1, (blood![p + 2]! / 255) * 0.9 * (0.4 + red * 0.6))); to(t * [1, 0.74, 0.68][k]!, Math.min(1, (blood![p + 1]! / 255) * 0.7 * red));
      to(t * [0.66, 0.55, 0.62][k]!, (dark![p]! / 255) * 0.36 * tired); to(t * [0.5, 0.52, 0.58][k]!, hairy * Math.min(0.75, shave * 0.8)); if (end) to(root[k]!, end * 0.85); if (hole) to(t * [0.62, 0.45, 0.4][k]!, hole);
      to(t * [0.6, 0.42, 0.34][k]!, (marks![p + 1]! / 255) * sun); to(t * [0.4, 0.27, 0.22][k]!, Math.min(1, (marks![p + 2]! / 255) * 0.7 * moles)); to(lip[k]! * (1 - 0.2 * (blood![p + 2]! / 127)), (marks![p]! / 255) * 0.85);
      if (body?.[p + 3]) to(body[p + k]!, body[p + 3]!);
      if (paint) { if (cheeks) to(cheeks.c[k]!, (paint[p + 2]! / 255) * cheeks.much * 0.6); if (lids) to(lids.c[k]! * (0.94 + 0.12 * scattered(i, 3)), (paint[p]! / 255) * lids.much * 0.85); if (line) to(line.c[k]!, Math.min(1, (paint[p + 1]! / 255) * 1.3) * line.much); if (lips) to(lips.c[k]! * (1 - 0.25 * (blood![p + 2]! / 127)), Math.min(1, (marks![p]! / 255) * 1.25) * lips.much * 0.92); }
      // Under the hair it shows through; inside, where no light gets, it is dark.
      const d = dark![p + 2]! / 255, scalp = Math.min(1, d / 0.5) * (d < 0.75 ? 1 : 0); if (hex) { const u = f.under ?? 0.3; to(hex[k]! * (1.6 - u) + t * 0.18 * (1 - u), scalp * (0.45 + 0.5 * u)); }
      if (d > 0.6) to([0.02, 0.006, 0.005][k]!, Math.min(1, (d - 0.6) / 0.3));
      out[p + k] = SHOWN[Math.min(4096, Math.round(c * 4096))]!;
    }
    out[p + 3] = 255;
  }
  const on_ = f.marks && await skinOf('face'); if (on_) layMarks(f.marks!, on_, out, SIZE, skinColour(s), 'colour');
  return [out, SIZE, 0.95];
}
/** Skin is small cells, each a little higher in its middle than at its edges: how high it is here, for cells of `wide` pixels. */
function cellAt(x: number, y: number, wide: number): number {
  const cx = (x / wide) | 0, cy = (y / wide) | 0; let one = 9, two_ = 9;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const r = scattered(cx + a, cy + b), e = Math.hypot((cx + a + r) * wide - x, (cy + b + ((r * 71) % 1)) * wide - y) / wide; if (e < one) { two_ = one; one = e; } else if (e < two_) two_ = e; }
  return Math.min(0.35, two_ - one);
}
async function bumpsAt(f: Bumps, url: (file: string) => string, skinOf: (on: 'face') => Promise<Surface | null>): Promise<Made> {
  const [a, b, blood, marks, dark] = await Promise.all(['face-bumps', 'face-bumps-old', 'face-blood', 'face-marks', 'face-dark'].map((n) => pixels(url(n), SIZE))), out = new Uint8ClampedArray(SIZE * SIZE * 4), open = f.pores ?? USUAL.pores, deep = (0.3 + open * 1.4) * 2, cells = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < cells.length; i++) if (dark![i * 4 + 2]! < 20) cells[i] = cellAt(i % SIZE, (i / SIZE) | 0, 5);
  for (let p = 0; p < out.length; p += 4) { for (const k of [0, 1]) { const young = a![p + k]!; out[p + k] = 127.5 + (young - 127.5) * deep + (b![p + k]! - young) * f.old; } if (marks![p]! < 60 && dark![p + 2]! < 20) { const i = p >> 2, h = poreAt(i % SIZE, (i / SIZE) | 0), v = h.in * (0.3 + 0.7 * (blood![p + 1]! / 255)) * open * 84; out[p] = out[p]! + h.x * v; out[p + 1] = out[p + 1]! - h.y * v; const c = open * 68 * (1 - (blood![p + 1]! / 255) * 0.5); out[p] = out[p]! + (cells[i - 1]! - cells[i + 1]!) * c; out[p + 1] = out[p + 1]! + (cells[i + SIZE]! - cells[i - SIZE]!) * c; } out[p + 2] = a![p + 2]! + (b![p + 2]! - a![p + 2]!) * f.old; out[p + 3] = 255; }
  const on = f.marks && await skinOf('face'); if (on) layMarks(f.marks!, on, out, SIZE, '#ffffff', 'bumps');
  return [out, SIZE, 0.95];
}
/** How rough the body's skin is, by its oil. */
export const bodyRough = (oil: number = USUAL.oil): number => 0.5 - (oil - 0.5) * 0.3;
/** How the face shines: wetter with oil, and lips with gloss on them. */
async function shineAt(f: Shine, url: (file: string) => string, skinOf: (on: 'face') => Promise<(Surface & { over?: Over }) | null>): Promise<Made> {
  const WIDE = 1024, [base, marks] = await Promise.all(['face-shine', 'face-marks'].map((n) => pixels(url(n), WIDE))), out = new Uint8ClampedArray(base!), oil = ((f.oil ?? USUAL.oil) - 0.5) * 92;
  for (let p = 0; p < out.length; p += 4) { const v = base![p + 1]!; out[p + 1] = Math.max(26, v - oil * (0.7 + Math.max(0, 140 - v) / 70) - (marks![p]! / 255) * (f.gloss ?? 0) * 95); }
  const skin = await skinOf('face'), rough = 255 * bodyRough(f.oil); if (skin?.over) goneOver(skin, WIDE, new Float32Array(skin.over.much.length * 3), (i, m) => { out[i * 4] = out[i * 4]! + (255 - out[i * 4]!) * m; out[i * 4 + 1] = base![i * 4 + 1]! + (rough - base![i * 4 + 1]!) * m; });
  return [out, WIDE, 0.94];
}
/** The body's own skin in the face's color: as light on the whole where the neck is. */
async function bodySkin(f: BodySkin, url: (file: string) => string, skinOf: (on: 'body') => Promise<Surface | null>): Promise<Made> {
  const BASE = 1024, d = await pixels(url(f.of), BASE); let out = new Uint8ClampedArray(d.length);
  const change = toned(d, BASE, f.skin).map((by) => Uint8ClampedArray.from({ length: 256 }, (_, i) => Math.round(shown(Math.min(1, LIGHT[i]! * by)) * 255)));
  for (let p = 0; p < d.length; p += 4) { out[p] = change[0]![d[p]!]!; out[p + 1] = change[1]![d[p + 1]!]!; out[p + 2] = change[2]![d[p + 2]!]!; out[p + 3] = 255; }
  // Finer where there is something fine to see on it.
  const wide = f.marks ? 4096 : 2048, small = new OffscreenCanvas(BASE, BASE), big = new OffscreenCanvas(wide, wide), x = big.getContext('2d', { willReadFrequently: true })!; small.getContext('2d')!.putImageData(new ImageData(out, BASE, BASE), 0, 0); x.imageSmoothingQuality = 'high'; x.drawImage(small, 0, 0, wide, wide); out = x.getImageData(0, 0, wide, wide).data;
  const own = skinColour(f.skin); layNails(out, wide, [1, 3, 5].map((i) => parseInt(own.slice(i, i + 2), 16)) as [number, number, number], f.nails);
  const on = f.marks && await skinOf('body'); if (on) layMarks(f.marks!, on, out, wide, own, 'colour');
  return [out, wide, 0.93];
}
/** What stands up from the body's skin: what its picture has, its grain, and the marks on it. */
async function grainAt(f: Grain, url: (file: string) => string, skinOf: (on: 'body') => Promise<Surface | null>): Promise<Made> {
  const WIDE = 2048, d = await pixels(url(f.of), WIDE), high = new Float32Array(WIDE * WIDE), out = new Uint8ClampedArray(WIDE * WIDE * 4), deep = (f.pores ?? USUAL.pores) * 2;
  for (let i = 0; i < high.length; i++) high[i] = (d[i * 4]! + d[i * 4 + 1]! * 2 + d[i * 4 + 2]!) * 0.0011;
  for (let y = 0; y < WIDE; y++) for (let x = 0; x < WIDE; x++) high[y * WIDE + x]! += cellAt(x, y, 4) * 0.13 * deep;
  for (let y = 0; y < WIDE; y++) for (let x = 0; x < WIDE; x++) { const i = y * WIDE + x, a = high[x ? i - 1 : i]! - high[x < WIDE - 1 ? i + 1 : i]!, b = high[y < WIDE - 1 ? i + WIDE : i]! - high[y ? i - WIDE : i]!, l = Math.hypot(a, b, 1); out[i * 4] = (a / l) * 127.5 + 127.5; out[i * 4 + 1] = (b / l) * 127.5 + 127.5; out[i * 4 + 2] = (1 / l) * 127.5 + 127.5; out[i * 4 + 3] = 255; }
  const on = f.marks && await skinOf('body'); if (on) layMarks(f.marks!, on, out, WIDE, '#ffffff', 'bumps');
  return [out, WIDE, 0.93];
}
/** Where the neck is on the body's picture: left, top, right, bottom. */
const NECK = [0.3, 0.14, 0.46, 0.25] as const;
