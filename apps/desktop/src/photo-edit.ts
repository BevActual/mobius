/**
 * A photo's edits are kept beside it, as `<photo>.edits.json`, never in the photo itself:
 *
 *     { "version": 1, "adjustments": [
 *         { "id": "a1", "name": "Warm the hills", "exposure": 0, "contrast": 0, "saturation": 10, "warmth": 25,
 *           "area": { "kind": "below", "at": 0.55, "soft": 0.1 } } ] }
 *
 * Adjustments apply in order, each to its area of the picture: all of it, the part below or above a line across it
 * (`at` from 0 at the top to 1 at the bottom, `soft` how gradually it fades in), or inside an ellipse. Each amount
 * runs from -100 to 100, 0 changing nothing; `hidden` turns one off without losing it. The photo is never changed:
 * Export writes a new file.
 *
 * Optional `geometry` turns, flips, straightens and crops the picture before the adjustments, as Photos' Crop does:
 *
 *     "geometry": { "turns": 1, "flip": false, "straighten": -2.5, "crop": { "x": 0.1, "y": 0, "w": 0.8, "h": 1 } }
 *
 * `turns` are quarter turns to the left, `straighten` is degrees (-45 to 45), and `crop` is the part kept, from 0 to 1
 * across and down the turned and straightened picture. Areas are measured on the cropped picture.
 *
 * Optional `lens` corrects the photo as it came, before the geometry (Lightroom's Lens Corrections and Transform):
 *
 *     "lens": { "distortion": 20, "vignette": 30, "midpoint": 50, "vertical": 15, "horizontal": 0 }
 *
 * A `brush` area is painted, as Lightroom's Brush mask is: strokes, each a line of points (x, y pairs from 0 to 1
 * across and down the cropped picture) with its radius `r` (a share of the picture's longer side), its softness
 * `soft` (0 a hard edge, 1 fading from the middle), its `amount` (how much of the adjustment it lets through) and
 * `erase` when it takes away what earlier strokes painted:
 *
 *     "area": { "kind": "brush", "strokes": [{ "r": 0.04, "soft": 0.5, "amount": 1, "points": [0.2, 0.3, 0.25, 0.32] }] }
 *
 * A `subject` or `sky` area is found in the picture, as Lightroom's Select Subject and Select Sky are: the subject by a
 * small model on this computer, the sky from the picture's colours. What was found is kept as a grid of `w` × `h`
 * values (0 to 255, row by row, in base64) over the cropped picture, at most 128 on its long side, smoothed between:
 *
 *     "area": { "kind": "subject", "w": 128, "h": 85, "mask": "AAAA…" }
 *
 * Any area but all of the photo may be `invert`ed, to apply everywhere else (the background, say, or the land).
 *
 * Optional `retouch` cleans up spots (dust, blemishes) first, before the geometry, as Photos' Retouch and Lightroom's
 * Heal do: each spot is filled from a patch nearby, its colour matched to what is around the spot.
 *
 *     "retouch": [{ "x": 0.25, "y": 0.23, "r": 0.012, "sx": 0.28, "sy": 0.23 }]
 *
 * `x`, `y` (the spot) and `sx`, `sy` (the patch it is filled from) run from 0 to 1 across and down the photo as it
 * came; `r` is the spot's radius as a share of the photo's longer side. Turning or cropping later leaves them on the
 * same place in the picture.
 *
 * Optional `images` are other pictures placed over the photo, after the adjustments, first drawn first, as layers are
 * in Pixelmator and Affinity Photo:
 *
 *     "images": [{ "id": "i1", "name": "Logo", "file": "logo.png", "x": 0.85, "y": 0.9, "w": 0.2, "turn": 0,
 *                  "opacity": 0.8, "blend": "screen" }]
 *
 * `file` is another picture in the same album, never changed; `x`, `y` are its middle across and down the cropped
 * picture (0 to 1), `w` its width as a share of the picture's width (its height follows its own shape), `turn` degrees
 * clockwise, `opacity` 0 to 1, and `blend` how it mixes with what is under it.
 *
 * Optional `rating` (1 to 5 stars), `flag` ("pick" or "reject") and `label` (red, yellow, green, blue or purple) mark
 * the photo in its album, as Lightroom's Library does, and optional `keywords` (words or short phrases, in the order they were added) say what is in it, as Lightroom's
 * Keywording panel does. They are not edits: they never change the picture, and Revert leaves them.
 */
