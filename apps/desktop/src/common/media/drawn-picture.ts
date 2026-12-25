/**
 * Pictures Office can't be counted on to show (an SVG drawing, WebP, AVIF, BMP), drawn as PNGs: how they go into a
 * Word or PowerPoint file, and how a drawing is kept where a picture is wanted.
 */

/** A picture drawn as a PNG (base64), and the size it is shown at, in pixels. */
export interface DrawnPicture { png: string; w: number; h: number }

const OFFICE_READS = /^data:image\/(png|jpe?g|gif)[;,]/i;

/** The size to draw a picture `w` by `h` at: a drawing (SVG) 3000 pixels on its long side, sharp at any size on paper; a photo as it is, up to that. */
export function drawnSize(w: number, h: number, vector: boolean): { w: number; h: number } {
  const by = vector ? 3000 / Math.max(w, h) : Math.min(1, 3000 / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * by)), h: Math.max(1, Math.round(h * by)) };
}

/** The picture at `url` drawn as a PNG (a `data:` address), and the size it was; null when it can't be read. */
export async function drawnAsPng(url: string): Promise<{ url: string; w: number; h: number } | null> {
  const img = new Image();
  img.src = url;
  if (!(await img.decode().then(() => true, () => false)) || !img.naturalWidth || !img.naturalHeight) return null;
  const size = drawnSize(img.naturalWidth, img.naturalHeight, url.startsWith('data:image/svg'));
  const canvas = document.createElement('canvas');
  canvas.width = size.w;
  canvas.height = size.h;
  canvas.getContext('2d')?.drawImage(img, 0, 0, size.w, size.h);
  return { url: canvas.toDataURL('image/png'), w: img.naturalWidth, h: img.naturalHeight };
}

/** The pictures among `refs` that Office can't show, drawn, by the link they go by. `read` gives a picture's `data:` address. */
export async function picturesForOffice(refs: readonly string[], read: (ref: string) => Promise<string | null>): Promise<Record<string, DrawnPicture>> {
  const out: Record<string, DrawnPicture> = {};
  for (const ref of new Set(refs)) {
    const url = await read(ref);
    if (!url || !url.startsWith('data:image/') || OFFICE_READS.test(url)) continue;
    const drawn = await drawnAsPng(url);
    if (drawn) out[ref] = { png: drawn.url.slice(drawn.url.indexOf(',') + 1), w: drawn.w, h: drawn.h };
  }
  return out;
}
