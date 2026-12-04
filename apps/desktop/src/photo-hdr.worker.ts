/** Merge to HDR off the page's thread, so the window stays live while the shots are fused (see photo-hdr.ts). */
import { mergeHdr, type Rgb } from './photo-hdr';

self.onmessage = (e: MessageEvent<{ id: number; shots: Rgb[]; align: boolean }>) => {
  const { id, shots, align } = e.data;
  const { picture, shifts } = mergeHdr(shots, align);
  (self as unknown as Worker).postMessage({ id, picture, shifts }, [picture.data.buffer]);
};