export type AreaKind = 'all' | 'below' | 'above' | 'ellipse' | 'brush' | 'subject' | 'sky';
/** What was found for a subject or sky area: `w` × `h` values from 0 (none) to 255 (all), row by row. */
export interface MaskGrid { w: number; h: number; data: Uint8Array }
/** The longest side of a kept grid. */
export const GRID_SIDE = 128;
/** Areas found in the picture rather than placed or painted. */
export const isFound = (kind: AreaKind): kind is 'subject' | 'sky' => kind === 'subject' || kind === 'sky';
export interface Stroke { r: number; soft: number; amount: number; erase?: true; points: number[] }
export interface Area { kind: AreaKind; at: number; soft: number; cx: number; cy: number; rx: number; ry: number; strokes: Stroke[]; grid: MaskGrid | null; invert: boolean }
/** The most strokes one brush area keeps, and points one stroke keeps. */
export const MAX_STROKES = 200;
export const MAX_POINTS = 2000;
/** The colour mixer's bands, as Lightroom's Color Mixer names them, each with the hue (degrees) at its middle. */
export const BANDS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'] as const;
export type Band = (typeof BANDS)[number];
export const BAND_NAMES: Record<Band, string> = { red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', aqua: 'Aqua', blue: 'Blue', purple: 'Purple', magenta: 'Magenta' };
const BAND_HUES: Record<Band, number> = { red: 0, orange: 30, yellow: 60, green: 120, aqua: 180, blue: 225, purple: 270, magenta: 300 };
/** One band's shift: hue (degrees, as a share of ±30), saturation and brightness, each -100 to 100. */
export interface BandShift { h: number; s: number; l: number }
/** The colour mixer: only the bands that move. */
export type Mix = Partial<Record<Band, BandShift>>;
/** A tone curve's channels: all three together, or one. */
export const CHANNELS = ['rgb', 'r', 'g', 'b'] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_NAMES: Record<Channel, string> = { rgb: 'RGB', r: 'Red', g: 'Green', b: 'Blue' };
/** A curve's points, [in, out] from 0 to 1, by `in`; the ends included. */
export type CurvePoints = [number, number][];
/** The tone curve (Lightroom's Point Curve): only the channels that bend. */
export type Curve = Partial<Record<Channel, CurvePoints>>;
/** The most points one channel keeps, its ends included. */
export const MAX_CURVE_POINTS = 16;
export interface Adjustment { id: string; name: string; exposure: number; highlights: number; shadows: number; contrast: number; saturation: number; warmth: number; tint: number; vignette: number; texture: number; clarity: number; dehaze: number; sharpen: number; noise: number; colorNoise: number; grain: number; hidden: boolean; area: Area; mix?: Mix; curve?: Curve; grade?: Grade }
export interface Crop { x: number; y: number; w: number; h: number }
export interface Geometry { turns: 0 | 1 | 2 | 3; flip: boolean; straighten: number; crop: Crop }
/**
 * Lens corrections and transform (Lightroom's Lens Corrections and Transform panels), on the whole photo as it came,
 * before it is turned and cropped: `distortion` straightens lines a lens bowed (positive for barrel, negative for
 * pincushion), `vignette` brightens (positive) or darkens the corners a lens left dark, from `midpoint` outwards (0, near
 * the middle, to 100), and `vertical` and `horizontal` straighten lines that lean because the camera was tilted (a
 * building's sides). Each from -100 to 100 (midpoint 0 to 100, 50 when left out). The picture is enlarged just enough
 * that no empty edge shows.
 */
export interface Lens { distortion: number; vignette: number; midpoint: number; vertical: number; horizontal: number }
export const LENS_SLIDERS: readonly { key: keyof Lens; name: string; min: number; max: number }[] = [
  { key: 'distortion', name: 'Distortion', min: -100, max: 100 },
  { key: 'vignette', name: 'Vignetting', min: -100, max: 100 },
  { key: 'midpoint', name: 'Midpoint', min: 0, max: 100 },
  { key: 'vertical', name: 'Vertical', min: -100, max: 100 },
  { key: 'horizontal', name: 'Horizontal', min: -100, max: 100 },
];
export const plainLens = (): Lens => ({ distortion: 0, vignette: 0, midpoint: 50, vertical: 0, horizontal: 0 });
/** Whether lens corrections change nothing (the midpoint alone changes nothing without vignetting). */
export const isPlainLens = (l: Lens | undefined): boolean => !l || (l.distortion === 0 && l.vignette === 0 && l.vertical === 0 && l.horizontal === 0);
/** Lens corrections from a file, or undefined when they change nothing. */
export function parseLens(v: unknown): Lens | undefined {
  const o = obj(v);
  const l: Lens = { distortion: num(o.distortion, 0, -100, 100), vignette: num(o.vignette, 0, -100, 100), midpoint: num(o.midpoint, 50, 0, 100), vertical: num(o.vertical, 0, -100, 100), horizontal: num(o.horizontal, 0, -100, 100) };
  return isPlainLens(l) ? undefined : l;
}
/** How far each slider at 100 goes: the distortion term (of the radius to the corner, squared) and the tilt. */
const DISTORT_MAX = 0.25, TILT_MAX = 0.4;
/**
 * Where each pixel of the corrected picture (`w` × `h`) comes from on the photo, in pixels: the tilt undone first
 * (a true perspective change, so straight lines stay straight), then the lens's bowing; scaled by the least that keeps
 * every edge pixel on the photo.
 */
export function lensMap(l: Lens, w: number, h: number): (x: number, y: number) => [number, number] {
  const k = (-l.distortion / 100) * DISTORT_MAX, tv = (l.vertical / 100) * TILT_MAX, th = (l.horizontal / 100) * TILT_MAX;
  const hw = w / 2, hh = h / 2, diag = Math.hypot(hw, hh);
  // From -1..1 across and down the corrected picture, at zoom `z`, to -1..1 on the photo.
  const at = (u: number, v: number, z: number): [number, number] => {
    u *= z; v *= z;
    const d = 1 - tv * v - th * u;
    let x = u / d, y = v / d;
    const r2 = ((x * hw) ** 2 + (y * hh) ** 2) / (diag * diag);
    x *= 1 + k * r2; y *= 1 + k * r2;
    return [x, y];
  };
  // The largest zoom that keeps the picture's edge on the photo.
  const fits = (z: number) => {
    for (let i = 0; i <= 32; i++) {
      const t = -1 + i / 16;
      for (const [u, v] of [[t, -1], [t, 1], [-1, t], [1, t]] as const) { const [x, y] = at(u, v, z); if (Math.abs(x) > 1.0001 || Math.abs(y) > 1.0001) return false; }
    }
    return true;
  };
  let lo = 0.2, hi = 1;
  if (fits(1)) lo = 1; else for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  const z = lo;
  return (px, py) => { const [x, y] = at((px + 0.5) / hw - 1, (py + 0.5) / hh - 1, z); return [(x + 1) * hw - 0.5, (y + 1) * hh - 0.5]; };
}
/**
 * A place on the lens-corrected picture (shares of its width and height, 0 to 1) as a place on the photo as it came,
 * and back: retouch spots are kept on the photo (they are cleaned before the lens is corrected), but clicked and shown
 * on the corrected picture. `w` and `h` are the photo's size (only its shape matters).
 */
export function lensToPhoto(l: Lens | undefined, w: number, h: number, x: number, y: number): [number, number] {
  if (!l || (l.distortion === 0 && l.vertical === 0 && l.horizontal === 0)) return [x, y];
  const [px, py] = lensMap(l, w, h)(x * w - 0.5, y * h - 0.5);
  return [(px + 0.5) / w, (py + 0.5) / h];
}
export function photoToLens(l: Lens | undefined, w: number, h: number, x: number, y: number): [number, number] {
  if (!l || (l.distortion === 0 && l.vertical === 0 && l.horizontal === 0)) return [x, y];
  // The map is smooth and close to a zoom, so stepping by what is still off finds where it came from.
  let u = x, v = y;
  for (let i = 0; i < 40; i++) {
    const [px, py] = lensToPhoto(l, w, h, u, v);
    const dx = x - px, dy = y - py;
    u += dx; v += dy;
    if (Math.abs(dx) + Math.abs(dy) < 1e-7) break;
  }
  return [u, v];
}
/** The vignetting correction's gain at `r`, the distance from the middle over that to a corner (0 to 1). */
export function lensGain(l: Lens, r: number): number {
  if (l.vignette === 0) return 1;
  const start = (l.midpoint / 100) * 0.9;
  const t = clamp((r - start) / Math.max(0.05, 1 - start), 0, 1);
  return Math.max(0, 1 + (l.vignette / 100) * t * t * (3 - 2 * t));
}
/** RGBA pixels (`w` × `h`) with the lens corrections made, sampled smoothly; the alpha stays as it was. */
export function correctLens(src: Uint8ClampedArray, w: number, h: number, l: Lens): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const geometric = l.distortion !== 0 || l.vertical !== 0 || l.horizontal !== 0;
  const map = geometric ? lensMap(l, w, h) : null;
  const hw = w / 2, hh = h / 2, diag = Math.hypot(hw, hh);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const gain = lensGain(l, Math.hypot(x + 0.5 - hw, y + 0.5 - hh) / diag);
      if (!map) { out[o] = src[o]! * gain; out[o + 1] = src[o + 1]! * gain; out[o + 2] = src[o + 2]! * gain; out[o + 3] = src[o + 3]!; continue; }
      const [sx, sy] = map(x, y);
      const fx = clamp(sx, 0, w - 1), fy = clamp(sy, 0, h - 1);
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
      const ax = fx - x0, ay = fy - y0;
      const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4;
      for (let ch = 0; ch < 4; ch++) {
        const top = src[a + ch]! + (src[b + ch]! - src[a + ch]!) * ax, bottom = src[c + ch]! + (src[d + ch]! - src[c + ch]!) * ax;
        const v = top + (bottom - top) * ay;
        out[o + ch] = ch === 3 ? v : v * gain;
      }
    }
  }
  return out;
}
export interface Spot { x: number; y: number; r: number; sx: number; sy: number }
export const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'darken', 'lighten', 'color', 'luminosity'] as const;
export type Blend = (typeof BLENDS)[number];
export const BLEND_NAMES: Record<Blend, string> = { normal: 'Normal', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', 'soft-light': 'Soft light', darken: 'Darken', lighten: 'Lighten', color: 'Color', luminosity: 'Luminosity' };
export interface Placed { id: string; name: string; file: string; x: number; y: number; w: number; turn: number; opacity: number; blend: Blend; hidden: boolean }
/** The most pictures one photo has placed over it. */
export const MAX_IMAGES = 20;
export type Flag = 'pick' | 'reject';
/** A colour label (Lightroom's): a quick mark of the person's own meaning, such as "to print" or "for the client". */
export type Label = 'red' | 'yellow' | 'green' | 'blue' | 'purple';
export const LABELS: readonly { id: Label; name: string; key?: string }[] = [
  { id: 'red', name: 'Red', key: '6' }, { id: 'yellow', name: 'Yellow', key: '7' }, { id: 'green', name: 'Green', key: '8' }, { id: 'blue', name: 'Blue', key: '9' }, { id: 'purple', name: 'Purple' },
];
export const isLabel = (v: unknown): v is Label => LABELS.some((l) => l.id === v);
export interface PhotoEdits { version: 1; adjustments: Adjustment[]; geometry?: Geometry; lens?: Lens; retouch?: Spot[]; images?: Placed[]; rating?: number; flag?: Flag; label?: Label; keywords?: string[]; people?: Face[]; snapshots?: Snapshot[]; made?: Made }
/** What a picture Mobius made was made from: the words, the model and its service, and what it cost (US dollars) when the service said. */
export interface Made { words: string; model: string; service: string; shape?: string; cost?: number }
function parseMade(v: unknown): Made | undefined {
  const o = obj(v), text = (x: unknown, most: number) => (typeof x === 'string' ? x.slice(0, most) : '');
  if (!text(o.words, 4000)) return undefined;
  return { words: text(o.words, 4000), model: text(o.model, 200), service: text(o.service, 80), ...(typeof o.shape === 'string' ? { shape: text(o.shape, 20) } : {}), ...(typeof o.cost === 'number' && Number.isFinite(o.cost) ? { cost: o.cost } : {}) };
}
/**
 * A snapshot (Lightroom's Snapshots): the photo's look kept under a name, to come back to. `look` holds only what
 * changes the picture (adjustments, crop, spots and placed pictures), never the marks or other snapshots; `at` is when
 * it was taken (ms).
 */
export interface Snapshot { name: string; at: number; look: PhotoEdits }
/** The most snapshots a photo keeps. */
export const MAX_SNAPSHOTS = 20;
/** What of the edits changes the picture: the part a snapshot keeps. */
export function pictureOf(e: PhotoEdits): PhotoEdits {
  return { version: 1, adjustments: e.adjustments, ...(e.geometry ? { geometry: e.geometry } : {}), ...(e.lens ? { lens: e.lens } : {}), ...(e.retouch?.length ? { retouch: e.retouch } : {}), ...(e.images?.length ? { images: e.images } : {}) };
}
/** Whether two edits look the same (their pictures' parts, as written). */
export const sameLook = (a: PhotoEdits, b: PhotoEdits): boolean => writeEdits(pictureOf(a)) === writeEdits(pictureOf(b));
/** "Snapshot 2", or `name` with a number when a snapshot already has it. */
function freshSnapshotName(name: string, taken: readonly Snapshot[]): string {
  const base = cleanName(name) || `Snapshot ${taken.length + 1}`;
  let chosen = base;
  for (let n = 2; taken.some((t) => t.name.toLowerCase() === chosen.toLowerCase()); n++) chosen = `${base} ${n}`;
  return chosen;
}
/** The edits with a snapshot of their look added (named `name`, or "Snapshot N"); unchanged when there are already 20. */
export function takeSnapshot(e: PhotoEdits, name: string, at: number): PhotoEdits {
  const list = e.snapshots ?? [];
  if (list.length >= MAX_SNAPSHOTS) return e;
  return { ...e, snapshots: [...list, { name: freshSnapshotName(name, list), at, look: structuredClone(pictureOf(e)) }] };
}
/** The edits with snapshot `s`'s look in place of theirs; the marks and the snapshots stay. */
export function withSnapshot(e: PhotoEdits, s: Snapshot): PhotoEdits {
  const { geometry: _g, lens: _l, retouch: _r, images: _i, ...rest } = e;
  return { ...rest, ...structuredClone(pictureOf(s.look)) };
}
/** The edits with snapshot `i` renamed (a name taken gets a number) or, with `name` null, removed. */
export function changeSnapshot(e: PhotoEdits, i: number, name: string | null): PhotoEdits {
  const list = e.snapshots ?? [];
  if (!list[i]) return e;
  if (name === null) {
    const { snapshots: _s, ...rest } = e;
    const left = list.filter((_, j) => j !== i);
    return left.length ? { ...rest, snapshots: left } : rest;
  }
  const others = list.filter((_, j) => j !== i);
  return { ...e, snapshots: list.map((s, j) => (j === i ? { ...s, name: freshSnapshotName(name || s.name, others) } : s)) };
}
/**
 * A face in the photo (Photo's People): its box on the photo as it came (left, top, width, height, each 0 to 1, before
 * any crop or turn) and who it is (empty until named). `people` set, even empty, means the photo was looked at.
 */
export interface Face { name: string; x: number; y: number; w: number; h: number }
/** What marks a photo in its album without changing it: stars, a flag and keywords. */
export interface Marks { rating?: number; flag?: Flag | null; label?: Label | null; keywords?: readonly string[]; people?: readonly Face[] | null }
/** The edits with the photo's stars, flag or keywords set (0 stars, a null flag or no keywords takes them off). */
export function withMarks(e: PhotoEdits, marks: Marks): PhotoEdits {
  const { rating: _r, flag: _f, label: _l, keywords: _k, people: _p, ...rest } = e;
  const label = marks.label === undefined ? e.label : marks.label ?? undefined;
  const rating = marks.rating === undefined ? e.rating : Math.round(clamp(marks.rating, 0, 5));
  const flag = marks.flag === undefined ? e.flag : marks.flag ?? undefined;
  const keywords = marks.keywords === undefined ? e.keywords : readKeywords(marks.keywords);
  const people = marks.people === undefined ? e.people : marks.people === null ? undefined : readPeople(marks.people);
  return { ...rest, ...(rating ? { rating } : {}), ...(flag ? { flag } : {}), ...(label ? { label } : {}), ...(keywords?.length ? { keywords } : {}), ...(people ? { people } : {}) };
}

/** The names of the people in some faces, each once whatever its case, in order. */
export function namesIn(faces: readonly Face[]): string[] {
  const seen = new Set<string>();
  return faces.map((f) => f.name).filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()));
}
/** The most faces a photo keeps, and the longest name. */
export const MAX_FACES = 100;
export const MAX_NAME = 60;
/** A name as typed, kept: spaces trimmed and joined, at most 60 characters. */
export const cleanName = (n: string): string => n.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim();
/** Faces from a file: each box inside the photo and not empty, names cleaned, at most 100. */
export function readPeople(v: unknown): Face[] {
  if (!Array.isArray(v)) return [];
  const out: Face[] = [];
  for (const f of v.slice(0, MAX_FACES)) {
    const o = obj(f);
    const x = num(o.x, -1, 0, 1), y = num(o.y, -1, 0, 1), w = num(o.w, 0, 0, 1), h = num(o.h, 0, 0, 1);
    if (x < 0 || y < 0 || w <= 0 || h <= 0) continue;
    const r3 = (n: number) => Math.round(n * 1000) / 1000;
    out.push({ name: typeof o.name === 'string' ? cleanName(o.name) : '', x, y, w: r3(Math.min(w, 1 - x)), h: r3(Math.min(h, 1 - y)) });
  }
  return out;
}
/** The faces found again, keeping each name where a new box is mostly over a named one. */
export function mergeFaces(had: readonly Face[], found: readonly Omit<Face, 'name'>[]): Face[] {
  const overlap = (a: Omit<Face, 'name'>, b: Omit<Face, 'name'>) => {
    const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    return (w * h) / Math.max(1e-9, a.w * a.h + b.w * b.h - w * h);
  };
  return readPeople(found.map((f) => ({ ...f, name: had.filter((n) => n.name).sort((a, b) => overlap(f, b) - overlap(f, a)).find((n) => overlap(f, n) > 0.4)?.name ?? '' })));
}

