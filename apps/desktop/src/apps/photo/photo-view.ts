import { LABELS, wholeArea, type Adjustment, type Amount, type Crop, type Label } from './photo-edit';

/**
 * The Photo app's arithmetic, kept apart from the screen so it can be tested: undo, stepping through an album,
 * and the crop box (its handles and its aspect ratios).
 */

/** Undo for one photo's edits. Changes with the same tag close together (a slider dragged, a name typed) undo as one. */
export interface History<T> { past: T[]; future: T[]; tag: string; at: number }
export const emptyHistory = <T>(): History<T> => ({ past: [], future: [], tag: '', at: 0 });
const COALESCE_MS = 1200;
const LIMIT = 200;

/** The history once `before` has been changed into something new. */
export function recorded<T>(h: History<T>, before: T, tag: string, now: number): History<T> {
  const joins = tag !== '' && tag === h.tag && now - h.at < COALESCE_MS && h.past.length > 0;
  return { past: joins ? h.past : [...h.past, before].slice(-LIMIT), future: [], tag, at: now };
}
/** Undo: what to show, and the history after; null when there is nothing to undo. */
export function undone<T>(h: History<T>, current: T): { value: T; history: History<T> } | null {
  const value = h.past[h.past.length - 1];
  if (value === undefined) return null;
  return { value, history: { past: h.past.slice(0, -1), future: [current, ...h.future], tag: '', at: 0 } };
}
export function redone<T>(h: History<T>, current: T): { value: T; history: History<T> } | null {
  const [value, ...rest] = h.future;
  if (value === undefined) return null;
  return { value, history: { past: [...h.past, current], future: rest, tag: '', at: 0 } };
}

/** The photo `step` along from `path` in the list, staying put at either end; the first when `path` is not there. */
export function stepTo(list: readonly string[], path: string | null, step: number): string | null {
  if (list.length === 0) return null;
  const at = path === null ? -1 : list.indexOf(path);
  if (at < 0) return list[0]!;
  return list[Math.max(0, Math.min(list.length - 1, at + step))]!;
}

export type AspectId = 'free' | 'original' | 'square' | '16:9' | '4:3' | '3:2' | '5:4';
export const ASPECTS: readonly { id: AspectId; name: string }[] = [
  { id: 'free', name: 'Freeform' },
  { id: 'original', name: 'Original' },
  { id: 'square', name: 'Square' },
  { id: '16:9', name: '16:9' },
  { id: '4:3', name: '4:3' },
  { id: '3:2', name: '3:2' },
  { id: '5:4', name: '5:4' },
];
/** The ratio (width over height, in pixels) an aspect asks for, turned to match the picture; null for freeform. */
export function aspectRatio(id: AspectId, original: number): number | null {
  const base = id === 'free' ? null : id === 'original' ? original : id === 'square' ? 1 : (() => { const [a, b] = id.split(':').map(Number); return a! / b!; })();
  if (base === null) return null;
  // A landscape ratio on a portrait picture is used upright, as Photos does.
  return original < 1 && base > 1 ? 1 / base : base;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const MIN = 0.05;

/** The largest crop with `ratio` (pixels) on a frame of `frameAspect`, centred where `around` is centred. */
export function fitAspect(around: Crop, ratio: number, frameAspect: number): Crop {
  const k = ratio / frameAspect; // width over height in 0 to 1 units
  let w = 1, h = 1 / k;
  if (h > 1) { h = 1; w = k; }
  const cx = around.x + around.w / 2, cy = around.y + around.h / 2;
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h };
}

export type Handle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/**
 * The crop after dragging `handle` by (dx, dy) in 0 to 1 units of the frame, from the crop when the drag began.
 * `k` keeps width over height (in 0 to 1 units) when set; the crop stays inside the frame and no smaller than 5%.
 */
