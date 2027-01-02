import { applyEdits, base64ToBytes, correctLens, coverScale, heal, isPlainLens, parseEdits, placedSize, plainGeometry, turnedSize, unedited, type Geometry, type Lens, type PhotoEdits, type Spot } from './photo-edit';
import { PICTURE_FORMATS, formatOf, photoFileName, watermarkAt, type ExportSettings, type PictureFormat } from './photo-view';

/** Draws photos with their edits, for the Photo app and for other apps that take one (`editedPhoto`). */

/** Reads a photo and its edits; `small` answers a raw file with the little picture in it, which is quick. */
export type ReadPhoto = (path: string, small?: boolean) => ReturnType<NonNullable<typeof window.mobius.photos>['read']> | undefined;

/** The largest a photo is drawn to leave Photo, on its long side. */
export const EXPORT_MAX = 6000;

/** Draws a picture turned, flipped, straightened and cropped (unless `uncropped`), then adjusted, no bigger than `max`. */
export function render(img: HTMLImageElement, max: number, edits: PhotoEdits | null, uncropped = false, placed?: Placed_): HTMLCanvasElement {
  const g: Geometry = edits?.geometry ?? plainGeometry();
  const crop = uncropped ? { x: 0, y: 0, w: 1, h: 1 } : g.crop;
  const [fw, fh] = turnedSize(img.naturalWidth, img.naturalHeight, g.turns);
  const scale = Math.min(1, max / Math.max(fw * crop.w, fh * crop.h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(fw * crop.w * scale));
  c.height = Math.max(1, Math.round(fh * crop.h * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  const W = fw * scale, H = fh * scale;
  ctx.translate(-crop.x * W, -crop.y * H);
  ctx.translate(W / 2, H / 2);
  ctx.rotate((g.straighten * Math.PI) / 180);
  const s = coverScale(W, H, g.straighten);
  ctx.scale(g.flip ? -s : s, s);
  ctx.rotate((-g.turns * Math.PI) / 2);
  const iw = img.naturalWidth * scale, ih = img.naturalHeight * scale;
  ctx.drawImage(lensed(retouched(img, iw, ih, edits?.retouch), iw, ih, edits?.lens), -iw / 2, -ih / 2, iw, ih);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (edits && edits.adjustments.length > 0) {
    const data = ctx.getImageData(0, 0, c.width, c.height);
    applyEdits(data.data, c.width, c.height, edits);
    ctx.putImageData(data, 0, 0);
  }
  // Pictures placed over it, on the cropped picture only (while cropping, the whole one shows without them).
  if (edits?.images?.length && placed && !uncropped) {
    for (const p of edits.images) {
      const pic = placed.get(p.file);
      if (p.hidden || !pic || p.opacity <= 0) continue;
      const [w, h] = placedSize(p, c.width, c.height, pic.naturalWidth, pic.naturalHeight);
      ctx.save();
      ctx.globalAlpha = p.opacity;
      ctx.globalCompositeOperation = p.blend === 'normal' ? 'source-over' : p.blend;
      ctx.translate(p.x * c.width, p.y * c.height);
      ctx.rotate((p.turn * Math.PI) / 180);
      ctx.drawImage(pic, -w / 2, -h / 2, w, h);
      ctx.restore();
    }
  }
  return c;
}

/** Pictures placed over photos, by album and file, read once while the app is open. */
export type Placed_ = ReadonlyMap<string, HTMLImageElement>;
const PLACED = new Map<string, Promise<HTMLImageElement | null>>();
/** The pictures `edits` places over a photo in `album`, by file name; any that can't be read are left out. */
export async function placedFor(edits: PhotoEdits | null, album: string, read: ReadPhoto): Promise<Map<string, HTMLImageElement>> {
  const out = new Map<string, HTMLImageElement>();
  for (const file of new Set((edits?.images ?? []).map((p) => p.file))) {
    const key = `${album}/${file}`;
    let got = PLACED.get(key);
    if (!got) {
      got = Promise.resolve().then(() => read(key)).then((r) => (r && 'dataUrl' in r ? loadImage(r.dataUrl) : null)).catch(() => null);
      PLACED.set(key, got);
    }
    const pic = await got;
    if (pic) out.set(file, pic); else PLACED.delete(key);
  }
  return out;
}

/** Lets go of a placed picture (`album/file`) that was deleted. */
export const forgetPlaced = (where: string): void => { PLACED.delete(where); };

/** The photo as it came at `width` × `height`, its spots filled (Retouch); the photo itself when it has none. */
export function retouched(img: HTMLImageElement, width: number, height: number, spots: readonly Spot[] | undefined): CanvasImageSource {
  if (!spots?.length) return img;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  heal(data.data, c.width, c.height, spots);
  ctx.putImageData(data, 0, 0);
  return c;
}

/** The picture (`width` × `height`) with its lens corrections made, or as it was when it has none. */
function lensed(pic: CanvasImageSource, width: number, height: number, lens: Lens | undefined): CanvasImageSource {
  if (isPlainLens(lens)) return pic;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(pic, 0, 0, c.width, c.height);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  data.data.set(correctLens(data.data, c.width, c.height, lens!));
  ctx.putImageData(data, 0, 0);
  return c;
}

export const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const i = new Image();
  i.onload = () => resolve(i);
  i.onerror = () => reject(new Error('This picture could not be opened.'));
  i.src = src;
});


/** Stamps the export's text watermark on a drawn photo (Lightroom Classic's Watermarking): white, with a soft shadow so
 * it reads on light and dark alike. */
function stamp(c: HTMLCanvasElement, s: ExportSettings): void {
  const text = s.watermark.trim();
  const g = c.getContext('2d');
  if (!text || !g) return;
  const at = watermarkAt(c.width, c.height, s);
  g.save();
  g.globalAlpha = s.markOpacity / 100;
  g.font = `600 ${at.font}px Inter, system-ui, sans-serif`;
  g.textAlign = at.align;
  g.textBaseline = at.baseline;
  g.shadowColor = 'rgba(0, 0, 0, 0.45)';
  g.shadowBlur = Math.max(2, at.font / 8);
  g.fillStyle = '#ffffff';
  g.fillText(text, at.x, at.y, c.width - at.font * 1.6);
  g.restore();
}
/** A drawn photo as the export settings say, watermarked if it has one: its file's data (base64) and extension. */
export function encode(c: HTMLCanvasElement, s: ExportSettings, path: string): { data: string; ext: PictureFormat } {
  stamp(c, s);
  const ext = formatOf(s, path), type = PICTURE_FORMATS.find((f) => f.value === ext)!.type;
  return { data: c.toDataURL(type, s.quality / 100).replace(/^data:[^,]*,/, ''), ext };
}

/** The largest a copied photo is on its long side: a PNG of it stays under the 20 MB Slides takes. */
export const COPY_MAX = 2560;

const blobOf = (c: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob>((done, failed) => c.toBlob((b) => (b ? done(b) : failed(new Error('The picture could not be made.'))), type, quality));

/** Whether any of a drawn picture is see-through, which JPEG cannot keep. */
function seeThrough(c: HTMLCanvasElement): boolean {
  const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 255) return true;
  return false;
}

/** Photo `path` (`album/photo.jpg`, or `album/photo.jpg~2` for a copy) read and drawn with its edits. */
export async function drawPhoto(path: string, max: number, read: ReadPhoto, small = false): Promise<HTMLCanvasElement> {
  const got = await read(path, small);
  if (!got || !('dataUrl' in got)) throw new Error(got?.message ?? 'Photo is not available.');
  const edits = parseEdits(got.edits);
  return render(await loadImage(got.dataUrl), max, edits, false, await placedFor(edits, path.split('/')[0] ?? '', read));
}

/**
 * Photo `path` as a file for another app, looking as it does in Photo. One with no edits is its own file, untouched; any
 * other is drawn with its edits as a JPEG, or a PNG when part of it is see-through. `max` is the longest side wanted: a
 * small one (up to 480) is quick enough for a list of little pictures. Fails with the reason, in words.
 */
export async function editedPhoto(path: string, { max }: { max?: number } = {}): Promise<File> {
  const read: ReadPhoto = (p, small) => window.mobius.photos?.read(p, small);
  if (max === undefined) {
    const got = await read(path);
    if (!got || !('dataUrl' in got)) throw new Error(got?.message ?? 'Photo is not available.');
    if (unedited(parseEdits(got.edits))) {
      const [, type = 'image/jpeg', data = ''] = /^data:([^;,]*)[^,]*,(.*)$/s.exec(got.dataUrl) ?? [];
      return new File([(base64ToBytes(data) ?? new Uint8Array()) as Uint8Array<ArrayBuffer>], photoFileName(path, type), { type });
    }
  }
  const c = await drawPhoto(path, max ?? EXPORT_MAX, read, max !== undefined && max <= 480);
  const blob = await blobOf(c, seeThrough(c) ? 'image/png' : 'image/jpeg', 0.92);
  return new File([blob], photoFileName(path, blob.type), { type: blob.type });
}

/** Puts a drawn photo on the clipboard. The picture is promised to it, which takes one only while the click is fresh. */
export const copyPicture = (drawn: Promise<HTMLCanvasElement>): Promise<void> =>
  navigator.clipboard.write([new ClipboardItem({ 'image/png': drawn.then((c) => blobOf(c, 'image/png')) })]);
