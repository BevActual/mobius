/* Pictures as the makers of people read and write them, which also works away from the window (play-people.worker.ts): there is no <img> there, and no canvas of a page. */
import { bytesOf } from '../../common/media/bytes-of';

/** The picture at an address, which may be one that holds it itself. */
export async function pictureAt(url: string): Promise<ImageBitmap> {
  const own = /^data:([^;,]*)[^,]*;base64,(.*)$/s.exec(url);
  // The window's rules do not let one that holds itself be fetched.
  if (own) return createImageBitmap(new Blob([bytesOf(own[2]!)], { type: own[1] }));
  const got = await fetch(url);
  if (!got.ok) throw new Error(`A picture that Mobius brings could not be read (${got.status}).`);
  return createImageBitmap(await got.blob());
}
export const asDataUrl = (blob: Blob): Promise<string> => new Promise((done, no) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.onerror = () => no(new Error('A picture could not be made.')); r.readAsDataURL(blob); });
