/**
 * Tolerances on CAD's drawings: how far off a size may be, written as workshops write it. A fit (`H7` for a hole, `g6`
 * for a shaft) is worked out for the size from ISO 286; ± and separate limits are taken as typed; what has none of its
 * own keeps to the drawing's general tolerance (ISO 2768-1).
 */
import type { DrawingSetup } from './cad-format';

/** How far over and under the size it may be, in mm. */
export interface Limits { up: number; down: number }

/** The sizes the tables' columns go up to, mm. */
const UP_TO = [3, 6, 10, 18, 30, 50, 80, 120, 180, 250, 315, 400, 500];
/** ISO 286-1: how wide each grade is, in micrometers, a column a size range. */
const GRADES: Record<number, number[]> = {
  6: [6, 8, 9, 11, 13, 16, 19, 22, 25, 29, 32, 36, 40], 7: [10, 12, 15, 18, 21, 25, 30, 35, 40, 46, 52, 57, 63], 8: [14, 18, 22, 27, 33, 39, 46, 54, 63, 72, 81, 89, 97],
  9: [25, 30, 36, 43, 52, 62, 74, 87, 100, 115, 130, 140, 155], 10: [40, 48, 58, 70, 84, 100, 120, 140, 160, 185, 210, 230, 250], 11: [60, 75, 90, 110, 130, 160, 190, 220, 250, 290, 320, 360, 400],
};
/** Shafts under the size, by their upper limit; and over it, by their lower one (k: grades 6 and 7). */
const UNDER: Record<string, number[]> = {
  d: [20, 30, 40, 50, 65, 80, 100, 120, 145, 170, 190, 210, 230], f: [6, 10, 13, 16, 20, 25, 30, 36, 43, 50, 56, 62, 68], g: [2, 4, 5, 6, 7, 9, 10, 12, 14, 15, 17, 18, 20], h: UP_TO.map(() => 0),
};
const OVER: Record<string, number[]> = {
  k: [0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 5], m: [2, 4, 6, 7, 8, 9, 11, 13, 15, 17, 20, 21, 23], n: [4, 8, 10, 12, 15, 17, 20, 23, 27, 31, 34, 37, 40], p: [6, 12, 15, 18, 22, 26, 32, 37, 43, 50, 56, 62, 68],
};
/** The fits the field offers, and what each is for. */
export const FITS: readonly { fit: string; says: string }[] = [
  { fit: 'H7', says: 'Hole for a close fit' }, { fit: 'H8', says: 'Hole for a running fit' }, { fit: 'H11', says: 'Hole with plenty of room' },
  { fit: 'h6', says: 'Shaft that slides in by hand' }, { fit: 'g6', says: 'Shaft that turns or slides freely' }, { fit: 'f7', says: 'Shaft that runs with oil' }, { fit: 'd9', says: 'Shaft with plenty of room' },
  { fit: 'k6', says: 'Shaft tapped into place' }, { fit: 'n6', says: 'Shaft pressed in lightly' }, { fit: 'p6', says: 'Shaft pressed in to stay' },
];

/** A fit's limits for a size, from ISO 286; null for one that is not in the tables here, or a size over 500 mm. */
export function fitLimits(fit: string, size: number): Limits | null {
  const m = /^([A-Za-z])(\d{1,2})$/.exec(fit), i = UP_TO.findIndex((to) => size <= to + 1e-9);
  const wide = m && GRADES[Number(m[2])]?.[i];
  if (!m || i < 0 || size <= 0 || !wide) return null;
  const at = m[1]!;
  if (at === 'H') return { up: wide / 1000, down: 0 };
  const under = UNDER[at]?.[i], over = OVER[at]?.[i];
  if (under !== undefined) return { up: (0 - under) / 1000, down: (0 - under - wide) / 1000 };
  // The k, m, n and p here are the ones of grades 6 and 7.
  return over !== undefined && Number(m[2]) <= 7 ? { up: (over + wide) / 1000, down: over / 1000 } : null;
}

const NUMBER = '(\\d*[.,]?\\d+)';
const number = (s: string) => Number(s.replace(',', '.'));
/** What was typed, understood for a size: a fit, `±0.1` (or `+-0.1`, `0.1`), or `+0.2/-0.1`; null when it is none of them. */
export function readTolerance(text: string, size: number): (Limits & { fit?: string }) | null {
  const t = text.trim().replace(/[−–]/g, '-').replace(/\s+/g, '');
  const even = new RegExp(`^(?:±|\\+/?-)?${NUMBER}$`).exec(t);
  if (even) { const v = number(even[1]!); return v > 0 ? { up: v, down: -v } : null; }
  const two = new RegExp(`^([+-]?)${NUMBER}/([+-]?)${NUMBER}$`).exec(t);
  if (two) {
    const a = number(two[2]!) * (two[1] === '-' ? -1 : 1), b = number(two[4]!) * (two[3] === '-' ? -1 : 1);
    return a === b ? null : { up: Math.max(a, b), down: Math.min(a, b) };
  }
  const limits = fitLimits(t, size);
  return limits && { ...limits, fit: t };
}
const signed = (v: number): string => { const r = Math.round(v * 1000) / 1000; return r > 0 ? `+${r}` : r < 0 ? `−${-r}` : '0'; };
/** A tolerance as it stands after its size on a drawing: ` ±0.1`, ` +0.2/0`, ` H7 (+0.015/0)`. */
export function toleranceWords(text: string | undefined, size: number): string {
  const t = text ? readTolerance(text, size) : null;
  if (!t) return '';
  const both = Math.abs(t.up + t.down) < 1e-9 ? `±${signed(t.up).slice(1)}` : `${signed(t.up)}/${signed(t.down)}`;
  return t.fit ? ` ${t.fit} (${both})` : ` ${both}`;
}

/** ISO 2768-1's four classes: how far any size without its own tolerance may be off. */
export const GENERAL = [
  { value: '', label: 'None' }, { value: 'f', label: 'Fine (ISO 2768-f)' }, { value: 'm', label: 'Medium (ISO 2768-m)' }, { value: 'c', label: 'Coarse (ISO 2768-c)' }, { value: 'v', label: 'Very coarse (ISO 2768-v)' },
] as const;
const RANGES = [3, 6, 30, 120, 400, 1000, 2000];
const OFF: Record<string, (number | null)[]> = {
  f: [0.05, 0.05, 0.1, 0.15, 0.2, 0.3, 0.5], m: [0.1, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2], c: [0.2, 0.3, 0.5, 0.8, 1.2, 2, 3], v: [null, 0.5, 1, 1.5, 2.5, 4, 6],
};
/** What the general tolerance allows a size, in mm either way; null where the standard gives none. */
export const generalLimit = (kind: string | undefined, size: number): number | null => (kind && size >= 0.5 ? OFF[kind]?.[RANGES.findIndex((to) => size <= to)] ?? null : null);

/** How smooth the faces are left, as Ra in micrometers. */
export const SURFACES = [
  { value: '', label: 'Not said' }, { value: '12.5', label: 'Ra 12.5, rough cut' }, { value: '6.3', label: 'Ra 6.3, machined' }, { value: '3.2', label: 'Ra 3.2, machined well' }, { value: '1.6', label: 'Ra 1.6, fine' }, { value: '0.8', label: 'Ra 0.8, ground' },
] as const;
/** The line over the title block that says what holds for everything not marked. */
export const notesOf = (d: DrawingSetup | undefined): string => [
  d?.general ? `Tolerances not shown: ISO 2768-${d.general}` : '', d?.surface ? `All faces Ra ${d.surface} µm` : '',
].filter(Boolean).join('.  ');