export function dragCrop(start: Crop, handle: Handle, dx: number, dy: number, k: number | null): Crop {
  if (handle === 'move') return { ...start, x: clamp(start.x + dx, 0, 1 - start.w), y: clamp(start.y + dy, 0, 1 - start.h) };
  let x0 = start.x, y0 = start.y, x1 = start.x + start.w, y1 = start.y + start.h;
  if (handle.includes('w')) x0 = clamp(x0 + dx, 0, x1 - MIN);
  if (handle.includes('e')) x1 = clamp(x1 + dx, x0 + MIN, 1);
  if (handle.includes('n')) y0 = clamp(y0 + dy, 0, y1 - MIN);
  if (handle.includes('s')) y1 = clamp(y1 + dy, y0 + MIN, 1);
  if (k === null) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  // Locked: the side dragged leads, and the other follows, from the opposite edge or corner.
  const horizontal = handle === 'e' || handle === 'w' || (handle.length === 2 && Math.abs(dx) >= Math.abs(dy) * k);
  let w = x1 - x0, h = y1 - y0;
  if (horizontal) h = w / k; else w = h * k;
  // Too big for the frame from the fixed side: shrink both.
  const ax = handle.includes('w') ? x1 : handle.includes('e') ? x0 : (start.x + start.w / 2);
  const ay = handle.includes('n') ? y1 : handle.includes('s') ? y0 : (start.y + start.h / 2);
  const roomW = handle.includes('w') ? ax : handle.includes('e') ? 1 - ax : 2 * Math.min(ax, 1 - ax);
  const roomH = handle.includes('n') ? ay : handle.includes('s') ? 1 - ay : 2 * Math.min(ay, 1 - ay);
  const fit = Math.min(1, roomW / w, roomH / h);
  w *= fit; h *= fit;
  const x = handle.includes('w') ? ax - w : handle.includes('e') ? ax : ax - w / 2;
  const y = handle.includes('n') ? ay - h : handle.includes('s') ? ay : ay - h / 2;
  return { x, y, w, h };
}

/** The crop with the picture turned a quarter to the left: the box turns with it. */
export const turnedCrop = (c: Crop): Crop => ({ x: c.y, y: 1 - c.x - c.w, w: c.h, h: c.w });
/** The crop with the picture flipped left to right. */
export const flippedCrop = (c: Crop): Crop => ({ ...c, x: 1 - c.x - c.w });

/** The album grid's tile sizes, smallest first, as the zoom slider steps through them. */
export const GRID_SIZES = [90, 120, 160, 220, 300] as const;
/** The zoom step after moving `by`, kept within the sizes there are; anything unreadable is the middle size. */
export function zoomStep(at: number, by: number): number {
  const n = Number.isFinite(at) ? Math.round(at) : 2;
  return Math.max(0, Math.min(GRID_SIZES.length - 1, n + by));
}

/** One section of the Adjust panel: its sliders, or 'where' for the part of the photo it applies to. */
export type Section = readonly Amount[] | 'where' | 'mix' | 'curve' | 'grade';
/** Whether a section has been moved from where it starts, so it shows its reset. */
export function groupChanged(a: Adjustment, section: Section): boolean {
  if (section === 'where') return a.area.kind !== 'all';
  if (section === 'mix') return !!a.mix;
  if (section === 'curve') return !!a.curve;
  if (section === 'grade') return !!a.grade;
  return section.some((k) => a[k] !== 0);
}
/** The adjustment with one section put back to where it starts. */
export function resetGroup(a: Adjustment, section: Section): Adjustment {
  if (section === 'where') return { ...a, area: wholeArea() };
  if (section === 'mix') { const { mix: _gone, ...rest } = a; return rest; }
  if (section === 'curve') { const { curve: _gone, ...rest } = a; return rest; }
  if (section === 'grade') { const { grade: _gone, ...rest } = a; return rest; }
  const out = { ...a };
  for (const k of section) out[k] = 0;
  return out;
}