/** The most keywords a photo keeps, and the longest one. */
export const MAX_KEYWORDS = 50;
export const MAX_KEYWORD_LENGTH = 40;
/** A keyword as typed, kept: spaces trimmed and joined, at most 40 characters; empty when nothing is left. */
export const cleanKeyword = (k: string): string => k.replace(/\s+/g, ' ').trim().slice(0, MAX_KEYWORD_LENGTH).trim();
/** Keywords from a file or typed: each cleaned, the same word only once (whatever its case), at most 50. */
export function readKeywords(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of v) {
    const k = typeof x === 'string' ? cleanKeyword(x) : '';
    if (!k || seen.has(k.toLowerCase())) continue;
    seen.add(k.toLowerCase());
    out.push(k);
    if (out.length >= MAX_KEYWORDS) break;
  }
  return out;
}
/** Words typed into the keyword box, split at commas as Lightroom's is. */
export const typedKeywords = (text: string): string[] => readKeywords(text.split(','));
/** Whether `file` names a picture beside the photo in its album: a plain file name. */
export const placeableFile = (file: string): boolean => /^(\.layers\/)?[^/\\.][^/\\]*\.(jpe?g|png|webp|gif)$/i.test(file);
/** A placed picture's width and height in pixels on a `width` × `height` picture, from its own `iw` × `ih`. */
export function placedSize(p: Placed, width: number, height: number, iw: number, ih: number): [number, number] {
  const w = p.w * width;
  return [w, iw > 0 ? (w * ih) / iw : w];
}
export function newPlaced(id: string, file: string): Placed {
  return { id, name: file.replace(/\.[^.]+$/, '').slice(0, 80) || 'Picture', file, x: 0.5, y: 0.5, w: 0.4, turn: 0, opacity: 1, blend: 'normal', hidden: false };
}
/** The most spots one photo keeps. */
export const MAX_SPOTS = 200;

export const AMOUNTS = ['exposure', 'highlights', 'shadows', 'contrast', 'saturation', 'warmth', 'tint', 'texture', 'clarity', 'dehaze', 'sharpen', 'noise', 'colorNoise', 'vignette', 'grain'] as const;
/** Amounts that only go one way, 0 to 100: there is no taking grain away, or sharpening less than none. */
export const ONE_WAY: ReadonlySet<string> = new Set(['grain', 'sharpen', 'noise', 'colorNoise']);
export type Amount = (typeof AMOUNTS)[number];
export const AMOUNT_NAMES: Record<Amount, string> = { exposure: 'Exposure', highlights: 'Highlights', shadows: 'Shadows', contrast: 'Contrast', saturation: 'Saturation', warmth: 'Warmth', tint: 'Tint', texture: 'Texture', clarity: 'Clarity', dehaze: 'Dehaze', sharpen: 'Sharpen', noise: 'Noise', colorNoise: 'Color noise', vignette: 'Vignette', grain: 'Grain' };
/** The sliders in groups, as Photos shows them. */
export const AMOUNT_GROUPS: readonly { name: string; amounts: readonly Amount[] }[] = [
  { name: 'Light', amounts: ['exposure', 'highlights', 'shadows', 'contrast'] },
  { name: 'Color', amounts: ['saturation', 'warmth', 'tint'] },
  { name: 'Detail', amounts: ['texture', 'clarity', 'dehaze', 'sharpen', 'noise', 'colorNoise'] },
  { name: 'Effects', amounts: ['vignette', 'grain'] },
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(Math.round(v * 1000) / 1000, lo, hi) : fallback);
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export const wholeArea = (): Area => ({ kind: 'all', at: 0.5, soft: 0.1, cx: 0.5, cy: 0.5, rx: 0.3, ry: 0.3, strokes: [], grid: null, invert: false });

