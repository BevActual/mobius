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
  '-0.430,-0.077 -0.439,-0.146 -0.443,-0.215 -0.440,-0.284 -0.430,-0.352 -0.413,-0.419 -0.388,-0.483 -0.362,-0.547 -0.330,-0.608 -0.291,-0.665 ' +
  '-0.244,-0.716 -0.190,-0.759 -0.130,-0.793 -0.065,-0.815 0.004,-0.821 0.072,-0.813 0.137,-0.791 0.197,-0.756 0.250,-0.712 0.296,-0.660 ' +
  '0.334,-0.603 0.366,-0.542 0.390,-0.477 0.408,-0.410 0.421,-0.343 0.427,-0.274 0.429,-0.205 0.425,-0.136 0.417,-0.067 0.403,0.000 ' +
  '0.386,0.067 0.365,0.133 0.339,0.197 0.310,0.260 0.277,0.320 0.241,0.380 0.203,0.437 0.161,0.492 0.116,0.544 0.068,0.593 ' +
  '0.016,0.639 -0.039,0.681 -0.097,0.719 -0.158,0.751 -0.222,0.777 -0.289,0.795 -0.357,0.806 -0.425,0.815 -0.494,0.818 -0.563,0.813 ' +
  '-0.630,0.798 -0.695,0.773 -0.754,0.737 -0.805,0.692 -0.845,0.636 -0.872,0.572 -0.886,0.505 -0.886,0.436 -0.874,0.368 -0.852,0.302 ' +
  '-0.822,0.240 -0.784,0.182 -0.741,0.129 -0.692,0.080 -0.639,0.035 -0.583,-0.005 -0.524,-0.041 -0.463,-0.072 -0.399,-0.099 -0.334,-0.122 ' +
  '-0.267,-0.140 -0.200,-0.154 -0.131,-0.164 -0.062,-0.170 0.007,-0.172 0.076,-0.170 0.144,-0.165 0.213,-0.157 0.281,-0.144 0.348,-0.127 ' +
  '0.413,-0.105 0.477,-0.079 0.539,-0.047 0.597,-0.011 0.651,0.032 0.701,0.080 0.744,0.134 0.786,0.189 0.823,0.247 0.852,0.310 ' +
  '0.873,0.375 0.884,0.443 0.883,0.512 0.870,0.580 0.841,0.643 0.799,0.698 0.747,0.743 0.688,0.777 0.623,0.801 0.555,0.815 ' +
  '0.486,0.820 0.418,0.816 0.349,0.805 0.283,0.788 0.218,0.764 0.155,0.736 0.094,0.703 0.036,0.665 -0.019,0.623 -0.071,0.578 ' +
  '-0.120,0.529 -0.166,0.478 -0.209,0.424 -0.248,0.367 -0.284,0.308 -0.318,0.248 -0.348,0.186 -0.374,0.122 -0.397,0.057 -0.416,-0.010'
).split(' ').map((p) => p.split(',').map(Number) as unknown as readonly [number, number]);

/** The band's width in the unit box, as the mark draws it. */
export const BAND = 0.239;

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