/** What the album grid shows (Lightroom's Library Filter, by flag and stars). */
export type Showing = 'all' | 'picks' | 'rejected' | 1 | 2 | 3 | 4 | 5 | 'red' | 'yellow' | 'green' | 'blue' | 'purple';
export const SHOWING: readonly { id: Showing; label: string }[] = [
  { id: 'all', label: 'All photos' }, { id: 'picks', label: 'Picks' }, { id: 'rejected', label: 'Rejected' },
  ...([1, 2, 3, 4, 5] as const).map((n) => ({ id: n, label: `${'★'.repeat(n)}${n < 5 ? ' and up' : ''}` })),
  ...(['red', 'yellow', 'green', 'blue', 'purple'] as const).map((c) => ({ id: c, label: `${c[0]!.toUpperCase()}${c.slice(1)} label` })),
];
/** Whether a photo with these marks shows when the grid shows `showing`. */
export function shows(showing: Showing, p: { rating?: number; flag?: 'pick' | 'reject'; label?: string }): boolean {
  if (showing === 'all') return true;
  if (typeof showing === 'string' && showing !== 'picks' && showing !== 'rejected') return p.label === showing;
  if (showing === 'picks') return p.flag === 'pick';
  if (showing === 'rejected') return p.flag === 'reject';
  return (p.rating ?? 0) >= showing && p.flag !== 'reject';
}
/** The marks a key sets, as in Lightroom: 0 to 5 stars, P pick, X reject, U neither; null for any other key. */
export function markKey(key: string): { rating?: number; flag?: 'pick' | 'reject' | null; label?: Label | null } | null {
  if (/^[0-5]$/.test(key)) return { rating: Number(key) };
  // Lightroom's keys for colour labels: 6 red, 7 yellow, 8 green, 9 blue.
  const label = LABELS.find((l) => l.key === key);
  if (label) return { label: label.id };
  const k = key.toLowerCase();
  return k === 'p' ? { flag: 'pick' } : k === 'x' ? { flag: 'reject' } : k === 'u' ? { flag: null } : null;
}

/** Survey (Lightroom's N view) shows two to four photos side by side. */
export const SURVEY_MAX = 4;
/**
 * The photos to survey: the ones Ctrl+clicked, when there are at least two (in the grid's order, the first four);
 * else the photo with the focus and the ones after it, up to four. Fewer than two: nothing to compare.
 */
export function surveyPick(list: readonly string[], chosen: readonly string[], at: number): string[] {
  const picked = list.filter((p) => chosen.includes(p));
  if (picked.length >= 2) return picked.slice(0, SURVEY_MAX);
  if (list.length < 2) return [];
  const from = Math.max(0, Math.min(list.length - 2, at));
  return list.slice(from, from + SURVEY_MAX);
}