function parseStrokes(v: unknown): Stroke[] {
  return (Array.isArray(v) ? v : []).slice(0, MAX_STROKES).flatMap((s): Stroke[] => {
    const o = obj(s);
    const raw = Array.isArray(o.points) ? (o.points as unknown[]).slice(0, MAX_POINTS * 2) : [];
    const points: number[] = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      if (typeof raw[i] !== 'number' || typeof raw[i + 1] !== 'number') continue;
      points.push(num(raw[i], 0, -0.5, 1.5), num(raw[i + 1], 0, -0.5, 1.5));
    }
    if (points.length === 0) return [];
    return [{ r: num(o.r, 0.04, 0.002, 0.5), soft: num(o.soft, 0.5, 0, 1), amount: num(o.amount, 1, 0, 1), ...(o.erase === true ? { erase: true as const } : {}), points }];
  });
}
/** A mixer read from the edits file: known bands only, amounts clamped, bands that do nothing left out. */
export function parseMix(v: unknown): Mix | undefined {
  const o = obj(v);
  const out: Mix = {};
  for (const b of BANDS) {
    const x = obj(o[b]);
    const shift = { h: num(x.h, 0, -100, 100), s: num(x.s, 0, -100, 100), l: num(x.l, 0, -100, 100) };
    if (shift.h || shift.s || shift.l) out[b] = shift;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
/** Colour grading's three ranges of brightness, as Lightroom's Color Grading wheels are. */
export const ZONES = ['shadows', 'midtones', 'highlights'] as const;
export type Zone = (typeof ZONES)[number];
export const ZONE_NAMES: Record<Zone, string> = { shadows: 'Shadows', midtones: 'Midtones', highlights: 'Highlights' };
/** One range's colour: its hue (degrees, 0 red, 120 green, 240 blue) and how strongly it is tinted (0 to 100). */
export interface ZoneTint { h: number; s: number }
/** Colour grading: a tint for each range that has one, `balance` (-100 to 100, toward the shadows or the highlights:
 *  where the ranges meet) and `blend` (0 to 100, how much they overlap; 50 when left out). */
export interface Grade { shadows?: ZoneTint; midtones?: ZoneTint; highlights?: ZoneTint; balance?: number; blend?: number }

/** Grading read from the edits file: ranges with no strength left out, and nothing at all when it changes nothing. */
export function parseGrade(v: unknown): Grade | undefined {
  const o = obj(v);
  const out: Grade = {};
  for (const z of ZONES) {
    const x = obj(o[z]);
    const t = { h: Math.round(((num(x.h, 0, -1e6, 1e6) % 360) + 360) % 360), s: num(x.s, 0, 0, 100) };
    if (t.s > 0) out[z] = t;
  }
  if (!ZONES.some((z) => out[z])) return undefined;
  const balance = num(o.balance, 0, -100, 100), blend = num(o.blend, 50, 0, 100);
  if (balance !== 0) out.balance = balance;
  if (blend !== 50) out.blend = blend;
  return out;
}

/** How much of each range a brightness (0 to 1) is in, each 0 to 1. */
export function zoneWeights(y: number, grade: Grade): Record<Zone, number> {
  // Balance moves where the ranges meet; blend widens how far each reaches into the next.
  const p = clamp(0.5 - (grade.balance ?? 0) / 250, 0.1, 0.9);
  const reach = 0.15 + 0.35 * ((grade.blend ?? 50) / 100);
  const shadows = 1 - smooth(Math.max(0, p - reach * 1.5), p + reach, y);
  const highlights = smooth(p - reach, Math.min(1, p + reach * 1.5), y);
  const midtones = Math.max(0, 1 - ((y - p) / (reach + 0.25)) ** 2);
  return { shadows, midtones, highlights };
}

/** A pure colour's offset from grey at the same brightness, for hue `h` degrees: about -1 to 1 in each colour. */
export function hueOffset(h: number): [number, number, number] {
  const f = (n: number) => { const k = (n + h / 30) % 12; return 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  const c = [f(0), f(8), f(4)];
  const l = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  return [c[0]! - l, c[1]! - l, c[2]! - l];
}

/** One pixel (0 to 255 each) tinted by colour grading: each range adds its colour, keeping the pixel's brightness. */
export function gradePixel(r: number, g: number, b: number, grade: Grade): [number, number, number] {
  const y = clamp((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, 0, 1);
  const w = zoneWeights(y, grade);
  let dr = 0, dg = 0, db = 0;
  for (const z of ZONES) {
    const t = grade[z];
    if (!t || w[z] <= 0) continue;
    const [or, og, ob] = hueOffset(t.h);
    const k = (t.s / 100) * w[z] * 90;
    dr += or * k; dg += og * k; db += ob * k;
  }
  return [r + dr, g + dg, b + db];
}

/** A straight curve, which changes nothing. */
export const straightCurve = (): CurvePoints => [[0, 0], [1, 1]];
const isStraight = (p: CurvePoints) => p.every(([x, y]) => Math.abs(x - y) < 1e-6);
/** One channel's points read from the edits: pairs from 0 to 1, by `in`, each `in` once, the ends kept; null if they
 *  are not a curve or are straight. */
export function parsePoints(v: unknown): CurvePoints | null {
  if (!Array.isArray(v)) return null;
  const pts = v.flatMap((p): CurvePoints => (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number' && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [[num(p[0], 0, 0, 1), num(p[1], 0, 0, 1)]] : []));
  pts.sort((a, b) => a[0] - b[0]);
  const out: CurvePoints = [];
  for (const p of pts) if (!out.length || p[0] - out[out.length - 1]![0] > 0.005) out.push(p);
  if (out.length < 2 || out.length > MAX_CURVE_POINTS || isStraight(out)) return null;
  return out;
}
export function parseCurve(v: unknown): Curve | undefined {
  const o = obj(v);
  const out: Curve = {};
  for (const c of CHANNELS) { const p = parsePoints(o[c]); if (p) out[c] = p; }
  return Object.keys(out).length > 0 ? out : undefined;
}
/** The adjustment with one channel of its curve set (a straight one is left out). */
export function withCurve(a: Adjustment, channel: Channel, points: CurvePoints): Adjustment {
  const { curve: _old, ...rest } = a;
  const curve = parseCurve({ ...a.curve, [channel]: points });
  return curve ? { ...rest, curve } : rest;
}
/** Where a curve through `points` is at `x` (0 to 1): smooth, and never turning back between two points (monotone
 *  cubic, Fritsch and Carlson), flat beyond its ends. */
export function curveAt(points: CurvePoints, x: number): number {
  const n = points.length;
  if (x <= points[0]![0]) return points[0]![1];
  if (x >= points[n - 1]![0]) return points[n - 1]![1];
  const d: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((points[i + 1]![1] - points[i]![1]) / (points[i + 1]![0] - points[i]![0]));
  m.push(d[0]!);
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2);
  m.push(d[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i]! / d[i]!, b = m[i + 1]! / d[i]!, h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]!; m[i + 1] = t * b * d[i]!; }
  }
  let k = 0;
  while (x > points[k + 1]![0]) k++;
  const [x0, y0] = points[k]!, [x1, y1] = points[k + 1]!;
  const w = x1 - x0, t = (x - x0) / w, t2 = t * t, t3 = t2 * t;
  return clamp((2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * w * m[k]! + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * w * m[k + 1]!, 0, 1);
}
/** A curve as a table from 0 to 255, made once for each curve. */
const TABLES = new WeakMap<CurvePoints, Float32Array>();
function tableOf(points: CurvePoints): Float32Array {
  let t = TABLES.get(points);
  if (!t) { t = new Float32Array(256); for (let i = 0; i < 256; i++) t[i] = curveAt(points, i / 255) * 255; TABLES.set(points, t); }
  return t;
}
/** One pixel through a tone curve: the RGB curve, then each colour's own. */
export function curvePixel(r: number, g: number, b: number, curve: Curve): [number, number, number] {
  const at = (t: Float32Array, v: number) => { const x = clamp(v, 0, 255), i = Math.floor(x), f = x - i; return i >= 255 ? t[255]! : t[i]! + (t[i + 1]! - t[i]!) * f; };
  if (curve.rgb) { const t = tableOf(curve.rgb); r = at(t, r); g = at(t, g); b = at(t, b); }
  if (curve.r) r = at(tableOf(curve.r), r);
  if (curve.g) g = at(tableOf(curve.g), g);
  if (curve.b) b = at(tableOf(curve.b), b);
  return [r, g, b];
}
/** Whether an adjustment changes anything: an amount, a band of its colour mixer, or its curve. */
export const adjusts = (a: Adjustment): boolean => AMOUNTS.some((k) => a[k] !== 0) || !!a.mix || !!a.curve || !!a.grade;
/** The adjustment with one band of its mixer set (a band put back to 0 is left out). */
export function withBand(a: Adjustment, band: Band, shift: BandShift): Adjustment {
  const { mix: _old, ...rest } = a;
  const mix = parseMix({ ...a.mix, [band]: shift });
  return mix ? { ...rest, mix } : rest;
}
/** How much of each band a hue (degrees) belongs to: the two bands either side share it, nearer weighs more. */
export function bandWeights(hue: number): Map<Band, number> {
  const h = ((hue % 360) + 360) % 360;
  const out = new Map<Band, number>();
  for (let i = 0; i < BANDS.length; i++) {
    const a = BANDS[i]!, b = BANDS[(i + 1) % BANDS.length]!;
    const from = BAND_HUES[a], to = BAND_HUES[b] === 0 ? 360 : BAND_HUES[b];
    if (h >= from && h < to) {
      const t = (h - from) / (to - from);
      const k = t * t * (3 - 2 * t);
      if (1 - k > 0) out.set(a, 1 - k);
      if (k > 0) out.set(b, k);
      break;
    }
  }
  return out;
}
/** One pixel through a colour mixer: each band moves the hue, strength and brightness of its colours; greys stay. */
export function mixPixel(r: number, g: number, b: number, mix: Mix): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const chroma = max - min;
  if (chroma < 1) return [r, g, b];
  let hue: number;
  if (max === r) hue = 60 * (((g - b) / chroma) % 6);
  else if (max === g) hue = 60 * ((b - r) / chroma + 2);
  else hue = 60 * ((r - g) / chroma + 4);
  let dh = 0, ds = 0, dl = 0;
  for (const [band, w] of bandWeights(hue)) {
    const m = mix[band];
    if (!m) continue;
    dh += (m.h / 100) * 30 * w; ds += (m.s / 100) * w; dl += (m.l / 100) * w;
  }
  if (!dh && !ds && !dl) return [r, g, b];
  // In HSL: the shift reaches a colour by how strong it is, so near-greys barely move.
  const light = (max + min) / 510;
  const sat = chroma / 255 / (1 - Math.abs(2 * light - 1) || 1);
  const reach = Math.min(1, sat * 1.5);
  const h2 = hue + dh * reach;
  const s2 = clamp(sat * (1 + ds * reach), 0, 1);
  const l2 = clamp(light + dl * 0.5 * reach * (1 - Math.abs(2 * light - 1) * 0.5), 0, 1);
  const c2 = (1 - Math.abs(2 * l2 - 1)) * s2;
  const hp = (((h2 % 360) + 360) % 360) / 60;
  const x = c2 * (1 - Math.abs((hp % 2) - 1));
  const [r1, g1, b1] = hp < 1 ? [c2, x, 0] : hp < 2 ? [x, c2, 0] : hp < 3 ? [0, c2, x] : hp < 4 ? [0, x, c2] : hp < 5 ? [x, 0, c2] : [c2, 0, x];
  const m0 = l2 - c2 / 2;
  return [(r1 + m0) * 255, (g1 + m0) * 255, (b1 + m0) * 255];
}
export function blankAdjustment(id: string, name = 'Adjustment'): Adjustment {
  return { id, name, exposure: 0, highlights: 0, shadows: 0, contrast: 0, saturation: 0, warmth: 0, tint: 0, vignette: 0, texture: 0, clarity: 0, dehaze: 0, sharpen: 0, noise: 0, colorNoise: 0, grain: 0, hidden: false, area: wholeArea() };
}
export const FULL_CROP: Crop = { x: 0, y: 0, w: 1, h: 1 };
export const plainGeometry = (): Geometry => ({ turns: 0, flip: false, straighten: 0, crop: { ...FULL_CROP } });
export const isPlain = (g: Geometry | undefined): boolean =>
  !g || (g.turns === 0 && !g.flip && g.straighten === 0 && g.crop.x === 0 && g.crop.y === 0 && g.crop.w === 1 && g.crop.h === 1);

function parseGeometry(v: unknown): Geometry | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const g = obj(v), c = obj(g.crop);
  const turns = (((Math.round(num(g.turns, 0, -1000, 1000)) % 4) + 4) % 4) as Geometry['turns'];
  const x = num(c.x, 0, 0, 0.99), y = num(c.y, 0, 0, 0.99);
  const out: Geometry = { turns, flip: g.flip === true, straighten: num(g.straighten, 0, -45, 45), crop: { x, y, w: num(c.w, 1 - x, 0.01, 1 - x), h: num(c.h, 1 - y, 0.01, 1 - y) } };
  return isPlain(out) ? undefined : out;
}

export function parseEdits(text: string | null, depth = 0): PhotoEdits {
  let raw: unknown = {};
  try { raw = text ? JSON.parse(text) : {}; } catch { raw = {}; }
  const list = Array.isArray(obj(raw).adjustments) ? (obj(raw).adjustments as unknown[]) : [];
  const taken = new Set<string>();
  const adjustments = list.slice(0, 50).map((v, i): Adjustment => {
    const o = obj(v);
    let id = typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `a${i + 1}`;
    while (taken.has(id)) id = `${id}-${i}`;
    taken.add(id);
    const a = obj(o.area);
    const kind: AreaKind = a.kind === 'below' || a.kind === 'above' || a.kind === 'ellipse' || a.kind === 'brush' || a.kind === 'subject' || a.kind === 'sky' ? a.kind : 'all';
    return {
      id, name: typeof o.name === 'string' && o.name ? o.name.slice(0, 80) : 'Adjustment',
      exposure: num(o.exposure, 0, -100, 100), highlights: num(o.highlights, 0, -100, 100), shadows: num(o.shadows, 0, -100, 100), contrast: num(o.contrast, 0, -100, 100), saturation: num(o.saturation, 0, -100, 100), warmth: num(o.warmth, 0, -100, 100), tint: num(o.tint, 0, -100, 100), vignette: num(o.vignette, 0, -100, 100), texture: num(o.texture, 0, -100, 100), clarity: num(o.clarity, 0, -100, 100), dehaze: num(o.dehaze, 0, -100, 100), sharpen: num(o.sharpen, 0, 0, 100), noise: num(o.noise, 0, 0, 100), colorNoise: num(o.colorNoise, 0, 0, 100), grain: num(o.grain, 0, 0, 100),
      hidden: o.hidden === true,
      ...((m) => (m ? { mix: m } : {}))(parseMix(o.mix)),
      ...((c) => (c ? { curve: c } : {}))(parseCurve(o.curve)),
      ...((v) => (v ? { grade: v } : {}))(parseGrade(o.grade)),
      area: { kind, at: num(a.at, 0.5, 0, 1), soft: num(a.soft, 0.1, 0, 1), cx: num(a.cx, 0.5, 0, 1), cy: num(a.cy, 0.5, 0, 1), rx: num(a.rx, 0.3, 0.01, 2), ry: num(a.ry, 0.3, 0.01, 2), strokes: kind === 'brush' ? parseStrokes(a.strokes) : [], grid: isFound(kind) ? parseGrid(a) : null, invert: kind !== 'all' && a.invert === true },
    };
  });
  const geometry = parseGeometry(obj(raw).geometry);
  const lens = parseLens(obj(raw).lens);
  const spots = (Array.isArray(obj(raw).retouch) ? (obj(raw).retouch as unknown[]) : []).slice(0, MAX_SPOTS).flatMap((v): Spot[] => {
    const o = obj(v);
    if (typeof o.x !== 'number' || typeof o.y !== 'number') return [];
    const x = num(o.x, 0.5, 0, 1), y = num(o.y, 0.5, 0, 1);
    return [{ x, y, r: num(o.r, 0.02, 0.001, 0.25), sx: num(o.sx, x, 0, 1), sy: num(o.sy, y, 0, 1) }];
  });
  const images = (Array.isArray(obj(raw).images) ? (obj(raw).images as unknown[]) : []).slice(0, MAX_IMAGES).flatMap((v, i): Placed[] => {
    const o = obj(v);
    if (typeof o.file !== 'string' || !placeableFile(o.file)) return [];
    let id = typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `i${i + 1}`;
    while (taken.has(id)) id = `${id}-${i}`;
    taken.add(id);
    const blend = BLENDS.includes(o.blend as Blend) ? (o.blend as Blend) : 'normal';
    return [{ id, name: typeof o.name === 'string' && o.name ? o.name.slice(0, 80) : 'Picture', file: o.file, x: num(o.x, 0.5, -1, 2), y: num(o.y, 0.5, -1, 2), w: num(o.w, 0.4, 0.01, 4), turn: num(o.turn, 0, -180, 180), opacity: num(o.opacity, 1, 0, 1), blend, hidden: o.hidden === true }];
  });
  const r = obj(raw).rating;
  const rating = typeof r === 'number' && Number.isFinite(r) ? Math.round(clamp(r, 0, 5)) : 0;
  const f = obj(raw).flag;
  const flag: Flag | undefined = f === 'pick' || f === 'reject' ? f : undefined;
  const label = isLabel(obj(raw).label) ? (obj(raw).label as Label) : undefined;
  const keywords = readKeywords(obj(raw).keywords);
  const people = Array.isArray(obj(raw).people) ? readPeople(obj(raw).people) : undefined;
  const made = parseMade(obj(raw).made);
  // Each snapshot's look is read as edits are, with nothing in it but the look.
  const snapshots = depth > 0 || !Array.isArray(obj(raw).snapshots) ? [] : (obj(raw).snapshots as unknown[]).slice(0, MAX_SNAPSHOTS).flatMap((v, i): Snapshot[] => {
    const o = obj(v);
    if (!o.look || typeof o.look !== 'object') return [];
    const at = typeof o.at === 'number' && Number.isFinite(o.at) ? o.at : 0;
    return [{ name: typeof o.name === 'string' && cleanName(o.name) ? cleanName(o.name) : `Snapshot ${i + 1}`, at, look: pictureOf(parseEdits(JSON.stringify(o.look), 1)) }];
  });
  return { version: 1, adjustments, ...(geometry ? { geometry } : {}), ...(lens ? { lens } : {}), ...(spots.length > 0 ? { retouch: spots } : {}), ...(images.length > 0 ? { images } : {}), ...(rating ? { rating } : {}), ...(flag ? { flag } : {}), ...(label ? { label } : {}), ...(keywords.length > 0 ? { keywords } : {}), ...(people ? { people } : {}), ...(snapshots.length ? { snapshots } : {}), ...(made ? { made } : {}) };
}

/** Whether the photo has no edits at all. */
export const unedited = (e: PhotoEdits): boolean => e.adjustments.length === 0 && isPlain(e.geometry) && isPlainLens(e.lens) && !e.retouch?.length && !e.images?.length;

/** Written with each adjustment on one line, its area only when it is not all of the photo. */
/** An adjustment's look as the edits write it: its name, the amounts that are not 0, its colour mix and curve. */
function lookFields(a: Adjustment): Record<string, unknown> {
  const out: Record<string, unknown> = { name: a.name };
  for (const k of AMOUNTS) if (a[k] !== 0) out[k] = a[k];
  if (a.mix) out.mix = Object.fromEntries(BANDS.filter((b) => a.mix![b]).map((b) => [b, Object.fromEntries(Object.entries(a.mix![b]!).filter(([, v]) => v !== 0))]));
  if (a.grade) out.grade = a.grade;
  if (a.curve) out.curve = Object.fromEntries(CHANNELS.filter((c) => a.curve![c]).map((c) => [c, a.curve![c]]));
  return out;
}

export function writeEdits(edits: PhotoEdits): string {
  const line = (a: Adjustment) => {
    const out: Record<string, unknown> = { id: a.id, ...lookFields(a) };
    if (a.hidden) out.hidden = true;
    if (a.area.kind === 'below' || a.area.kind === 'above') out.area = { kind: a.area.kind, at: a.area.at, soft: a.area.soft };
    else if (a.area.kind === 'ellipse') out.area = { kind: 'ellipse', cx: a.area.cx, cy: a.area.cy, rx: a.area.rx, ry: a.area.ry, soft: a.area.soft };
    else if (a.area.kind === 'brush') out.area = { kind: 'brush', strokes: a.area.strokes.map((s) => ({ r: s.r, soft: s.soft, amount: s.amount, ...(s.erase ? { erase: true } : {}), points: s.points })) };
    else if (isFound(a.area.kind)) out.area = { kind: a.area.kind, ...(a.area.grid ? { w: a.area.grid.w, h: a.area.grid.h, mask: bytesToBase64(a.area.grid.data) } : {}) };
    if (out.area && a.area.invert) (out.area as Record<string, unknown>).invert = true;
    return JSON.stringify(out);
  };
  const body = edits.adjustments.map((a) => `    ${line(a)}`).join(',\n');
  const g = edits.geometry;
  const geo = g && !isPlain(g) ? `,\n  "geometry": ${JSON.stringify({ turns: g.turns, flip: g.flip, straighten: g.straighten, crop: g.crop })}` : '';
  const lensLine = edits.lens && !isPlainLens(edits.lens) ? `,\n  "lens": ${JSON.stringify(edits.lens)}` : '';
  const spots = edits.retouch?.length ? `,\n  "retouch": [\n${edits.retouch.map((p) => `    ${JSON.stringify({ x: p.x, y: p.y, r: p.r, sx: p.sx, sy: p.sy })}`).join(',\n')}\n  ]` : '';
  const placed = edits.images?.length ? `,\n  "images": [\n${edits.images.map((p) => `    ${JSON.stringify({ id: p.id, name: p.name, file: p.file, x: p.x, y: p.y, w: p.w, turn: p.turn, opacity: p.opacity, blend: p.blend, ...(p.hidden ? { hidden: true } : {}) })}`).join(',\n')}\n  ]` : '';
  const marks = `${edits.rating ? `,\n  "rating": ${edits.rating}` : ''}${edits.flag ? `,\n  "flag": "${edits.flag}"` : ''}${edits.label ? `,\n  "label": "${edits.label}"` : ''}${edits.keywords?.length ? `,\n  "keywords": ${JSON.stringify(edits.keywords)}` : ''}${edits.people ? `,\n  "people": [${edits.people.map((f) => `\n    ${JSON.stringify({ name: f.name, x: f.x, y: f.y, w: f.w, h: f.h })}`).join(',')}${edits.people.length ? '\n  ' : ''}]` : ''}`;
  // Each snapshot on its own line: its name, when, and its look written as edits are.
  const snaps = edits.snapshots?.length ? `,\n  "snapshots": [\n${edits.snapshots.map((s) => `    ${JSON.stringify({ name: s.name, at: s.at, look: JSON.parse(writeEdits(pictureOf(s.look))) })}`).join(',\n')}\n  ]` : '';
  return `{\n  "version": 1,\n  "adjustments": [${body ? `\n${body}\n  ` : ''}]${geo}${lensLine}${spots}${placed}${marks}${snaps}${edits.made ? `,\n  "made": ${JSON.stringify(edits.made)}` : ''}\n}\n`;
}

const smooth = (e0: number, e1: number, x: number) => { if (e1 <= e0) return x >= e1 ? 1 : 0; const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

/**
 * How much of a brush area reaches each pixel of a `width` × `height` picture, 0 to 1, row by row. Each stroke is laid
 * down as round dabs along its points; within one stroke the dabs do not build up, so a stroke is as strong as its
 * `amount` wherever it went. Painting keeps the stronger of what is there and the stroke; erasing lowers it.
 */
export function brushMask(strokes: readonly Stroke[], width: number, height: number): Float32Array {
  const mask = new Float32Array(width * height);
  const long = Math.max(width, height);
  const sx = width > 1 ? width - 1 : 0, sy = height > 1 ? height - 1 : 0;
  const reach = new Float32Array(width * height);
  for (const s of strokes) {
    const rad = Math.max(0.5, s.r * long);
    const step = Math.max(0.5, rad / 4);
    reach.fill(0);
    let x0 = 0, y0 = 0;
    let minX = width, minY = height, maxX = -1, maxY = -1;
    const dab = (cx: number, cy: number) => {
      const lx = Math.max(0, Math.floor(cx - rad)), hx = Math.min(width - 1, Math.ceil(cx + rad));
      const ly = Math.max(0, Math.floor(cy - rad)), hy = Math.min(height - 1, Math.ceil(cy + rad));
      if (lx > hx || ly > hy) return;
      if (lx < minX) minX = lx; if (hx > maxX) maxX = hx; if (ly < minY) minY = ly; if (hy > maxY) maxY = hy;
      for (let y = ly; y <= hy; y++) {
        const dy = (y - cy) / rad;
        for (let x = lx; x <= hx; x++) {
          const dx = (x - cx) / rad;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d >= 1) continue;
          const w = 1 - smooth(1 - s.soft, 1, d);
          const i = y * width + x;
          if (w > reach[i]!) reach[i] = w;
        }
      }
    };
    for (let p = 0; p + 1 < s.points.length; p += 2) {
      const x = s.points[p]! * sx, y = s.points[p + 1]! * sy;
      if (p === 0) dab(x, y);
      else {
        const n = Math.ceil(Math.hypot(x - x0, y - y0) / step);
        for (let k = 1; k <= n; k++) dab(x0 + ((x - x0) * k) / n, y0 + ((y - y0) * k) / n);
      }
      x0 = x; y0 = y;
    }
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const i = y * width + x;
        const w = reach[i]! * s.amount;
        if (w <= 0) continue;
        mask[i] = s.erase ? Math.min(mask[i]!, 1 - w) : Math.max(mask[i]!, w);
      }
    }
  }
  return mask;
}

