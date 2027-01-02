/**
 * Lifelike faces for the 3D app's people. Each is a number, and a person is a mix of one or more, so that a face nobody
 * has is made by picking two and sliding between them. The head is Google's GNM v4 (Apache-2.0), laid over the body's own
 * by scripts/people/face.py: what age, weight and the sliders do to the body's head they do to this one, and the
 * body's head under it is drawn into its shape, so that hair and hats made for the body fit it. What its skin looks like
 * is worked out here, for any color of skin, from where on a face each place is.
 */
import type { PersonFile } from './scene-people';

export interface Real {
  /** The faces it is a mix of, each by its number and how much of it there is. */
  faces: { face: number; share: number }[];
  /** How dark its skin is, 0 to 1. */
  skin: number;
  /** 0 to 1. */
  freckles?: number;
}
/** The most faces one is a mix of. */
export const MOST_FACES = 3;
const MOVES: Record<string, Record<string, number>> = {
  smile: { lip_corner_puller: 0.8, cheek_raiser: 0.45, upper_lip_raiser: 0.12 },
  serious: { brow_lowerer: 0.5, lip_pressor: 0.35 },
  sad: { inner_brow_raiser: 0.8, lip_corner_depressor: 0.55, 'chin_raiser_b!': 0.3 },
  surprised: { inner_brow_raiser: 0.8, outer_brow_raiser: 0.9, upper_lid_raiser: 0.7, 'jaw_drop!': 0.35 },
  asleep: { eyes_closed: 1 },
};