/** How an album's grid is ordered: by name, or by when each photo was taken (oldest first, as Lightroom's Capture Time). */
export type PhotoSort = 'name' | 'taken';
export const SORTS: readonly { id: PhotoSort; label: string }[] = [{ id: 'name', label: 'By name' }, { id: 'taken', label: 'By date taken' }];
const pad = (n: number) => String(n).padStart(2, '0');
/** When a photo was taken, as `2025-07-14T18:22:05`: from its EXIF, else when its file last changed (this computer's clock). */
export function takenAt(p: { taken?: string; modified: number }): string {
  if (p.taken) return p.taken;
  const d = new Date(p.modified);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
/** Photos in an album's order: by name as listed, or by when taken, oldest first (ties by name). */
export function sortPhotos<P extends { name: string; taken?: string; modified: number }>(list: readonly P[], sort: PhotoSort): P[] {
  if (sort === 'name') return [...list];
  return [...list].sort((a, b) => takenAt(a).localeCompare(takenAt(b)) || a.name.localeCompare(b.name));
}
/** Every photo in the library, newest first, as All Photos shows them. */
export function newestFirst<P extends { name: string; taken?: string; modified: number }>(list: readonly P[]): P[] {
  return [...list].sort((a, b) => takenAt(b).localeCompare(takenAt(a)) || a.name.localeCompare(b.name));
}
/** The month a photo was taken in, as All Photos heads each run of them: "July 2025". */
export function monthOf(p: { taken?: string; modified: number }): string {
  const t = takenAt(p);
  return new Date(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}
/** When a photo was taken, in words: "Monday, 14 July 2025 at 18:22" (in the person's own way of writing dates). */
export function takenWords(taken: string): string {
  const d = new Date(Number(taken.slice(0, 4)), Number(taken.slice(5, 7)) - 1, Number(taken.slice(8, 10)), Number(taken.slice(11, 13)), Number(taken.slice(14, 16)));
  return Number.isNaN(d.getTime()) ? taken : d.toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
/** How a photo was taken, as cameras show it: "ƒ/2.8 · 1/250 s · ISO 200 · 35 mm"; empty when its EXIF says nothing. */
export function settingsLine(info: { fNumber?: number; exposure?: number; iso?: number; focal?: number }): string {
  const out: string[] = [];
  if (info.fNumber) out.push(`ƒ/${info.fNumber}`);
  if (info.exposure) out.push(info.exposure >= 1 ? `${Math.round(info.exposure * 10) / 10} s` : `1/${Math.round(1 / info.exposure)} s`);
  if (info.iso) out.push(`ISO ${info.iso}`);
  if (info.focal) out.push(`${Math.round(info.focal)} mm`);
  return out.join(' · ');
}

/** The keywords on some photos (an album's, or the library's), each once whatever its case, A to Z, with how many have it. */
export function keywordsIn(photos: readonly { keywords?: readonly string[] }[]): { keyword: string; count: number }[] {
  const by = new Map<string, { keyword: string; count: number }>();
  for (const p of photos) for (const k of new Set((p.keywords ?? []).map((x) => x.toLowerCase()))) {
    const at = by.get(k);
    if (at) at.count += 1;
    else by.set(k, { keyword: p.keywords!.find((x) => x.toLowerCase() === k)!, count: 1 });
  }
  return [...by.values()].sort((a, b) => a.keyword.localeCompare(b.keyword, undefined, { sensitivity: 'base' }));
}
/** Whether a photo has a keyword, whatever its case. */
export const hasKeyword = (p: { keywords?: readonly string[] }, keyword: string): boolean => (p.keywords ?? []).some((k) => k.toLowerCase() === keyword.toLowerCase());

/**
 * How a photo is exported (Lightroom Classic's Export dialog, File Settings, Image Sizing and Watermarking): its format,
 * the longest side in pixels (`size` 0: as big as the picture is, up to Photo's largest), for JPEG and WebP its quality,
 * and a text watermark (none when `watermark` is empty): where it sits, its height as a share of the photo's shorter
 * side (percent) and how opaque it is (percent).
 */
export type PictureFormat = 'jpg' | 'png' | 'webp';
/** `same`: what the photo itself is, so a screenshot's small letters stay sharp (`formatOf`). */
export type ExportFormat = PictureFormat | 'same';
export type WatermarkPlace = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left' | 'centre';
export type ExportTo = 'album' | 'folder';
export interface ExportSettings { format: ExportFormat; size: number; quality: number; watermark: string; markPlace: WatermarkPlace; markSize: number; markOpacity: number; /** Beside the photo, or in the folder on this computer last chosen. */ to: ExportTo }
export const EXPORT_DEFAULTS: ExportSettings = { format: 'same', size: 0, quality: 92, watermark: '', markPlace: 'bottom-right', markSize: 4, markOpacity: 70, to: 'album' };
export const WATERMARK_PLACES: readonly { value: WatermarkPlace; label: string }[] = [
  { value: 'bottom-right', label: 'Bottom right' }, { value: 'bottom-left', label: 'Bottom left' }, { value: 'top-right', label: 'Top right' }, { value: 'top-left', label: 'Top left' }, { value: 'centre', label: 'Center' },
];
/** The longest watermark text kept. */
export const MAX_WATERMARK = 80;
/**
 * Where a watermark goes on a `w` × `h` export: its font size in pixels, and the point its text is drawn from with the
 * canvas's text alignment and baseline for it, a margin in from the edge it sits by.
 */
export function watermarkAt(w: number, h: number, s: Pick<ExportSettings, 'markPlace' | 'markSize'>): { font: number; x: number; y: number; align: 'left' | 'right' | 'center'; baseline: 'top' | 'bottom' | 'middle' } {
  const font = Math.max(8, Math.round((Math.min(w, h) * s.markSize) / 100));
  const m = Math.round(font * 0.8);
  switch (s.markPlace) {
    case 'bottom-left': return { font, x: m, y: h - m, align: 'left', baseline: 'bottom' };
    case 'top-right': return { font, x: w - m, y: m, align: 'right', baseline: 'top' };
    case 'top-left': return { font, x: m, y: m, align: 'left', baseline: 'top' };
    case 'centre': return { font, x: w / 2, y: h / 2, align: 'center', baseline: 'middle' };
    default: return { font, x: w - m, y: h - m, align: 'right', baseline: 'bottom' };
  }
}
export const PICTURE_FORMATS: readonly { value: PictureFormat; label: string; type: string }[] = [
  { value: 'jpg', label: 'JPEG', type: 'image/jpeg' }, { value: 'png', label: 'PNG', type: 'image/png' }, { value: 'webp', label: 'WebP', type: 'image/webp' },
];
export const EXPORT_FORMATS: readonly { value: ExportFormat; label: string }[] = [{ value: 'same', label: 'Same as the photo' }, ...PICTURE_FORMATS];
/** The format photo `path` (or a copy of it) is exported in: a PNG or GIF stays sharp as PNG, a camera's raw file becomes a JPEG. */
export function formatOf(s: Pick<ExportSettings, 'format'>, path: string): PictureFormat {
  if (s.format !== 'same') return s.format;
  const ext = /\.([a-z0-9]+)(?:~\d+)?$/i.exec(path)?.[1]?.toLowerCase();
  return ext === 'png' || ext === 'gif' ? 'png' : ext === 'webp' ? 'webp' : 'jpg';
}
export const EXPORT_SIZES: readonly { value: number; label: string }[] = [
  { value: 0, label: 'Full size' }, { value: 3840, label: '3840 px (4K)' }, { value: 2048, label: '2048 px' }, { value: 1600, label: '1600 px' }, { value: 1080, label: '1080 px' },
];
/** Export settings from storage, each kept to what Photo offers. */
export function readExportSettings(v: unknown): ExportSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const format = EXPORT_FORMATS.some((f) => f.value === o.format) ? (o.format as ExportFormat) : EXPORT_DEFAULTS.format;
  const size = EXPORT_SIZES.some((s) => s.value === o.size) ? (o.size as number) : EXPORT_DEFAULTS.size;
  const quality = typeof o.quality === 'number' && Number.isFinite(o.quality) ? Math.round(Math.min(100, Math.max(40, o.quality))) : EXPORT_DEFAULTS.quality;
  const watermark = typeof o.watermark === 'string' ? o.watermark.replace(/[\r\n\t]+/g, ' ').slice(0, MAX_WATERMARK) : '';
  const markPlace = WATERMARK_PLACES.some((p) => p.value === o.markPlace) ? (o.markPlace as WatermarkPlace) : EXPORT_DEFAULTS.markPlace;
  const pct = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(hi, Math.max(lo, v))) : d);
  return { format, size, quality, watermark, markPlace, markSize: pct(o.markSize, 2, 12, EXPORT_DEFAULTS.markSize), markOpacity: pct(o.markOpacity, 10, 100, EXPORT_DEFAULTS.markOpacity), to: o.to === 'folder' ? 'folder' : 'album' };
}
/** The longest side to draw an export at: the size chosen, never more than Photo's largest. */
export const exportMax = (s: ExportSettings, largest: number): number => (s.size > 0 ? Math.min(s.size, largest) : largest);
/** A folder's own name, from its whole path on this computer. */
export const folderName = (folder: string): string => folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || folder;
/** The settings in words, for the Export button's tooltip ("JPEG, 2048 px, quality 92"). */
export function exportWords(s: ExportSettings, /** The one photo it is for. */ path?: string): string {
  const as = path === undefined ? s.format : formatOf(s, path), f = EXPORT_FORMATS.find((x) => x.value === as)!;
  return [f.label, EXPORT_SIZES.find((x) => x.value === s.size)?.label.replace(/ \(.*\)$/, '') ?? 'Full size', ...(as === 'png' ? [] : [`quality ${s.quality}`]), ...(s.watermark.trim() ? ['watermark'] : [])].join(', ');
}

