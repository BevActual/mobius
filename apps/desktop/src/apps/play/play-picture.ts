/** A picture made ready to lie on a game's surfaces: a PNG or JPEG the engine reads, no larger than it shows. */
import { fileAsBase64 } from '../../common/between/file-out';
import { freeName } from './play-format';

/** Dots along its longer side; the engine shows no more (look.rs). */
const MOST_DOTS = 2048;
const MOST_BYTES = 2 * 1024 * 1024;

/** A picture chosen on this computer, or none when it is closed. */
export const pictureHere = (): Promise<File | undefined> => new Promise((done) => {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true });
  const end = (file?: File) => { input.remove(); done(file); };
  input.onchange = () => end(input.files?.[0]);
  input.oncancel = () => end();
  document.body.append(input);
  input.click();
});

/** The name it gets in the game and what is in it. Throws what the person can be told. */
export async function pictureFor(file: File, files: readonly string[]): Promise<{ path: string; base64: string }> {
  const seen = await createImageBitmap(file).catch(() => null);
  if (!seen) throw new Error('That picture could not be read.');
  const by = Math.min(1, MOST_DOTS / Math.max(seen.width, seen.height));
  let blob: Blob | null = by === 1 && file.type === 'image/jpeg' && file.size <= MOST_BYTES ? file : null;
  if (!blob) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(seen.width * by));
    canvas.height = Math.max(1, Math.round(seen.height * by));
    canvas.getContext('2d')!.drawImage(seen, 0, 0, canvas.width, canvas.height);
    const as = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.9));
    blob = await as('image/png');
    if (!blob || blob.size > MOST_BYTES) blob = await as('image/jpeg');
  }
  seen.close();
  if (!blob) throw new Error('That picture could not be made ready for the game.');
  const title = file.name.replace(/\.[a-z0-9]+$/i, ''), end = blob.type === 'image/png' ? 'png' : 'jpg';
  const name = freeName(title, (n) => files.some((f) => f === `pictures/${n}.png` || f === `pictures/${n}.jpg`));
  return { path: `pictures/${name}.${end}`, base64: await fileAsBase64(new File([blob], `${name}.${end}`, { type: blob.type })) };
}