// ---- Its shape ----
const KEPT = 100;
/** The same numbers for the same face, always: 0 on the whole, most within 1 either way. */
function whoIs(face: number): Float32Array {
  let s = (Math.imul(face | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return Float32Array.from({ length: KEPT }, () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()) * 0.8);
}
/** Where the face's corners are with the body as it is now (`at`, `was` being the body the head was laid over); `at` has its own head drawn into the face's shape. */
export function faceOn(f: PersonFile, real: Real, mood: string | undefined, at: Float32Array, was: Float32Array): Float32Array {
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
  for (const [name, share] of movesOf(f, mood)) { const I = f.get(`${name}.i`), D = f.get(`${name}.d`), k = (share * (f.head.moves as Record<string, number>)[name]!) / 32767; for (let j = 0; j < I.length; j++) for (let c = 0; c < 3; c++) move[I[j]! * 3 + c]! += D[j * 3 + c]! * k; }
  // Down the neck it goes over into the body's own skin.
  const own = f.get('own');
  for (let i = 0; i < n; i++) { const o = own[i]! / 255; for (let k = 0; k < 3; k++) { const v = mine[i * 3 + k]! + move[i * 3 + k]!; mine[i * 3 + k] = o === 1 ? v : v * o + on(at, i, k) * (1 - o); } }
  at.set(body);
  return mine;
}
function movesOf(f: PersonFile, mood: string | undefined): [string, number][] {
  const known = f.head.moves as Record<string, number>;
  return Object.entries((mood && MOVES[mood]) || {}).flatMap(([name, v]): [string, number][] => (name.endsWith('!') ? [[name.slice(0, -1), v]] : [[`${name}_l`, v], [`${name}_r`, v]])).filter(([name]) => name in known);
}

/** Its brows and lashes, strand by strand, on the face as it is. */
export function strandsOn(f: PersonFile, face: Float32Array, part: 'brows' | 'lashes'): { at: Float32Array; root: Uint16Array; uv: Float32Array; tri: Uint32Array } {
  const s = f.head.strands as { rows: number; brows: number; lashes: number }, from = part === 'brows' ? 0 : s.brows, many = s[part], each = s.rows * 2;
  const ref = f.get('strand.ref'), share = f.get('strand.part'), off = f.get('strand.off'), at = new Float32Array(many * each * 3), root = new Uint16Array(many * each), uv = new Float32Array(many * each * 2), tri = new Uint32Array(many * (s.rows - 1) * 6);
  for (let i = 0; i < many; i++) {
    const j = from + i, a = i * each;
    for (let v = 0; v < each; v++) {
      for (let k = 0; k < 3; k++) { let x = off[(j * each + v) * 3 + k]!; for (let c = 0; c < 3; c++) x += share[j * 3 + c]! * face[ref[j * 3 + c]! * 3 + k]!; at[(a + v) * 3 + k] = x; }
      root[a + v] = ref[j * 3]!; uv[(a + v) * 2] = v % 2; uv[(a + v) * 2 + 1] = Math.floor(v / 2) / (s.rows - 1);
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
/** The names of the pictures its skin shows; `pictureMade` makes them. */
export const facePictures = (real: Real, age: number, man: boolean, hair: string | undefined) => ({ texture: `people:made-face?${[two(real.skin), two(real.freckles ?? 0), man ? 1 : 0, hair?.slice(1) ?? 0].join('_')}`, bumps: `people:made-bumps?${lined(age)}`, shine: 'people:face-shine' });
export const bodyPicture = (real: Real, skin: string) => `people:made-body?${two(real.skin)}_${skin}`;
const lined = (age: number) => two(Math.min(1, Math.max(0, (age - 28) / 45)));

const pixels = async (url: string, size: number): Promise<Uint8ClampedArray> => {
  const img = new Image(); img.src = url; await img.decode();
  const c = new OffscreenCanvas(size, size), x = c.getContext('2d', { willReadFrequently: true })!; x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, size, size);
  return x.getImageData(0, 0, size, size).data;
};
const made = new Map<string, Promise<string>>();
const MOST = 24;
/** One of a person's pictures that is worked out, as an address; `url` has those that are files. */
export function pictureMade(name: string, url: (file: string) => string): Promise<string> {
  const had = made.get(name);
  if (had) { made.delete(name); made.set(name, had); return had; }
  const [kind, rest = ''] = name.split('?'), how = rest.split('_');
  const now = (kind === 'made-face' ? faceSkin(how, url) : kind === 'made-bumps' ? bumpsAt(Number(how[0]), url) : bodySkin(Number(how[0]), how.slice(1).join('_'), url)).then(async ([d, size, quality]) => {
    const c = new OffscreenCanvas(size, size); c.getContext('2d')!.putImageData(new ImageData(d, size, size), 0, 0);
    return URL.createObjectURL(await c.convertToBlob({ type: 'image/webp', quality }));
  });
  made.set(name, now); now.catch(() => made.delete(name));
  // What is shown has been read by then: an address is only for reading it.
  while (made.size > MOST) { const [first, old] = made.entries().next().value!; made.delete(first); void old.then((u) => URL.revokeObjectURL(u), () => undefined); }
  return now;
}
type Made = [data: Uint8ClampedArray<ArrayBuffer>, size: number, quality: number];
const SIZE = 2048;
async function faceSkin([skin, freckles, man, hair]: string[], url: (file: string) => string): Promise<Made> {
  const [blood, marks, dark] = await Promise.all(['face-blood', 'face-marks', 'face-dark'].map((f) => pixels(url(f), SIZE)));
  const s = Number(skin), tone = along(SKINS, s), lip = along(LIPS, s), sun = Number(freckles), shave = man === '1' ? 0.2 : 0.02, out = new Uint8ClampedArray(SIZE * SIZE * 4), hex = hair && hair !== '0' ? [0, 2, 4].map((k) => light(parseInt(hair.slice(k, k + 2), 16) / 255)) : null;
  for (let p = 0; p < out.length; p += 4) {
    for (let k = 0; k < 3; k++) {
      const t = tone[k]!; let c = t;
      const to = (v: number, part: number) => { c += (v - c) * part; };
      to(t * [1, 0.74, 0.68][k]!, (blood![p]! / 255) * 0.9); to(t * [0.9, 0.78, 0.74][k]!, (blood![p + 2]! / 255) * 0.9); to(t * [1, 0.74, 0.68][k]!, (blood![p + 1]! / 255) * 0.7);
      to(t * [0.66, 0.55, 0.62][k]!, (dark![p]! / 255) * 0.36); to(t * [0.55, 0.56, 0.62][k]!, (dark![p + 1]! / 255) * shave);
      to(t * [0.6, 0.42, 0.34][k]!, (marks![p + 1]! / 255) * sun); to(t * [0.4, 0.27, 0.22][k]!, (marks![p + 2]! / 255) * 0.7); to(lip[k]! * (1 - 0.2 * (blood![p + 2]! / 127)), (marks![p]! / 255) * 0.85);
      // Under the hair it shows through; inside, where no light gets, it is dark.
      const d = dark![p + 2]! / 255, scalp = Math.min(1, d / 0.5) * (d < 0.75 ? 1 : 0); if (hex) to(hex[k]! * 1.6 + t * 0.18, scalp * 0.6);
      if (d > 0.6) to([0.02, 0.006, 0.005][k]!, Math.min(1, (d - 0.6) / 0.3));
      out[p + k] = SHOWN[Math.min(4096, Math.round(c * 4096))]!;
    }
    out[p + 3] = 255;
  }
  return [out, SIZE, 0.95];
}
async function bumpsAt(old: number, url: (file: string) => string): Promise<Made> {
  const [a, b] = await Promise.all(['face-bumps', 'face-bumps-old'].map((f) => pixels(url(f), SIZE))), out = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let p = 0; p < out.length; p++) out[p] = a![p]! + (b![p]! - a![p]!) * old;
  return [out, SIZE, 0.95];
}
/** The body's own skin in the face's color: as light on the whole where the neck is. */
async function bodySkin(skin: number, of: string, url: (file: string) => string): Promise<Made> {
  const WIDE = 1024, d = await pixels(url(of), WIDE), tone = along(SKINS, skin), mean = [0, 0, 0], [x0, y0, x1, y1] = NECK, out = new Uint8ClampedArray(d.length);
  let n = 0;
  for (let y = Math.round(y0 * WIDE); y < y1 * WIDE; y += 3) for (let x = Math.round(x0 * WIDE); x < x1 * WIDE; x += 3) { for (let k = 0; k < 3; k++) mean[k]! += LIGHT[d[(y * WIDE + x) * 4 + k]!]!; n++; }
  const change = [0, 1, 2].map((k) => { const by = (tone[k]! * [0.985, 0.93, 0.91][k]!) / (mean[k]! / n); return Uint8ClampedArray.from({ length: 256 }, (_, i) => Math.round(shown(Math.min(1, LIGHT[i]! * by)) * 255)); });
  for (let p = 0; p < d.length; p += 4) { out[p] = change[0]![d[p]!]!; out[p + 1] = change[1]![d[p + 1]!]!; out[p + 2] = change[2]![d[p + 2]!]!; out[p + 3] = 255; }
  return [out, WIDE, 0.92];
}
/** Where the neck is on the body's picture: left, top, right, bottom. */
const NECK = [0.3, 0.14, 0.46, 0.25] as const;
