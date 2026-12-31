// A part of a photo (its sky, its subject, a painted place) as a small picture: where it is, and that piece of the photo.
import { brushMask, gridMask, weightAt, type Area, type MaskGrid } from './photo-edit';

export interface Box { x: number; y: number; w: number; h: number }
const SIDE = 48;

/** How much of the picture a found part covers, 0 to 1. */
export function gridShare(grid: MaskGrid): number {
  let n = 0;
  for (const v of grid.data) if (v >= 128) n++;
  return grid.data.length ? n / grid.data.length : 0;
}

/** The box round where an area works, as shares of the picture; null for all of it, and for a part with nothing in it yet. */
export function partBox(area: Area): Box | null {
  if (area.kind === 'all') return null;
  const mask = area.kind === 'brush' ? brushMask(area.strokes, SIDE, SIDE) : area.kind === 'subject' || area.kind === 'sky' ? gridMask(area.grid, SIDE, SIDE) : null;
  let x0 = SIDE, y0 = SIDE, x1 = -1, y1 = -1;
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const v = mask ? mask[y * SIDE + x]! : weightAt(area, (x + 0.5) / SIDE, (y + 0.5) / SIDE);
    if ((area.invert ? 1 - v : v) < 0.5) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x: x0 / SIDE, y: y0 / SIDE, w: (x1 + 1 - x0) / SIDE, h: (y1 + 1 - y0) / SIDE };
}

/** The piece of a `width` × `height` picture that fills a tile `aspect` wide for its height, about the middle of `box`. */
export function cutFor(box: Box | null, width: number, height: number, aspect: number): Box {
  const b = box ?? { x: 0, y: 0, w: 1, h: 1 };
  // As much of the part as fills the tile, never a sliver too small to know.
  let w = Math.max(b.w * width, width * 0.18), h = Math.max(b.h * height, height * 0.18);
  if (w / h > aspect) w = h * aspect; else h = w / aspect;
  if (w > width) { w = width; h = w / aspect; }
  if (h > height) { h = height; w = h * aspect; }
  const cx = (b.x + b.w / 2) * width, cy = (b.y + b.h / 2) * height;
  return { x: Math.min(width - w, Math.max(0, cx - w / 2)), y: Math.min(height - h, Math.max(0, cy - h / 2)), w, h };
}

/** That piece of the photo as a picture for the tile. */
export function partPicture(from: HTMLCanvasElement, box: Box | null): string {
  const c = document.createElement('canvas');
  c.width = 144; c.height = 104;
  const cut = cutFor(box, from.width, from.height, c.width / c.height);
  c.getContext('2d')!.drawImage(from, cut.x, cut.y, cut.w, cut.h, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

/** How light pixels are on the whole, 0 to 255. */
export function lightOf(rgba: Uint8ClampedArray): number {
  let sum = 0;
  for (let i = 0; i < rgba.length; i += 4) sum += 0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!;
  return rgba.length ? sum / (rgba.length / 4) : 255;
}
/** Under this, what the bar lies over is dark, and its glass goes dark with it. */
export const DARK_UNDER = 96;
