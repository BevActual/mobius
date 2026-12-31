// Sizes, icons and small pieces that several parts of Photo use.
import { type Label, LABELS, parseEdits } from '../photo-edit';
import type { PhotosState } from '../usePhotos';
import { loadImage, placedFor, render } from '../photo-file';
import type { DrawPhoto } from '../PhotoPrint';


/** Holding the backslash key also shows the original, as in Lightroom; M is Photos' key. */
export const HOLD_ALSO = ['\\'] as const;
export const PREVIEW_MAX = 1600;
/** Paint's largest side. */
export const PAINT_MAX = 8192;
export const THUMB_MAX = 480;
export const ZOOM_KEY = 'mobius.photos.zoom';
export const SHOW_KEY = 'mobius.photos.showing';
export const STAR = 'M10 3.2l2.050 4.300 4.700.6-3.450 3.250.88 4.650L10 13.700 5.820 16l.88-4.650L3.250 8.100l4.700-.6z';
export const FLAG = 'M5.5 17V3.5h8l-1.5 3 1.5 3h-8';
/** A photo's stars and flag in words, for its tile's name. */
export const markLabel = (p: { rating?: number; flag?: 'pick' | 'reject'; label?: Label }) => [p.flag === 'pick' ? 'Pick' : p.flag === 'reject' ? 'Rejected' : '', p.rating ? `${p.rating} ${p.rating === 1 ? 'star' : 'stars'}` : '', p.label ? `${LABELS.find((l) => l.id === p.label)?.name} label` : ''].filter(Boolean).join(', ');
/** Base64 of bytes, in chunks so a big picture doesn't overflow the call stack. */
export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export const GROUPS_KEY = 'mobius.photos.closed';
export const ALL_KEY = 'mobius.photos.allSettings';

export const Icon = ({ d, fill }: { d: string; fill?: boolean }) => (
  <svg viewBox="0 0 20 20" aria-hidden="true" data-fill={fill || undefined}><path d={d} /></svg>
);
export const PLUS = 'M10 4v12M4 10h12';
export const CLOSE = 'M6 6l8 8M14 6l-8 8';
export const TRASH = 'M4.5 6h11M8 6V4.5h4V6M6 6l.8 10h6.4L14 6M8.5 9v4.5M11.5 9v4.5';
/** What a photo dragged from the grid carries: its path, so an album in the sidebar can take it. */
export const DRAG_TYPE = 'application/x-mobius-photo';
/** Whether to open Print: Ctrl+P, when nothing is being typed. */
export const printKey = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p' && !typing(e.target);
/** Draws photos for Print: with their edits, from the small copy for the preview. */
export const drawerFor = (read: PhotosState['read']): DrawPhoto => async (path, max, small) => {
  const file = await read(path, small)?.catch(() => null);
  if (!file || !('dataUrl' in file)) return null;
  const img = await loadImage(file.dataUrl).catch(() => null);
  if (!img) return null;
  const edits = parseEdits(file.edits);
  const placed = edits.images ? await placedFor(edits, path.split('/')[0] ?? '', read) : undefined;
  const c = render(img, max, edits, false, placed);
  return { url: c.toDataURL('image/jpeg', 0.92), w: c.width, h: c.height };
};
export const typing = (t: EventTarget | null) => t instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);

/** Where an adjustment applies (painted strokes, or a found subject or sky) shown tinted over the picture as it is
 * shown (`pic`), in the canvas's own colour. */
export function drawMask(c: HTMLCanvasElement, pic: HTMLCanvasElement, maskOf: (w: number, h: number) => Float32Array) {
  const k = Math.min(1, 600 / Math.max(1, pic.width, pic.height));
  const w = Math.max(1, Math.round(pic.width * k)), h = Math.max(1, Math.round(pic.height * k));
  c.width = w; c.height = h;
  const mask = maskOf(w, h);
  const ctx = c.getContext('2d')!;
  const out = ctx.createImageData(w, h);
  const tone = getComputedStyle(c).color.match(/\d+(\.\d+)?/g)?.map(Number) ?? [220, 60, 60];
  for (let i = 0; i < mask.length; i++) {
    out.data[i * 4] = tone[0]!; out.data[i * 4 + 1] = tone[1]!; out.data[i * 4 + 2] = tone[2]!;
    out.data[i * 4 + 3] = Math.round(mask[i]! * 115);
  }
  ctx.putImageData(out, 0, 0);
}

/** Pixels as a PNG, base64. */
export function pngOf(pixels: Uint8ClampedArray, w: number, h: number): string {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  const out = ctx.createImageData(w, h);
  out.data.set(pixels);
  ctx.putImageData(out, 0, 0);
  return c.toDataURL('image/png').replace(/^data:[^,]*,/, '');
}
/** What the editor's panel shows. Snapshots are one of them only where Photo has no side bar; elsewhere they are a panel of their own. */
export type Tab = 'adjust' | 'filters' | 'crop' | 'retouch' | 'fill' | 'snapshots';
/** Photo's tabs in the top bar (View is the shell's): Library over an album, Edit over a photo, and Export (making
 * things from photos: a slideshow, a print, an HDR or a panorama) beside either. */
export const LIBRARY_TAB = { id: 'library', label: 'Library', key: 'L' } as const;
export const EDIT_TAB = { id: 'edit', label: 'Edit', key: 'E' } as const;
export const OUTPUT_TAB = { id: 'export', label: 'Export', key: 'X' } as const;
