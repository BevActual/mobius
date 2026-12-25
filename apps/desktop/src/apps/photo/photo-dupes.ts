/**
 * Finding duplicates, as Apple Photos' Duplicates album: each photo reduced to a 64-bit difference hash (a 9 × 8 grey
 * picture, each bit whether a pixel is brighter than the one to its right), and photos whose hashes differ in only a
 * few bits grouped together. The same picture saved twice, resized or recompressed, lands in one group; a different
 * shot of the same scene usually does not.
 */

/** The hash of a grey picture `w` × `h` (one value 0 to 255 a pixel): 16 hex digits. */
export function dHash(grey: ArrayLike<number>, w: number, h: number): string {
  // Averaged down to 9 × 8.
  const small: number[] = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) {
    const x0 = Math.floor((x * w) / 9), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / 9));
    const y0 = Math.floor((y * h) / 8), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / 8));
    let sum = 0, n = 0;
    for (let yy = y0; yy < Math.min(h, y1); yy++) for (let xx = x0; xx < Math.min(w, x1); xx++) { sum += grey[yy * w + xx]!; n++; }
    small.push(n ? sum / n : 0);
  }
  let hex = '';
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) byte = (byte << 1) | (small[y * 9 + x]! > small[y * 9 + x + 1]! ? 1 : 0);
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/** Grey values of RGBA pixels (ITU-R BT.601 weights). */
export function greyOf(rgba: ArrayLike<number>, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = Math.round(0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!);
  return out;
}

/** How many bits two hashes differ in. */
export function distance(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < 16; i += 4) {
    let x = parseInt(a.slice(i, i + 4), 16) ^ parseInt(b.slice(i, i + 4), 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

/** At most this many bits apart, two photos are taken for the same picture. */
export const SAME_PICTURE = 5;

/**
 * Groups of two or more photos that look the same, each group in the order given, groups in the order of their first
 * photo. A photo with no hash (unreadable) is left out. Copies (`photo.jpg~1`) are the person's own versions and are
 * never offered.
 */
export function duplicateGroups<T extends { path: string }>(photos: readonly T[], hashOf: (p: T) => string | null | undefined, within = SAME_PICTURE): T[][] {
  const list = photos.filter((p) => !/~\d+$/.test(p.path) && hashOf(p));
  const parent = list.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i]!)));
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    if (distance(hashOf(list[i]!)!, hashOf(list[j]!)!) <= within) parent[root(j)] = root(i);
  }
  const groups = new Map<number, T[]>();
  list.forEach((p, i) => { const r = root(i); groups.set(r, [...(groups.get(r) ?? []), p]); });
  return [...groups.values()].filter((g) => g.length > 1);
}
