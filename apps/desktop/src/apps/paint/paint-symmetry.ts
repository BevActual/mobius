import type { Dab } from './paint-doc';

/**
 * Paint's symmetry (docs/design/paint.md, round 6): each brush or eraser dab is painted again mirrored, or turned
 * round the picture's centre, so one stroke draws a symmetric shape.
 */
export type Symmetry = 'off' | 'mirror' | 'flip' | 'quad' | 'radial6' | 'radial8';

export const SYMMETRIES: readonly { value: Symmetry; label: string }[] = [
  { value: 'off', label: 'No symmetry' },
  { value: 'mirror', label: 'Mirror left and right' },
  { value: 'flip', label: 'Mirror top and bottom' },
  { value: 'quad', label: 'Mirror four ways' },
  { value: 'radial6', label: 'Radial, 6 ways' },
  { value: 'radial8', label: 'Radial, 8 ways' },
];

/** Short words for the toolbar. */
export const SYMMETRY_WORDS: Record<Symmetry, string> = { off: '', mirror: 'Mirror', flip: 'Mirror up and down', quad: 'Mirror 4 ways', radial6: 'Radial 6', radial8: 'Radial 8' };

/** Every dab and its copies, for a picture `w` × `h` (mirrored and turned round its centre). */
export function symmetric(dabs: readonly Dab[], sym: Symmetry, w: number, h: number): Dab[] {
  if (sym === 'off') return [...dabs];
  const cx = w / 2, cy = h / 2;
  const out: Dab[] = [];
  for (const d of dabs) {
    out.push(d);
    if (sym === 'mirror' || sym === 'quad') out.push({ ...d, x: 2 * cx - d.x });
    if (sym === 'flip' || sym === 'quad') out.push({ ...d, y: 2 * cy - d.y });
    if (sym === 'quad') out.push({ ...d, x: 2 * cx - d.x, y: 2 * cy - d.y });
    if (sym === 'radial6' || sym === 'radial8') {
      const n = sym === 'radial6' ? 6 : 8;
      for (let k = 1; k < n; k++) {
        const a = (2 * Math.PI * k) / n, c = Math.cos(a), s = Math.sin(a);
        const dx = d.x - cx, dy = d.y - cy;
        out.push({ ...d, x: cx + dx * c - dy * s, y: cy + dx * s + dy * c });
      }
    }
  }
  return out;
}

/** The guide lines to show, in the picture's pixels: [x1, y1, x2, y2]. */
export function symmetryGuides(sym: Symmetry, w: number, h: number): [number, number, number, number][] {
  const cx = w / 2, cy = h / 2;
  if (sym === 'mirror') return [[cx, 0, cx, h]];
  if (sym === 'flip') return [[0, cy, w, cy]];
  if (sym === 'quad') return [[cx, 0, cx, h], [0, cy, w, cy]];
  if (sym === 'radial6' || sym === 'radial8') {
    const n = sym === 'radial6' ? 6 : 8, r = Math.hypot(w, h) / 2;
    return Array.from({ length: n }, (_, k) => {
      const a = (2 * Math.PI * k) / n - Math.PI / 2;
      return [cx, cy, cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    });
  }
  return [];
}
