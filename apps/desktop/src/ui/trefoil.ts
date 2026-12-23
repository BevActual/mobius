import type { MatrixMode } from './dotPatterns';

/**
 * Mobius's own knot as a loop to draw along: the shape is the mark's, traced from its three bands, so flat and even it
 * is the logo. How it moves is in trefoilFluid.ts; LivingTrefoil draws it. Coordinates are in a unit box (about -1 to
 * 1), x right and y down.
 */

/** The matrix's modes, plus the knot at rest and listening while the person talks (hold-to-talk). */
export type TrefoilMode = MatrixMode | 'rest' | 'listening';

/** A place on the loop, drawn: `size` is its nearness (perspective), `width` the band's width there (1 = the mark's). */
export interface TrefoilDot { x: number; y: number; z: number; size: number; width: number; level: number; u: number }

/**
 * The mark's own loop: the centre of each of its three bands (MARK_PATHS in MobiusMark.tsx), joined under each crossing,
 * 120 places evenly round it, in a unit box (the mark's outline spans -1 to 1 across). It starts under a crossing, and
 * the three crossings are a third of the way apart, so how near a place is (z) is the same wave as the plain knot's.
 */
const MARK_LOOP: ReadonlyArray<readonly [number, number]> = (
  '-0.482,-0.159 -0.485,-0.230 -0.482,-0.302 -0.473,-0.373 -0.458,-0.443 -0.436,-0.511 -0.406,-0.576 -0.368,-0.637 -0.322,-0.692 -0.268,-0.740 ' +
  '-0.207,-0.778 -0.141,-0.805 -0.071,-0.822 -0.000,-0.828 0.071,-0.822 0.141,-0.805 0.207,-0.778 0.268,-0.740 0.322,-0.692 0.368,-0.637 ' +
  '0.406,-0.576 0.436,-0.511 0.458,-0.443 0.473,-0.373 0.482,-0.302 0.485,-0.230 0.482,-0.159 0.473,-0.087 0.460,-0.017 0.443,0.053 ' +
  '0.420,0.121 0.394,0.188 0.364,0.253 0.330,0.316 0.292,0.377 0.251,0.436 0.206,0.492 0.158,0.545 0.107,0.595 0.052,0.642 ' +
  '-0.005,0.685 -0.066,0.723 -0.129,0.757 -0.195,0.785 -0.263,0.807 -0.334,0.821 -0.405,0.828 -0.477,0.825 -0.547,0.813 -0.615,0.790 ' +
  '-0.679,0.756 -0.736,0.713 -0.785,0.661 -0.826,0.602 -0.857,0.537 -0.877,0.469 -0.886,0.398 -0.883,0.326 -0.869,0.256 -0.844,0.188 ' +
  '-0.811,0.125 -0.769,0.067 -0.722,0.013 -0.669,-0.035 -0.611,-0.078 -0.550,-0.117 -0.487,-0.150 -0.421,-0.178 -0.353,-0.202 -0.284,-0.221 ' +
  '-0.214,-0.236 -0.143,-0.247 -0.072,-0.253 0.000,-0.255 0.072,-0.253 0.143,-0.247 0.214,-0.236 0.284,-0.221 0.353,-0.202 0.421,-0.178 ' +
  '0.487,-0.150 0.550,-0.117 0.611,-0.078 0.669,-0.035 0.722,0.013 0.769,0.067 0.811,0.125 0.844,0.188 0.869,0.256 0.883,0.326 ' +
  '0.886,0.398 0.877,0.469 0.857,0.537 0.826,0.602 0.785,0.661 0.736,0.713 0.679,0.756 0.615,0.790 0.547,0.813 0.477,0.825 ' +
  '0.405,0.828 0.334,0.821 0.263,0.807 0.195,0.785 0.129,0.757 0.066,0.723 0.005,0.685 -0.052,0.642 -0.107,0.595 -0.158,0.545 ' +
  '-0.206,0.492 -0.251,0.436 -0.292,0.377 -0.330,0.316 -0.364,0.253 -0.394,0.188 -0.420,0.121 -0.443,0.053 -0.460,-0.017 -0.473,-0.087'
).split(' ').map((p) => p.split(',').map(Number) as unknown as readonly [number, number]);

/** The band's width in the unit box, as the mark draws it. */
export const BAND = 0.228;

/** The mark's loop at `u` (0..1 round it), smoothly between the traced places; z is near (+) or far (−), ±1/3. */
export function knotAt(u: number): { x: number; y: number; z: number } {
  const n = MARK_LOOP.length;
  const f = (((u % 1) + 1) % 1) * n;
  const i = Math.floor(f);
  const s = f - i;
  const at = (k: number) => MARK_LOOP[((i + k) % n + n) % n]!;
  // Catmull-Rom through the four places round `u`.
  const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (c - a) * s + (2 * a - 5 * b + 4 * c - d) * s * s + (3 * b - a - 3 * c + d) * s * s * s);
  const [p0, p1, p2, p3] = [at(-1), at(0), at(1), at(2)];
  return { x: cr(p0[0], p1[0], p2[0], p3[0]), y: cr(p0[1], p1[1], p2[1], p3[1]), z: -Math.cos(u * Math.PI * 6) / 3 };
}
