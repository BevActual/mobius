/** A picture painted again off the page's thread, so the window stays live while it is watched (see paint-by-hand.ts). */
import { Painting, type PaintingOptions } from './paint-by-hand';

/** Each look at it: long enough to get somewhere, short enough to see the strokes land. A large picture takes longer to show. */
const turn = (pixels: number): number => Math.min(400, 80 + pixels / 30_000);
self.onmessage = (e: MessageEvent<{ picture: Uint8ClampedArray; width: number; height: number; options: PaintingOptions }>) => {
  const { picture, width, height, options } = e.data;
  const painting = new Painting(picture, width, height, options), to = self as unknown as Worker;
  while (!painting.done) {
    const at = painting.next(turn(width * height));
    if (!at) continue;
    const pixels = painting.part(at);
    to.postMessage({ at, pixels, progress: painting.progress }, [pixels.buffer]);
  }
  to.postMessage({ done: true });
};
