/**
 * What clothes feel like: the folds each falls in (worked out once by scripts/people/drape.py, as heights) with the weave
 * of its cloth on them, as the bumps of its skin. Made where it is shown, like the pictures of a face (scene-face.ts).
 */
/** How each cloth is made. */
export type Weave = 'jersey' | 'knit' | 'twill' | 'plain';
export const WEAVES: Record<string, Weave> = { tee: 'jersey', 'tee-fitted': 'jersey', polo: 'jersey', sweater: 'knit', trousers: 'twill', cargo: 'twill', denim: 'twill', overalls: 'twill', skirt: 'plain', jacket: 'plain', shirt: 'plain', suit: 'plain', blouse: 'plain' };
export interface ClothBumps { of: string; weave: Weave; /** How many metres of cloth its picture is across. */ across: number }

/** The height white stands for in the pictures of the folds, in metres: as drape.py has it. */
const MOST = 0.007, SIZE = 2048;
/** How high the threads stand at a place of the cloth, in metres; `x` and `y` are metres too. */
function threads(w: Weave, x: number, y: number, r: number): number {
  const wave = (v: number, long: number) => Math.sin((v / long) * 2 * Math.PI);
  if (w === 'knit') { const col = Math.abs(((x / 0.006) % 1) - 0.5) * 2; return (1 - col ** 3) * 0.0009 + wave(y + col * 0.0022, 0.0044) * 0.00025 + r * 0.0002; }
  if (w === 'twill') return wave(x + y, 0.0032) * 0.00011 + r * 0.00012;
  if (w === 'jersey') return wave(x, 0.0028) * 0.00005 + r * 0.00011;
  return r * 0.00012;
}
/** The bumps, as a picture of the ways its surface faces. */
export function clothBumps(f: ClothBumps, folds: ArrayLike<number>): [Uint8ClampedArray<ArrayBuffer>, number, number] {
  const high = new Float32Array(SIZE * SIZE), soft = new Float32Array(SIZE * SIZE), dot = f.across / SIZE, out = new Uint8ClampedArray(SIZE * SIZE * 4), R = 4, at = (v: number) => Math.min(SIZE - 1, Math.max(0, v));
  // The steps between its grays are smoothed away, along and then down.
  for (let y = 0; y < SIZE; y++) { let sum = 0; for (let x = -R; x <= R; x++) sum += folds[(y * SIZE + at(x)) * 4]!; for (let x = 0; x < SIZE; x++) { high[y * SIZE + x] = sum / (2 * R + 1); sum += folds[(y * SIZE + at(x + R + 1)) * 4]! - folds[(y * SIZE + at(x - R)) * 4]!; } }
  for (let x = 0; x < SIZE; x++) { let sum = 0; for (let y = -R; y <= R; y++) sum += high[at(y) * SIZE + x]!; for (let y = 0; y < SIZE; y++) { soft[y * SIZE + x] = (sum / (2 * R + 1) / 127.5 - 1) * MOST; sum += high[at(y + R + 1) * SIZE + x]! - high[at(y - R) * SIZE + x]!; } }
  let s = 7; for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) { s = (Math.imul(s, 1664525) + 1013904223) | 0; soft[y * SIZE + x]! += threads(f.weave, x * dot, y * dot, (s >>> 8) / 16777216 - 0.5); }
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x, a = (soft[y * SIZE + at(x - 1)]! - soft[y * SIZE + at(x + 1)]!) / (2 * dot), b = (soft[at(y + 1) * SIZE + x]! - soft[at(y - 1) * SIZE + x]!) / (2 * dot), l = Math.hypot(a, b, 1);
    out[i * 4] = (a / l) * 127.5 + 127.5; out[i * 4 + 1] = (b / l) * 127.5 + 127.5; out[i * 4 + 2] = (1 / l) * 127.5 + 127.5; out[i * 4 + 3] = 255;
  }
  return [out, SIZE, 0.93];
}
