/** Merge to Panorama off the page's thread, so the window stays live while the shots are joined (see photo-pano.ts). */
import type { Rgb } from './photo-hdr';
import { coveredBox, stitch, type Projection } from './photo-pano';

self.onmessage = (e: MessageEvent<{ id: number; shots: Rgb[]; projection: Projection }>) => {
  const { id, shots, projection } = e.data;
  try {
    const pano = stitch(shots, projection);
    const box = coveredBox(pano);
    (self as unknown as Worker).postMessage({ id, pano: { w: pano.w, h: pano.h, rgba: pano.rgba, placed: pano.placed }, box }, [pano.rgba.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: (err as Error).message });
  }
};