/** A photo's name as shown, from its path: a copy (`album/photo.jpg~1`) is "photo.jpg (copy 1)". */
export function photoName(path: string): string {
  return path.slice(path.indexOf('/') + 1).replace(/~(\d+)$/, ' (copy $1)');
}

/** The name a photo's file has outside Photo: the photo's own, a copy's with its number, ending as its kind (`type`) does. */
export function photoFileName(path: string, type: string): string {
  const [, stem, copy] = /^(.*?)(?:\.[^.~]*)?(?:~(\d+))?$/.exec(path.split('/').pop() ?? '') ?? [];
  const own = /\.([^.~]+)(?:~\d+)?$/.exec(path)?.[1] ?? '';
  const ext = type === 'image/jpeg' ? (/^jpe?g$/i.test(own) ? own : 'jpg') : type.replace('image/', '');
  return `${stem || 'Photo'}${copy ? ` copy ${copy}` : ''}.${ext}`;
}

/** Raw camera files Photo opens (shown by way of the JPEG in them, or Windows' camera codecs). */
export const RAW_EXTENSIONS = ['dng', 'cr2', 'cr3', 'nef', 'nrw', 'arw', 'raf', 'orf', 'rw2', 'pef', 'srw', 'x3f'] as const;
/** Whether a file dropped or chosen is one Photo takes: a picture, or a camera's raw file (often with no type given). */
export function photoFile(f: { name: string; type: string }): boolean {
  if (/^image\/(jpeg|png|webp|gif)$/.test(f.type)) return true;
  const ext = f.name.toLowerCase().split('.').pop() ?? '';
  return (RAW_EXTENSIONS as readonly string[]).includes(ext) || ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext);
}
/** What the file picker offers: pictures and raw files. */
export const PHOTO_ACCEPT = `image/jpeg,image/png,image/webp,image/gif,${RAW_EXTENSIONS.map((e) => `.${e}`).join(',')}`;