/** Bytes as base64, and back (null when the text is not base64). */
export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function base64ToBytes(text: string): Uint8Array | null {
  try {
    const s = atob(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch { return null; }
}

function parseGrid(a: Record<string, unknown>): MaskGrid | null {
  const w = typeof a.w === 'number' && Number.isInteger(a.w) ? a.w : 0, h = typeof a.h === 'number' && Number.isInteger(a.h) ? a.h : 0;
  if (w < 1 || h < 1 || w > GRID_SIDE || h > GRID_SIDE || typeof a.mask !== 'string') return null;
  const data = base64ToBytes(a.mask);
  return data && data.length === w * h ? { w, h, data } : null;
}

/** A found area (`mask`, `width` × `height` values 0 to 255) made small enough to keep: at most `GRID_SIDE` on its long
 * side, each value the average of the ones it covers. */
export function toGrid(mask: Uint8Array, width: number, height: number): MaskGrid {
  const k = Math.min(1, GRID_SIDE / Math.max(width, height));
  const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w));
      let sum = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) sum += mask[yy * width + xx]!;
      data[y * w + x] = Math.round(sum / ((y1 - y0) * (x1 - x0)));
    }
  }
  return { w, h, data };
}

/** How much of a found area reaches each pixel of a `width` × `height` picture, 0 to 1, row by row: the grid read
 * between its values. No grid reaches nothing. */
export function gridMask(grid: MaskGrid | null, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  if (!grid) return out;
  const { w, h, data } = grid;
  for (let y = 0; y < height; y++) {
    const fy = clamp(((y + 0.5) * h) / height - 0.5, 0, h - 1);
    const y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = clamp(((x + 0.5) * w) / width - 0.5, 0, w - 1);
      const x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      const top = data[y0 * w + x0]! + (data[y0 * w + x1]! - data[y0 * w + x0]!) * tx;
      const bottom = data[y1 * w + x0]! + (data[y1 * w + x1]! - data[y1 * w + x0]!) * tx;
      out[y * width + x] = (top + (bottom - top) * ty) / 255;
    }
  }
  return out;
}

/**
 * Where the sky is in RGBA pixels, as values 0 to 255 at the picture's size: the part reached from the top edge through
 * sky-coloured pixels (blue, or bright and grey as an overcast sky is) without crossing an edge, softened a little.
 * Worked out on a copy at most 160 on its long side.
 */
export function skyMask(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const k = Math.min(1, 160 / Math.max(width, height));
  const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k));
  const px = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (Math.min(height - 1, Math.floor(((y + 0.5) * height) / h)) * width + Math.min(width - 1, Math.floor(((x + 0.5) * width) / w))) * 4;
      px.set([rgba[i]!, rgba[i + 1]!, rgba[i + 2]!], (y * w + x) * 3);
    }
  }
  const skyish = (n: number) => {
    const r = px[n * 3]!, g = px[n * 3 + 1]!, b = px[n * 3 + 2]!;
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b), lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const blue = b >= r + 8 && b >= g - 10 && lum > 70;
    const grey = lum > 150 && hi - lo < 40;
    // Sunset skies: warm and bright toward the horizon.
    const glow = lum > 120 && r >= b && hi - lo < 140 && (r + g) / 2 > 150;
    return blue || grey || glow;
  };
  const diff = (a: number, b: number) => Math.abs(px[a * 3]! - px[b * 3]!) + Math.abs(px[a * 3 + 1]! - px[b * 3 + 1]!) + Math.abs(px[a * 3 + 2]! - px[b * 3 + 2]!);
  const seen = new Uint8Array(w * h);
  const queue: number[] = [];
  for (let x = 0; x < w; x++) if (skyish(x)) { seen[x] = 1; queue.push(x); }
  while (queue.length) {
    const n = queue.pop()!;
    const x = n % w, y = (n - x) / w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const m = ny * w + nx;
      if (seen[m] || !skyish(m) || diff(n, m) > 36) continue;
      seen[m] = 1;
      queue.push(m);
    }
  }
  // Whatever the sky surrounds without touching the picture's edge (the sun, a bird, a cloud's bright middle) is sky too.
  const outside = new Uint8Array(w * h);
  const edge: number[] = [];
  for (let n = 0; n < w * h; n++) {
    const x = n % w, y = (n - x) / w;
    if (!seen[n] && (x === 0 || y === 0 || x === w - 1 || y === h - 1)) { outside[n] = 1; edge.push(n); }
  }
  while (edge.length) {
    const n = edge.pop()!;
    const x = n % w, y = (n - x) / w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const m = ny * w + nx;
      if (seen[m] || outside[m]) continue;
      outside[m] = 1;
      edge.push(m);
    }
  }
  for (let n = 0; n < w * h; n++) if (!outside[n]) seen[n] = 1;
  // Small specks of land inside the sky (a wire) are sky; then the edge is softened by a pixel or so.
  const small = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, cnt = 0;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) { sum += seen[yy * w + xx]!; cnt++; }
      small[y * w + x] = sum / cnt >= 0.75 ? 1 : seen[y * w + x]! ? sum / cnt : 0;
    }
  }
  const out = new Uint8Array(width * height);
  const grid: MaskGrid = { w, h, data: Uint8Array.from(small, (v) => Math.round(v * 255)) };
  const up = gridMask(grid, width, height);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(up[i]! * 255);
  return out;
}

/** How much of an adjustment reaches a point (u, v from 0 to 1 across and down the photo): 0 to 1. A brush area is
 * painted, and a subject or sky found, rather than worked out, so they are read from `brushMask` and `gridMask`;
 * `invert` is left to the caller. */
