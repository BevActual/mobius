/** A picture from a film's footage, read whole; its pixels can be read back, as a clip's can (the files come from another address on Windows). */
export async function loadPicture(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  try { await img.decode(); } catch { throw new Error('A picture in the cut cannot be read.'); }
  return img;
}
/** What a shot shows: a playing clip, or a picture that stands still. */
export type Shown = HTMLVideoElement | HTMLImageElement;
/** How large it is, 0 while it is not read. */
export const sizeOf = (of: Shown): { w: number; h: number } => ('videoWidth' in of ? { w: of.videoWidth, h: of.videoHeight } : { w: of.naturalWidth, h: of.naturalHeight });
