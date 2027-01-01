/** Two screenshots compared: where they differ, and the two beside each other as one picture. */

export interface Patch { x: number; y: number; w: number; h: number }
interface Pixels { width: number; height: number; data: Uint8ClampedArray }

/** Pictures are looked at in squares this big. */
const CELL = 8;
/** Changes nearer to each other than this many squares are one change: a word, not its letters. */
const REACH = 2;
const NEAR = 24;

/** The places where two pictures of one size differ, the biggest first, as shares of the picture. */
export function differences(a: Pixels, b: Pixels): Patch[] {
  if (a.width !== b.width || a.height !== b.height) return [];
  const { width, height } = a, across = Math.ceil(width / CELL), down = Math.ceil(height / CELL), changed = new Uint8Array(across * down);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (Math.abs(a.data[i]! - b.data[i]!) > NEAR || Math.abs(a.data[i + 1]! - b.data[i + 1]!) > NEAR || Math.abs(a.data[i + 2]! - b.data[i + 2]!) > NEAR) changed[Math.floor(y / CELL) * across + Math.floor(x / CELL)] = 1;
  }
  const out: Patch[] = [];
  for (let start = 0; start < changed.length; start++) {
    if (changed[start] !== 1) continue;
    changed[start] = 2;
    const todo = [start];
    let left = across, right = 0, top = down, bottom = 0;
    while (todo.length) {
      const at = todo.pop()!, cx = at % across, cy = Math.floor(at / across);
      left = Math.min(left, cx); right = Math.max(right, cx); top = Math.min(top, cy); bottom = Math.max(bottom, cy);
      for (let y = Math.max(0, cy - REACH); y <= Math.min(down - 1, cy + REACH); y++) for (let x = Math.max(0, cx - REACH); x <= Math.min(across - 1, cx + REACH); x++) {
        if (changed[y * across + x] === 1) { changed[y * across + x] = 2; todo.push(y * across + x); }
      }
    }
    const x = left * CELL, y = top * CELL;
    out.push({ x: x / width, y: y / height, w: (Math.min(width, (right + 1) * CELL) - x) / width, h: (Math.min(height, (bottom + 1) * CELL) - y) / height });
  }
  return out.sort((p, q) => q.w * q.h - p.w * p.h);
}

/** The two beside each other, equally high, with a little room between. */
export function besideEachOther(a: { width: number; height: number }, b: { width: number; height: number }): { width: number; height: number; a: Patch; b: Patch } {
  const height = Math.max(1, Math.min(a.height, b.height)), wa = Math.round((a.width * height) / a.height), wb = Math.round((b.width * height) / b.height);
  const room = Math.max(12, Math.round((wa + wb) * 0.012));
  return { width: wa + room + wb, height, a: { x: 0, y: 0, w: wa, h: height }, b: { x: wa + room, y: 0, w: wb, h: height } };
}

export const placesWords = (n: number): string => (n === 0 ? 'They are the same' : n === 1 ? '1 place differs' : `${n} places differ`);