export function weightAt(area: Area, u: number, v: number): number {
  const half = area.soft / 2;
  switch (area.kind) {
    case 'all': return 1;
    case 'brush': case 'subject': case 'sky': return 0;
    case 'below': return smooth(area.at - half, area.at + half, v);
    case 'above': return 1 - smooth(area.at - half, area.at + half, v);
    case 'ellipse': {
      const d = Math.sqrt(((u - area.cx) / area.rx) ** 2 + ((v - area.cy) / area.ry) ** 2);
      return 1 - smooth(1 - area.soft, 1 + area.soft, d);
    }
  }
}

/** One pixel (0 to 255 each) through one adjustment at full strength. */
export function adjustPixel(r: number, g: number, b: number, a: Adjustment): [number, number, number] {
  // Exposure in stops: ±100 is ±2 stops.
  const gain = 2 ** (a.exposure / 50);
  r *= gain; g *= gain; b *= gain;
  // Highlights and shadows lift or pull back only the bright or the dark part.
  if (a.highlights !== 0 || a.shadows !== 0) {
    const y = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const lift = (a.highlights / 100) * smooth(0.45, 1, y) * 70 + (a.shadows / 100) * (1 - smooth(0, 0.55, y)) * 70;
    r += lift; g += lift; b += lift;
  }
  // Warmth moves blue toward amber; tint moves green toward magenta.
  r += a.warmth * 0.3; b -= a.warmth * 0.3;
  g -= a.tint * 0.25; r += a.tint * 0.1; b += a.tint * 0.1;
  // Contrast around mid grey.
  const c = 1 + a.contrast / 100;
  r = (r - 128) * c + 128; g = (g - 128) * c + 128; b = (b - 128) * c + 128;
  // Saturation around the pixel's own brightness.
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const s = 1 + a.saturation / 100;
  r = l + (r - l) * s; g = l + (g - l) * s; b = l + (b - l) * s;
  // Colour grading: shadows, midtones and highlights each tinted their own colour.
  if (a.grade) [r, g, b] = gradePixel(r, g, b, a.grade);
  // The colour mixer, one colour at a time.
  if (a.mix) [r, g, b] = mixPixel(clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255), a.mix);
  // The tone curve, last, as in Lightroom.
  if (a.curve) [r, g, b] = curvePixel(r, g, b, a.curve);
  return [clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255)];
}

/**
 * The Warmth and Tint that make a colour grey, as Lightroom's White Balance Selector does: `r`, `g`, `b` is what should
 * be neutral (white paper, a grey wall) as it comes to adjustment `a`, whose exposure, highlights and shadows are kept.
 * Each runs from -100 to 100, so a colour too far off is brought as near grey as they reach.
 */
export function neutralBalance(r: number, g: number, b: number, a: Adjustment): { warmth: number; tint: number } {
  const [r0, g0, b0] = adjustPixel(r, g, b, { ...a, warmth: 0, tint: 0, contrast: 0, saturation: 0, mix: undefined, curve: undefined });
  // adjustPixel adds 0.3·warmth + 0.1·tint to red, takes 0.25·tint from green, and adds 0.1·tint - 0.3·warmth to blue.
  const warmth = clamp(Math.round((b0 - r0) / 0.6), -100, 100);
  const tint = clamp(Math.round((g0 - r0 - 0.3 * warmth) / 0.35), -100, 100);
  return { warmth: warmth || 0, tint: tint || 0 };
}

/** The average colour of RGBA pixels in a small square around (x, y), `r` pixels each way. */
export function averageAround(data: Uint8ClampedArray, width: number, height: number, x: number, y: number, r: number): [number, number, number] {
  let sr = 0, sg = 0, sb = 0, n = 0;
  for (let yy = Math.max(0, Math.round(y) - r); yy <= Math.min(height - 1, Math.round(y) + r); yy++) {
    for (let xx = Math.max(0, Math.round(x) - r); xx <= Math.min(width - 1, Math.round(x) + r); xx++) {
      const i = (yy * width + xx) * 4;
      sr += data[i]!; sg += data[i + 1]!; sb += data[i + 2]!; n++;
    }
  }
  return n ? [sr / n, sg / n, sb / n] : [128, 128, 128];
}

/**
 * Where a picture has lost detail, as Lightroom's clipping warnings show it: highlights blown out in any colour
 * (shown red, faint where only one or two colours are) and shadows crushed to black in every colour (shown blue), as an RGBA overlay the picture's size, with
 * the share of the picture each covers.
 */
export function clipping(data: Uint8ClampedArray, width: number, height: number): { overlay: Uint8ClampedArray; high: number; low: number } {
  const overlay = new Uint8ClampedArray(width * height * 4);
  let high = 0, low = 0;
  for (let p = 0, i = 0; p < width * height; p++, i += 4) {
    const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
    // Fully red where all three colours blow out (pure white, nothing left); fainter where one or two do (colour lost).
    const blown = (r >= 254 ? 1 : 0) + (g >= 254 ? 1 : 0) + (b >= 254 ? 1 : 0);
    if (blown) { overlay.set([255, 40, 40, blown === 3 ? 255 : 110], i); high++; }
    else if (r <= 1 && g <= 1 && b <= 1) { overlay.set([40, 110, 255, 255], i); low++; }
  }
  const all = Math.max(1, width * height);
  return { overlay, high: high / all, low: low / all };
}

/**
 * A box blur of RGBA pixels (three passes each way, close to a Gaussian), radius `r` pixels; alpha is left alone.
 * Answers the blurred colours as a new array.
 */
export function boxBlur(src: Uint8ClampedArray, width: number, height: number, r: number): Float32Array {
  let a = new Float32Array(width * height * 3);
  for (let i = 0, j = 0; i < src.length; i += 4, j += 3) { a[j] = src[i]!; a[j + 1] = src[i + 1]!; a[j + 2] = src[i + 2]!; }
  let b = new Float32Array(a.length);
  const pass = (from: Float32Array, to: Float32Array, n: number, count: number, step: number, line: number) => {
    for (let l = 0; l < count; l++) {
      const base = l * line;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += from[base + Math.min(n - 1, Math.max(0, k)) * step + c]!;
        for (let x = 0; x < n; x++) {
          to[base + x * step + c] = sum / (2 * r + 1);
          sum += from[base + Math.min(n - 1, x + r + 1) * step + c]! - from[base + Math.max(0, x - r) * step + c]!;
        }
      }
    }
  };
  for (let t = 0; t < 3; t++) {
    pass(a, b, width, height, 3, width * 3); [a, b] = [b, a];
    pass(a, b, height, width, width * 3, 3); [a, b] = [b, a];
  }
  return a;
}
/** One pixel with its Texture (fine detail) and Clarity (local contrast, mostly in the middle tones) moved. */
/** The blurred copies of the picture that Detail compares each pixel with, each only when an amount needs it. */
interface Blurs { fine: Float32Array | null; soft: Float32Array | null; mid: Float32Array | null; coarse: Float32Array | null; haze: [number, number, number] | null }

function detailPixel(r: number, g: number, b: number, orig: Uint8ClampedArray, i: number, a: Adjustment, { fine, soft, mid, coarse, haze }: Blurs): [number, number, number] {
  const j = (i / 4) * 3;
  const px = [orig[i]!, orig[i + 1]!, orig[i + 2]!];
  const out = [r, g, b];
  const lumOf = (v: ArrayLike<number>, at = 0) => 0.2126 * v[at]! + 0.7152 * v[at + 1]! + 0.0722 * v[at + 2]!;
  if (soft && a.noise > 0) {
    // Noise reduction: brightness is smoothed toward its blur where the two are close (grain and speckle), and left
    // where they differ by more (an edge), as an edge-keeping blur does. More reaches further.
    const k = a.noise / 100;
    const d = lumOf(soft, j) - lumOf(px);
    const reach = 3 + 22 * k;
    const w = Math.exp(-((d / reach) ** 2));
    for (let c = 0; c < 3; c++) out[c]! += d * w * Math.min(1, k * 1.4);
  }
  if (mid && a.colorNoise > 0) {
    // Colour noise: each pixel keeps its brightness and takes its colour from a wider blur, so blotches of colour go.
    const k = a.colorNoise / 100;
    const lp = lumOf(px), lm = lumOf(mid, j);
    for (let c = 0; c < 3; c++) out[c]! += ((mid[j + c]! - lm) - (px[c]! - lp)) * k;
  }
  if (fine && a.sharpen > 0) {
    // Sharpening: fine detail is strengthened along edges only, so flat sky and noise are not sharpened with it.
    const k = (a.sharpen / 100) * 2;
    const edge = smooth(2, 10, Math.abs(lumOf(px) - lumOf(fine, j)));
    for (let c = 0; c < 3; c++) out[c]! += k * edge * (px[c]! - fine[j + c]!);
  }
  if (fine && a.texture !== 0) {
    // Up sharpens; down smooths toward the blur, so noise and fine texture go.
    const k = a.texture > 0 ? (a.texture / 100) * 1.5 : a.texture / 100;
    for (let c = 0; c < 3; c++) out[c]! += k * (px[c]! - fine[j + c]!);
  }
  if (coarse && a.clarity !== 0) {
    const lum = (0.2126 * px[0]! + 0.7152 * px[1]! + 0.0722 * px[2]!) / 255;
    const mid = 1 - Math.abs(2 * lum - 1);
    const k = (a.clarity / 100) * 0.6 * (0.35 + 0.65 * mid);
    // Big steps (a skyline) are eased, so a strong Clarity lifts texture without a glowing halo along hard edges.
    for (let c = 0; c < 3; c++) { const d = px[c]! - coarse[j + c]!; out[c]! += k * (d / (1 + Math.abs(d) / 40)); }
  }
  if (coarse && haze && a.dehaze !== 0) {
    // Dehaze: how hazy each part is comes from its darkest colour nearby (the dark channel) against the haze colour.
    // Up takes that haze away and brings back depth and colour; down adds a soft haze of the same colour.
    const k = a.dehaze / 100;
    if (k > 0) {
      const dark = Math.min(coarse[j]! / haze[0], coarse[j + 1]! / haze[1], coarse[j + 2]! / haze[2]);
      const t = Math.max(0.35, 1 - 0.9 * k * clamp(dark, 0, 1));
      for (let c = 0; c < 3; c++) out[c] = (out[c]! - haze[c]!) / t + haze[c]!;
    } else {
      for (let c = 0; c < 3; c++) out[c] = out[c]! + (haze[c]! - out[c]!) * -k * 0.6;
    }
  }
  return [clamp(out[0]!, 0, 255), clamp(out[1]!, 0, 255), clamp(out[2]!, 0, 255)];
}

/** The colour of the haze: the brightest part of the blurred picture, as the dark channel prior takes it. */
export function hazeColour(coarse: Float32Array): [number, number, number] {
  let best = -1, at = 0;
  for (let j = 0; j < coarse.length; j += 3) {
    const dark = Math.min(coarse[j]!, coarse[j + 1]!, coarse[j + 2]!);
    if (dark > best) { best = dark; at = j; }
  }
  return [Math.max(1, coarse[at]!), Math.max(1, coarse[at + 1]!), Math.max(1, coarse[at + 2]!)];
}