/**
 * Smart albums (Lightroom's smart collections, Photos' smart albums): photos from every album that match rules, kept
 * up to date by themselves. Kept as `photos/.smart.json`, a list of `{ name, match: "all" | "any", rules }`, each rule
 * a field and a value (as text, so every rule is edited the same way).
 */
export type SmartField = 'rating' | 'flag' | 'label' | 'keyword' | 'person' | 'edited' | 'raw' | 'copy' | 'year' | 'recent' | 'album';
export interface SmartRule { field: SmartField; value: string }
export interface SmartAlbum { name: string; match: 'all' | 'any'; rules: SmartRule[] }
/** Each field: its words, and the values it offers (none: typed). */
export const SMART_FIELDS: readonly { field: SmartField; name: string; values?: readonly { value: string; label: string }[]; placeholder?: string }[] = [
  { field: 'rating', name: 'Stars at least', values: [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: '★'.repeat(n) })) },
  { field: 'flag', name: 'Flag is', values: [{ value: 'pick', label: 'Picked' }, { value: 'reject', label: 'Rejected' }, { value: 'none', label: 'Not flagged' }] },
  { field: 'label', name: 'Label is', values: [...LABELS.map((l) => ({ value: l.id as string, label: l.name })), { value: 'none', label: 'No label' }] },
  { field: 'keyword', name: 'Keyword is', placeholder: 'beach' },
  { field: 'person', name: 'Person is', placeholder: 'Name' },
  { field: 'edited', name: 'Edited', values: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
  { field: 'raw', name: 'Raw file', values: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
  { field: 'copy', name: 'A copy', values: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
  { field: 'year', name: 'Taken in year', placeholder: '2025' },
  { field: 'recent', name: 'Taken in the last days', placeholder: '30' },
  { field: 'album', name: 'In album', placeholder: 'Album' },
];
export const MAX_SMART = 50, MAX_RULES = 12;
const SMART_KEYS = new Set<string>(SMART_FIELDS.map((f) => f.field));
/** The smart albums in a file's text: names cleaned and unique, rules of known fields only. */
export function parseSmartAlbums(text: string | null): SmartAlbum[] {
  let raw: unknown = [];
  try { raw = text ? JSON.parse(text) : []; } catch { raw = []; }
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.slice(0, MAX_SMART).flatMap((v): SmartAlbum[] => {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    if (!name || seen.has(name.toLowerCase())) return [];
    seen.add(name.toLowerCase());
    const rules = (Array.isArray(o.rules) ? o.rules : []).slice(0, MAX_RULES).flatMap((r): SmartRule[] => {
      const x = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
      return typeof x.field === 'string' && SMART_KEYS.has(x.field) ? [{ field: x.field as SmartField, value: String(x.value ?? '').slice(0, 80) }] : [];
    });
    return [{ name, match: o.match === 'any' ? 'any' : 'all', rules }];
  });
}
export const writeSmartAlbums = (list: readonly SmartAlbum[]): string => `${JSON.stringify(list.map((s) => ({ name: s.name, match: s.match, rules: s.rules.map((r) => ({ field: r.field, value: r.value })) })), null, 2)}\n`;
/** The value a new rule of `field` starts with. */
export const smartDefault = (field: SmartField): string => SMART_FIELDS.find((f) => f.field === field)?.values?.[0]?.value ?? '';
type Matchable = { path: string; name: string; modified: number; taken?: string; rating?: number; flag?: string; label?: string; keywords?: string[]; people?: string[]; edited: boolean; copy?: number };
/** Whether photo `p` matches one rule; a typed rule left empty matches every photo. `now` is in ms. */
export function smartRuleMatches(p: Matchable, r: SmartRule, now: number): boolean {
  const v = r.value.trim().toLowerCase();
  const yes = v !== 'no';
  switch (r.field) {
    case 'rating': return (p.rating ?? 0) >= Number(v || 0);
    case 'flag': return v === 'none' ? !p.flag : p.flag === v;
    case 'label': return v === 'none' ? !p.label : p.label === v;
    case 'keyword': return !v || (p.keywords ?? []).some((k) => k.toLowerCase() === v);
    case 'person': return !v || (p.people ?? []).some((n) => n.toLowerCase() === v);
    case 'edited': return p.edited === yes;
    case 'raw': return /\.(dng|cr2|cr3|nef|nrw|arw|raf|orf|rw2|pef|srw|x3f)(~\d+)?$/i.test(p.path) === yes;
    case 'copy': return !!p.copy === yes;
    case 'year': return !v || takenAt(p).slice(0, 4) === v;
    case 'recent': { const days = Number(v); if (!v || !Number.isFinite(days)) return true; const at = Date.parse(takenAt(p)); return Number.isFinite(at) && now - at <= days * 86_400_000; }
    case 'album': return !v || p.path.slice(0, p.path.indexOf('/')).toLowerCase() === v;
  }
}
/** Whether photo `p` belongs in smart album `s`: all its rules, or any (an album with no rules holds every photo). */
export function inSmartAlbum(p: Matchable, s: SmartAlbum, now: number): boolean {
  if (s.rules.length === 0) return true;
  return s.match === 'any' ? s.rules.some((r) => smartRuleMatches(p, r, now)) : s.rules.every((r) => smartRuleMatches(p, r, now));
}
