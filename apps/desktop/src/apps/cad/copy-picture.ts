/** Pictures onto the clipboard, to paste on a slide, in a doc or in a message. */

/** Puts a PNG on the clipboard; false when it could not. Called straight from a click: the clipboard takes a promised picture only while the click is fresh. */
export async function copyPicture(png: Promise<Blob>): Promise<boolean> {
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); return true; } catch { return false; }
}

/** A canvas as it is at this moment. */
export const canvasPicture = (c: HTMLCanvasElement): Promise<Blob> => new Promise((done, failed) => { c.toBlob((b) => (b ? done(b) : failed(new Error('The picture could not be made.'))), 'image/png'); });

/** An SVG drawn as a PNG, 2400 pixels along its longer side. */
export async function svgPicture(svg: string, { w, h }: { w: number; h: number }): Promise<Blob> {
  const image = new Image();
  // Not `decode()`: it waits for the window's next frame, and a window where nothing moves may not draw one for seconds.
  await new Promise<void>((done, failed) => { image.onload = () => done(); image.onerror = () => failed(new Error('The picture could not be made.')); image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
  const grow = 2400 / Math.max(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * grow);
  canvas.height = Math.round(h * grow);
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvasPicture(canvas);
}

/** A picture as a `data:` address. */
export const dataUrl = (b: Blob): Promise<string> => new Promise((done, failed) => { const r = new FileReader(); r.onload = () => done(r.result as string); r.onerror = () => failed(new Error('The picture could not be read.')); r.readAsDataURL(b); });
