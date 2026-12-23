/** Cropping a picture without changing its file: what is cut from each side, in percent, as Word and PowerPoint count it. */

/** What is cut from the left, top, right and bottom, in percent of the whole picture. */
export type PictureCrop = readonly [number, number, number, number];

/** The least of a picture a crop leaves, in percent. */
const LEAST = 5;
export const within = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
export const tenth = (v: number) => Math.round(v * 10) / 10;

/** A crop read from a file, made safe; null when it cuts nothing, or leaves nothing. */
export function pictureCrop(sides: unknown): PictureCrop | null {
  if (!Array.isArray(sides) || sides.length !== 4 || !sides.every((v) => typeof v === 'number' && v >= 0 && v <= 100)) return null;
  const [l, t, r, b] = (sides as number[]).map(tenth) as [number, number, number, number];
  return l + r <= 100 - LEAST && t + b <= 100 - LEAST && l + t + r + b > 0 ? [l, t, r, b] : null;
}

/** A side or corner of the crop dragged by `dx`, `dy` (percent of the whole picture); `move` slides it over the picture. */
export function dragCrop(crop: PictureCrop, grip: string, dx: number, dy: number): PictureCrop {
  let [l, t, r, b] = crop;
  if (grip === 'move') {
    const x = within(dx, -l, r), y = within(dy, -t, b);
    return [l + x, t + y, r - x, b - y];
  }
  if (grip.includes('w')) l = within(l + dx, 0, 100 - LEAST - r);
  if (grip.includes('e')) r = within(r - dx, 0, 100 - LEAST - l);
  if (grip.includes('n')) t = within(t + dy, 0, 100 - LEAST - b);
  if (grip.includes('s')) b = within(b - dy, 0, 100 - LEAST - t);
  return [l, t, r, b];
}

/** The part of a picture that is kept, drawn on its own (for a web page to send): a `data:` address. Null when it can't be read. */
export async function croppedPicture(url: string, crop: PictureCrop): Promise<string | null> {
  const img = new Image();
  img.src = url;
  if (!(await img.decode().then(() => true, () => false)) || !img.naturalWidth) return null;
  const [l, t, r, b] = crop, { naturalWidth: w, naturalHeight: h } = img;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((w * (100 - l - r)) / 100));
  canvas.height = Math.max(1, Math.round((h * (100 - t - b)) / 100));
  canvas.getContext('2d')?.drawImage(img, (-w * l) / 100, (-h * t) / 100, w, h);
  // A photo stays a photo: as a PNG it would be many times its size.
  return /^data:image\/jpe?g/i.test(url) ? canvas.toDataURL('image/jpeg', 0.92) : canvas.toDataURL('image/png');
}
