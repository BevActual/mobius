// A picture moved and zoomed inside its frame by hand. A publication keeps `zoom` and `focus`; what the pointer moves is
// where the picture lies, so these go from one to the other. Lengths are in the frame's own unit (millimetres).
import type { PubItem } from './publish-format';

export type Crop = Pick<PubItem, 'zoom' | 'focus'>;
type Framed = Pick<PubItem, 'w' | 'h' | 'fit' | 'zoom' | 'focus'>;
interface Size { w: number; h: number }

export const MOST_ZOOM = 5;
const within = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

/** How big the picture is drawn at a zoom: it covers its frame (or fits inside it), then is scaled. */
function drawn(it: Framed, picture: Size, zoom: number): Size {
  const by = [it.w / picture.w, it.h / picture.h] as const;
  const scale = (it.fit === 'fit' ? Math.min(...by) : Math.max(...by)) * zoom;
  return { w: picture.w * scale, h: picture.h * scale };
}

/** Where the whole picture lies, from the frame's top left: what `pictureLook` draws, the part outside the frame too. */
export function pictureBox(it: Framed, picture: Size): { x: number; y: number; w: number; h: number } {
  const size = drawn(it, picture, it.zoom ?? 1);
  // `+ 0`: nothing to the left of the frame is 0, not -0.
  return { x: (it.focus?.x ?? 0.5) * (it.w - size.w) + 0, y: (it.focus?.y ?? 0.5) * (it.h - size.h) + 0, ...size };
}

/** The focus that puts the picture's edge at `x`, `y`; an edge never comes inside the frame. A side with no room to move stays. */
function focusAt(it: Framed, size: Size, x: number, y: number): { x: number; y: number } {
  const along = (at: number, room: number, was: number) => (Math.abs(room) < 0.01 ? was : Math.round(within(at / room, 0, 1) * 1000) / 1000);
  return { x: along(x, it.w - size.w, it.focus?.x ?? 0.5), y: along(y, it.h - size.h, it.focus?.y ?? 0.5) };
}

/** The picture dragged by `dx`, `dy` inside its frame. */
export function panned(it: Framed, picture: Size, dx: number, dy: number): Crop {
  const box = pictureBox(it, picture);
  return { zoom: it.zoom, focus: focusAt(it, box, box.x + dx, box.y + dy) };
}

/** The picture zoomed by `by`, with what is under `at` (from the frame's top left; its middle when left out) staying there. */
export function zoomed(it: Framed, picture: Size, by: number, at = { x: it.w / 2, y: it.h / 2 }): Crop {
  const zoom = Math.round(within((it.zoom ?? 1) * by, 1, MOST_ZOOM) * 100) / 100;
  const box = pictureBox(it, picture);
  const size = drawn(it, picture, zoom);
  const grown = size.w / box.w;
  return { zoom: zoom > 1 ? zoom : undefined, focus: focusAt(it, size, at.x - (at.x - box.x) * grown, at.y - (at.y - box.y) * grown) };
}