/** Film grain: a soft noise fixed to where it sits in the picture, so it doesn't change between previews; x and y count grains. 0 to 1 around 0.5. */
export function grainAt(x: number, y: number): number {
  const hash = (x: number, y: number) => {
    let h = (x * 374761393 + y * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const top = hash(x0, y0) + (hash(x0 + 1, y0) - hash(x0, y0)) * fx;
  const bottom = hash(x0, y0 + 1) + (hash(x0 + 1, y0 + 1) - hash(x0, y0 + 1)) * fx;
  return top + (bottom - top) * fy;
}

/** Applies the edits to RGBA pixels in place. */
export function applyEdits(data: Uint8ClampedArray, width: number, height: number, edits: PhotoEdits): void {
  const live = edits.adjustments.filter((a) => !a.hidden && adjusts(a));
  const diag = Math.SQRT1_2;
  if (live.length === 0) return;
  const masks = live.map((a) => (a.area.kind === 'brush' ? brushMask(a.area.strokes, width, height) : isFound(a.area.kind) ? gridMask(a.area.grid, width, height) : null));
  // Texture and Clarity compare each pixel of the picture as it came with a blurred copy: a small blur for fine detail,
  // a large one for local contrast. Sized by the picture, so the preview and the export look alike.
  const long = Math.max(width, height);
  const fine = live.some((a) => a.texture !== 0 || a.sharpen > 0) ? boxBlur(data, width, height, Math.max(1, Math.round(long / 800))) : null;
  const soft = live.some((a) => a.noise > 0) ? boxBlur(data, width, height, Math.max(1, Math.round(long / 500))) : null;
  const mid = live.some((a) => a.colorNoise > 0) ? boxBlur(data, width, height, Math.max(2, Math.round(long / 150))) : null;
  const coarse = live.some((a) => a.clarity !== 0 || a.dehaze !== 0) ? boxBlur(data, width, height, Math.max(2, Math.round(long / 40))) : null;
  const orig = fine || soft || mid || coarse ? data.slice() : null;
  const haze = coarse && live.some((a) => a.dehaze !== 0) ? hazeColour(coarse) : null;
  const blurs: Blurs = { fine, soft, mid, coarse, haze };
  // Grain the same size whatever the size of the picture: about 1000 grains across its long side.
  const cellsU = 1000 * width / long, cellsV = 1000 * height / long;
  for (let y = 0; y < height; y++) {
    const v = height > 1 ? y / (height - 1) : 0;
    for (let x = 0; x < width; x++) {
      const u = width > 1 ? x / (width - 1) : 0;
      const i = (y * width + x) * 4;
      let r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
      for (let n = 0; n < live.length; n++) {
        const a = live[n]!;
        const mask = masks[n];
        const w0 = mask ? mask[y * width + x]! : weightAt(a.area, u, v);
        const w = a.area.invert ? 1 - w0 : w0;
        if (w <= 0) continue;
        if (orig && (a.texture !== 0 || a.clarity !== 0 || a.dehaze !== 0 || a.sharpen > 0 || a.noise > 0 || a.colorNoise > 0)) [r, g, b] = detailPixel(r, g, b, orig, i, a, blurs);
        let [nr, ng, nb] = adjustPixel(r, g, b, a);
        if (a.vignette !== 0) {
          // Darkens (or lightens) toward the corners.
          const d = Math.sqrt((u - 0.5) ** 2 + (v - 0.5) ** 2) / diag;
          const f = Math.max(0, 1 - (a.vignette / 100) * 0.75 * smooth(0.3, 1, d));
          nr = clamp(nr * f, 0, 255); ng = clamp(ng * f, 0, 255); nb = clamp(nb * f, 0, 255);
        }
        if (a.grain > 0) {
          // Grain shows most in the middle tones, as on film, and is the same in each colour.
          const lum = (0.2126 * nr + 0.7152 * ng + 0.0722 * nb) / 255;
          const d = (grainAt(u * cellsU, v * cellsV) - 0.5) * (a.grain / 100) * 60 * (0.4 + 0.6 * (1 - Math.abs(2 * lum - 1)));
          nr = clamp(nr + d, 0, 255); ng = clamp(ng + d, 0, 255); nb = clamp(nb + d, 0, 255);
        }
        r += (nr - r) * w; g += (ng - g) * w; b += (nb - b) * w;
      }
      data[i] = r; data[i + 1] = g; data[i + 2] = b;
    }
  }
}

/** The average colour of the photo and of its top and bottom halves, for describing it in words to the agent. */
export function describePixels(data: Uint8ClampedArray, width: number, height: number): string {
  const avg = (y0: number, y1: number) => {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = y0; y < y1; y += 4) for (let x = 0; x < width; x += 4) { const i = (y * width + x) * 4; r += data[i]!; g += data[i + 1]!; b += data[i + 2]!; n++; }
    return n ? [r / n, g / n, b / n].map(Math.round) : [0, 0, 0];
  };
  const hex = (c: number[]) => `#${c.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
  const all = avg(0, height), top = avg(0, Math.floor(height / 2)), bottom = avg(Math.floor(height / 2), height);
  const bright = Math.round((0.2126 * all[0]! + 0.7152 * all[1]! + 0.0722 * all[2]!) / 2.55);
  return `${width} × ${height} px. Average color ${hex(all)} (brightness ${bright}%); top half ${hex(top)}, bottom half ${hex(bottom)}.`;
}

/** The edits file that goes with a photo. */
export const editsPathFor = (photo: string) => `${photo}.edits.json`;

/** How much a straightened picture is scaled so it still covers its frame with no empty corners. */
export function coverScale(width: number, height: number, degrees: number): number {
  const t = Math.abs(degrees) * Math.PI / 180;
  if (t === 0 || width <= 0 || height <= 0) return 1;
  return Math.cos(t) + Math.sin(t) * Math.max(width / height, height / width);
}

/** The picture's size once turned: a quarter turn swaps its sides. */
export const turnedSize = (width: number, height: number, turns: number): [number, number] => (turns % 2 === 1 ? [height, width] : [width, height]);

/** Luminance in 64 bins, for the histogram: each bin from 0 to 1 against the fullest. */
export function histogram(data: Uint8ClampedArray, bins = 64): number[] {
  const out = new Array<number>(bins).fill(0);
  for (let i = 0; i < data.length; i += 4) {
    const y = 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
    out[Math.min(bins - 1, Math.floor((y / 256) * bins))]! += 1;
  }
  const top = Math.max(1, ...out);
  return out.map((n) => n / top);
}

/** Red, green and blue in 64 bins each, against the fullest of all three, so the colors can be compared. */
export function channelHistogram(data: Uint8ClampedArray, bins = 64): [number[], number[], number[]] {
  const out: [number[], number[], number[]] = [new Array<number>(bins).fill(0), new Array<number>(bins).fill(0), new Array<number>(bins).fill(0)];
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) out[c]![Math.min(bins - 1, Math.floor((data[i + c]! / 256) * bins))]! += 1;
  // A flat black or white edge would press the rest of it flat, so the ends do not set the height.
  const top = Math.max(1, ...out.flatMap((b) => b.slice(1, -1)));
  return out.map((b) => b.map((n) => Math.min(1, n / top))) as [number[], number[], number[]];
}

/** What Auto sets, from the picture's pixels: exposure toward a mid brightness, and contrast to fill the range. */
export function autoAmounts(data: Uint8ClampedArray): Partial<Record<Amount, number>> {
  const ys: number[] = [];
  for (let i = 0; i < data.length; i += 4) ys.push((0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255);
  if (ys.length === 0) return {};
  ys.sort((p, q) => p - q);
  const at = (q: number) => ys[Math.min(ys.length - 1, Math.floor(q * ys.length))]!;
  const mean = ys.reduce((s, y) => s + y, 0) / ys.length;
  const spread = at(0.98) - at(0.02);
  const exposure = Math.round(clamp(Math.log2(0.46 / Math.max(0.02, mean)) * 50, -60, 60));
  const contrast = Math.round(clamp((0.85 - spread) * 50, -15, 30));
  const shadows = Math.round(clamp((0.12 - at(0.05)) * 200, 0, 30));
  const highlights = Math.round(clamp((at(0.95) - 0.92) * -400, -30, 0));
  return { exposure, contrast, shadows, highlights, saturation: 8 };
}

export type FilterId = 'vivid' | 'vivid-warm' | 'vivid-cool' | 'dramatic' | 'mono' | 'silvertone' | 'noir';
/** Filters, as Photos names them: each is one adjustment layer, named for the filter, that can be changed after. */
export const FILTERS: readonly { id: FilterId; name: string; amounts: Partial<Record<Amount, number>> }[] = [
  { id: 'vivid', name: 'Vivid', amounts: { contrast: 12, saturation: 30 } },
  { id: 'vivid-warm', name: 'Vivid Warm', amounts: { contrast: 12, saturation: 25, warmth: 22 } },
  { id: 'vivid-cool', name: 'Vivid Cool', amounts: { contrast: 12, saturation: 25, warmth: -22 } },
  { id: 'dramatic', name: 'Dramatic', amounts: { contrast: 35, highlights: -30, shadows: -10, saturation: -15, vignette: 25 } },
  { id: 'mono', name: 'Mono', amounts: { saturation: -100 } },
  { id: 'silvertone', name: 'Silvertone', amounts: { saturation: -100, contrast: -10, exposure: 6, warmth: 8 } },
  { id: 'noir', name: 'Noir', amounts: { saturation: -100, contrast: 45, shadows: -20, vignette: 30 } },
];
export const FILTER_ID = 'filter';

/** The edits with a filter set (one layer, first, so later adjustments build on it), or taken off with null. */
export function withFilter(edits: PhotoEdits, filter: FilterId | null): PhotoEdits {
  const rest = edits.adjustments.filter((a) => a.id !== FILTER_ID);
  const f = FILTERS.find((x) => x.id === filter);
  if (!f) return { ...edits, adjustments: rest };
  return { ...edits, adjustments: [{ ...blankAdjustment(FILTER_ID, f.name), ...f.amounts }, ...rest] };
}
export const filterOf = (edits: PhotoEdits): FilterId | null =>
  FILTERS.find((f) => edits.adjustments.some((a) => a.id === FILTER_ID && a.name === f.name))?.id ?? null;

/** One of the person's own filters: a look saved from an adjustment, kept in its own file. */
export interface Look { file: string; name: string; adjustment: Adjustment }
/** A saved look as the host lists it, or null when it is not one. */
export function parseLook(file: string, look: Record<string, unknown>): Look | null {
  const a = parseEdits(JSON.stringify({ version: 1, adjustments: [{ ...look, id: FILTER_ID, area: undefined, hidden: false }] })).adjustments[0];
  if (!a || typeof look.name !== 'string' || !look.name.trim()) return null;
  return { file, name: a.name, adjustment: a };
}
/** The look of an adjustment, to keep as a filter named `name` (no area: a filter is all of the photo). */
export const lookText = (a: Adjustment, name: string): string => JSON.stringify({ ...lookFields(a), name });
/** A name for a new filter that no filter has yet: the adjustment's name, or with a number. */
export function freshLookName(name: string, looks: readonly Look[]): string {
  const taken = new Set([...FILTERS.map((f) => f.name), ...looks.map((l) => l.name)].map((n) => n.toLowerCase()));
  const base = name.trim() || 'My filter';
  let out = base;
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${base} ${n}`;
  return out;
}
/** The edits with one of the person's filters set, in the same place as a built-in filter. */
export function withLook(edits: PhotoEdits, look: Look): PhotoEdits {
  const rest = edits.adjustments.filter((a) => a.id !== FILTER_ID);
  return { ...edits, adjustments: [{ ...look.adjustment, id: FILTER_ID, name: look.name, hidden: false, area: wholeArea() }, ...rest] };
}
/** Which of the person's filters the photo has, by file, when it has no built-in one. */
export const lookOf = (edits: PhotoEdits, looks: readonly Look[]): string | null => {
  if (filterOf(edits)) return null;
  const on = edits.adjustments.find((a) => a.id === FILTER_ID);
  return on ? looks.find((l) => l.name === on.name)?.file ?? null : null;
};

// Retouch: where a point on the edited picture is on the photo as it came, and back, and filling a spot.

/** Turns (x, y) by `a` radians, as a canvas's rotate does. */
const turn = (x: number, y: number, a: number): [number, number] => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

/**
 * Where a point of the edited picture (`u`, `v` from 0 to 1 across and down it, cropped) is on the photo as it came
 * (`width` × `height`), from 0 to 1 across and down: undoing the crop, straightening, flip and turns.
 */
export function toSource(g: Geometry, width: number, height: number, u: number, v: number): [number, number] {
  const [fw, fh] = turnedSize(width, height, g.turns);
  const s = coverScale(fw, fh, g.straighten);
  let x = (g.crop.x + u * g.crop.w) * fw - fw / 2, y = (g.crop.y + v * g.crop.h) * fh - fh / 2;
  [x, y] = turn(x, y, (-g.straighten * Math.PI) / 180);
  x /= g.flip ? -s : s; y /= s;
  [x, y] = turn(x, y, (g.turns * Math.PI) / 2);
  return [(x + width / 2) / width, (y + height / 2) / height];
}

/** Where a point of the photo as it came is on the edited picture: the other way from `toSource`. */
export function fromSource(g: Geometry, width: number, height: number, x: number, y: number): [number, number] {
  const [fw, fh] = turnedSize(width, height, g.turns);
  const s = coverScale(fw, fh, g.straighten);
  let px = x * width - width / 2, py = y * height - height / 2;
  [px, py] = turn(px, py, (-g.turns * Math.PI) / 2);
  px *= g.flip ? -s : s; py *= s;
  [px, py] = turn(px, py, (g.straighten * Math.PI) / 180);
  return [((px + fw / 2) / fw - g.crop.x) / g.crop.w, ((py + fh / 2) / fh - g.crop.y) / g.crop.h];
}

/** The mean colour of the ring from `r` to `1.5 r` around (cx, cy), in pixels, and how many pixels it took. */
function ringMean(data: Uint8ClampedArray, width: number, height: number, cx: number, cy: number, r: number): [number, number, number, number] {
  let sr = 0, sg = 0, sb = 0, n = 0;
  const outer = r * 1.5, step = Math.max(1, Math.floor(r / 6));
  for (let y = Math.floor(cy - outer); y <= cy + outer; y += step) {
    for (let x = Math.floor(cx - outer); x <= cx + outer; x += step) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < r || d > outer || x < 0 || y < 0 || x >= width || y >= height) continue;
      const i = (y * width + x) * 4;
      sr += data[i]!; sg += data[i + 1]!; sb += data[i + 2]!; n++;
    }
  }
  return n ? [sr / n, sg / n, sb / n, n] : [0, 0, 0, 0];
}

/** How unlike the patch around (ax, ay) is to the one around (bx, by), pixel by pixel over a disc of `r`. */
function unlike(data: Uint8ClampedArray, width: number, height: number, ax: number, ay: number, bx: number, by: number, r: number): number {
  let sum = 0, n = 0;
  const step = Math.max(1, Math.floor(r / 5));
  for (let dy = -r * 1.5; dy <= r * 1.5; dy += step) {
    for (let dx = -r * 1.5; dx <= r * 1.5; dx += step) {
      const d = Math.hypot(dx, dy);
      // Only around the spot: the spot itself is what is being got rid of.
      if (d < r || d > r * 1.5) continue;
      const a = (Math.round(ay + dy) * width + Math.round(ax + dx)) * 4, b = (Math.round(by + dy) * width + Math.round(bx + dx)) * 4;
      if (ax + dx < 0 || ay + dy < 0 || ax + dx >= width || ay + dy >= height) continue;
      for (let c = 0; c < 3; c++) sum += (data[a + c]! - data[b + c]!) ** 2;
      n++;
    }
  }
  return n ? sum / n : Infinity;
}

/**
 * The patch to fill a spot at (x, y) of radius `r` (all in pixels) from: of the places around it, a spot's width or
 * two away and wholly inside the picture, the one whose surroundings look most like the spot's.
 */
export function pickSource(data: Uint8ClampedArray, width: number, height: number, x: number, y: number, r: number): [number, number] {
  let best: [number, number] = [x, y], score = Infinity;
  for (const k of [2.4, 3.4]) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const sx = x + Math.cos(a) * r * k, sy = y + Math.sin(a) * r * k;
      if (sx - r * 1.5 < 0 || sy - r * 1.5 < 0 || sx + r * 1.5 >= width || sy + r * 1.5 >= height) continue;
      const u = unlike(data, width, height, x, y, sx, sy, r);
      if (u < score) { score = u; best = [sx, sy]; }
    }
  }
  return best;
}

/**
 * Fills each spot of `spots` (as the edits keep them) in RGBA pixels of the photo as it came (`width` × `height`), in
 * place: the patch is copied over, its colour moved to match what is around the spot, and blended in at its edge.
 */
export function heal(data: Uint8ClampedArray, width: number, height: number, spots: readonly Spot[]): void {
  const long = Math.max(width, height);
  for (const p of spots) {
    const r = Math.max(1, p.r * long);
    const cx = p.x * (width - 1), cy = p.y * (height - 1), sx = p.sx * (width - 1), sy = p.sy * (height - 1);
    const [tr, tg, tb, tn] = ringMean(data, width, height, cx, cy, r);
    const [qr, qg, qb, qn] = ringMean(data, width, height, sx, sy, r);
    const shift = tn && qn ? [tr - qr, tg - qg, tb - qb] : [0, 0, 0];
    const outer = r * 1.3;
    const x0 = Math.max(0, Math.floor(cx - outer)), x1 = Math.min(width - 1, Math.ceil(cx + outer));
    const y0 = Math.max(0, Math.floor(cy - outer)), y1 = Math.min(height - 1, Math.ceil(cy + outer));
    // The patch read into a copy first, so a patch that overlaps its own spot doesn't copy what it has just written.
    const side = x1 - x0 + 1, rows = y1 - y0 + 1, dx = Math.round(sx - cx), dy = Math.round(sy - cy);
    const from = new Float32Array(side * rows * 3).fill(-1);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < side; x++) {
        const fx = x0 + x + dx, fy = y0 + y + dy;
        if (fx < 0 || fy < 0 || fx >= width || fy >= height) continue;
        const j = (fy * width + fx) * 4, o = (y * side + x) * 3;
        from[o] = data[j]!; from[o + 1] = data[j + 1]!; from[o + 2] = data[j + 2]!;
      }
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d > outer) continue;
        const k = 1 - smooth(r * 0.75, outer, d);
        const o = ((y - y0) * side + (x - x0)) * 3;
        if (from[o]! < 0) continue;
        const i = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) data[i + c] = data[i + c]! + (from[o + c]! + shift[c]! - data[i + c]!) * k;
      }
    }
  }
}

/* -------------------------------------------------------------------------------------------- Copy and paste edits */

/**
 * Edits copied from one photo to paste on others (Lightroom Classic's Copy Settings and Paste Settings): the parts
 * chosen of its adjustments (filters among them, with their areas), its crop, turn and straighten, and its spots.
 * Pictures placed over it stay with it (they are files of its own album), and so do its stars, flag and keywords.
 */
export type CopyPart = 'adjustments' | 'crop' | 'spots';
export const COPY_PARTS: readonly { part: CopyPart; name: string }[] = [
  { part: 'adjustments', name: 'Adjustments and filters' },
  { part: 'crop', name: 'Crop, straighten and lens' },
  { part: 'spots', name: 'Spots cleaned up' },
];
export interface CopiedEdits { parts: CopyPart[]; adjustments: Adjustment[]; geometry?: Geometry; lens?: Lens; retouch?: Spot[] }

/** The parts of a photo's edits to paste elsewhere, as they are now. */
export function copyEdits(e: PhotoEdits, parts: readonly CopyPart[]): CopiedEdits {
  const has = (p: CopyPart) => parts.includes(p);
  return {
    parts: COPY_PARTS.map((c) => c.part).filter(has),
    adjustments: has('adjustments') ? structuredClone(e.adjustments) : [],
    ...(has('crop') && e.geometry ? { geometry: structuredClone(e.geometry) } : {}),
    ...(has('crop') && e.lens ? { lens: structuredClone(e.lens) } : {}),
    ...(has('spots') && e.retouch?.length ? { retouch: structuredClone(e.retouch) } : {}),
  };
}

/** A photo's edits with copied ones pasted on: each part copied takes the place of the photo's own, the rest stay. */
export function pasteEdits(target: PhotoEdits, c: CopiedEdits): PhotoEdits {
  const next: PhotoEdits = { ...target };
  if (c.parts.includes('adjustments')) next.adjustments = structuredClone(c.adjustments);
  if (c.parts.includes('crop')) { if (c.geometry && !isPlain(c.geometry)) next.geometry = structuredClone(c.geometry); else delete next.geometry; if (c.lens && !isPlainLens(c.lens)) next.lens = structuredClone(c.lens); else delete next.lens; }
  if (c.parts.includes('spots')) { if (c.retouch?.length) next.retouch = structuredClone(c.retouch); else delete next.retouch; }
  return next;
}

/** What was copied, in words ("3 adjustments and the crop"), for the Paste button's tooltip. */
export function copiedWords(c: CopiedEdits): string {
  const out: string[] = [];
  if (c.parts.includes('adjustments')) out.push(c.adjustments.length === 0 ? 'no adjustments' : c.adjustments.length === 1 ? '1 adjustment' : `${c.adjustments.length} adjustments`);
  if (c.parts.includes('crop')) out.push(c.geometry && !isPlain(c.geometry) ? 'the crop' : 'no crop');
  if (c.parts.includes('spots')) out.push(c.retouch?.length ? `${c.retouch.length === 1 ? '1 spot' : `${c.retouch.length} spots`}` : 'no spots');
  return out.length > 1 ? `${out.slice(0, -1).join(', ')} and ${out[out.length - 1]}` : out[0] ?? 'nothing';
}

/** Generative fill: the longest side of the picture sent to the image model (GPT Image answers up to 1536). */
export const FILL_MAX = 1536;
/**
 * The two masks a fill sends with the picture, as RGBA pixels: `clear` is see-through wherever the brush touched (the
 * part the model may change, as OpenAI's edits read it) and opaque elsewhere; `marked` is that part white on black, for
 * models shown it as a second picture.
 */
export function fillMasks(mask: Float32Array): { clear: Uint8ClampedArray; marked: Uint8ClampedArray } {
  const clear = new Uint8ClampedArray(mask.length * 4);
  const marked = new Uint8ClampedArray(mask.length * 4);
  for (let i = 0; i < mask.length; i++) {
    const on = mask[i]! > 0.02;
    clear[i * 4 + 3] = on ? 0 : 255;
    const v = on ? 255 : 0;
    marked[i * 4] = v; marked[i * 4 + 1] = v; marked[i * 4 + 2] = v; marked[i * 4 + 3] = 255;
  }
  return { clear, marked };
}
/** The model's picture kept only where the brush painted, fading with the brush's softness: the rest is see-through, so
 *  a model that changed more than it was asked changes nothing else. Changes `pixels` (RGBA) in place. */
export function keepMasked(pixels: Uint8ClampedArray, mask: Float32Array): Uint8ClampedArray {
  for (let i = 0; i < mask.length; i++) pixels[i * 4 + 3] = Math.round((pixels[i * 4 + 3]! * Math.min(1, Math.max(0, mask[i]!))));
  return pixels;
}
/** A fill kept as a picture placed over the whole photo, named by what was asked. */
export function fillLayer(id: string, file: string, prompt: string): Placed {
  const asked = prompt.trim().replace(/\s+/g, ' ');
  const name = asked ? `Fill: ${asked}` : 'Fill: removed';
  return { ...newPlaced(id, file), name: name.length > 80 ? `${name.slice(0, 79)}…` : name, w: 1 };
}
/** The file a fill of `photo` is kept in, beside it in its album (the album numbers it when the name is taken). */
export function fillFileName(photo: string): string {
  const stem = (photo.split('/').pop() ?? 'Photo').replace(/\.[^.]+$/, '');
  return `${stem} fill.png`;
}
