import type { MatrixMode } from './dotPatterns';

/**
 * The living trefoil (polish pilot, for comparison with the dot matrix): Mobius's own knot as one ribbon, which shows
 * what Mobius is doing the way the matrix does, while the knot itself turns slowly in place. Pure functions of mode and
 * time, drawn by LivingTrefoil. Coordinates come out in a unit box (about -1 to 1), x right and y down.
 *
 * - At rest: plain ink, still.
 * - Thinking: a soft pulse travels the loop. Reading: a bright segment sweeps it. Searching: the same, quicker, with a
 *   ping at its head. Writing: the dots fill in along the path. Working: three pulses, one per lobe.
 * - Waiting: the loop dims and the two dots at one crossing blink. Done: the loop closes with one ripple and settles.
 *   Stopped: dim.
 * - The shape is the mark's own (traced from its three bands), flat and even at rest, so at rest it is the logo.
 * - Moving in place, while working: the band shows its half-twist (it is a Möbius band) and the twist travels round, a
 *   slow tilt round the vertical so it reads as 3D, a slow turn in its own plane, and a gentle breath; the lobe
 *   toward `lean` reaches out a little. A change of mode turns the knot over once.
 */

/** The matrix's modes, plus the knot at rest and listening while the person talks (hold-to-talk). */
export type TrefoilMode = MatrixMode | 'rest' | 'listening';

export const TREFOIL_DOTS = 84;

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

/** Distance round the loop between two places, 0..0.5. */
const around = (a: number, b: number) => { const d = Math.abs(((a - b) % 1 + 1) % 1); return Math.min(d, 1 - d); };
const pulse = (u: number, at: number, width: number) => Math.exp(-((around(u, at) / width) ** 2));

/** Where the loop crosses itself in the flat drawing: the two places nearest each other that are far apart along it. */
export const CROSSING: readonly [number, number] = (() => {
  let best: [number, number] = [0, 0.5];
  let bestD = Infinity;
  const n = 360;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (around(i / n, j / n) < 0.15) continue;
      const a = knotAt(i / n);
      const b = knotAt(j / n);
      const d = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
      if (d < bestD) { bestD = d; best = [i / n, j / n]; }
    }
  }
  return best;
})();

/** How lit each place on the loop is (0..1) in a mode at time `t` seconds; `since` is how long the mode has run. */
export function trefoilLevel(mode: TrefoilMode, u: number, t: number, since = t): number {
  switch (mode) {
    case 'rest': return 0.9;
    case 'thinking': return 0.28 + 0.72 * pulse(u, (t * 0.16) % 1, 0.09);
    case 'reading': {
      // A segment a fifth of the loop long, sweeping round once every five seconds.
      const head = (t * 0.2) % 1;
      const behind = ((head - u) % 1 + 1) % 1;
      return behind < 0.2 ? 0.3 + 0.7 * (1 - behind / 0.2) : 0.3;
    }
    case 'searching': {
      const head = (t * 0.42) % 1;
      const behind = ((head - u) % 1 + 1) % 1;
      const ping = 0.5 + 0.5 * Math.sin(t * 9);
      return behind < 0.12 ? 0.3 + 0.7 * (1 - behind / 0.12) * (behind < 0.02 ? 1 : 0.85 + 0.15 * ping) : 0.3;
    }
    case 'writing': {
      // Filling in along the path over six seconds, then starting again from a clean loop.
      const filled = (t / 6) % 1;
      return u <= filled ? 1 : 0.22 + 0.5 * pulse(u, filled, 0.02);
    }
    case 'working': return 0.3 + 0.7 * Math.max(pulse(u, (t * 0.12) % 1, 0.05), pulse(u, (t * 0.12 + 1 / 3) % 1, 0.05), pulse(u, (t * 0.12 + 2 / 3) % 1, 0.05));
    case 'waiting': {
      const blink = Math.sin(t * Math.PI) > 0 ? 1 : 0.3;
      return Math.max(pulse(u, CROSSING[0], 0.018), pulse(u, CROSSING[1], 0.018)) > 0.4 ? blink : 0.14;
    }
    case 'done': {
      // One ripple round the loop over 1.2 s, then everything settles to ink.
      if (since > 1.6) return 0.9;
      const front = Math.min(1, since / 1.2);
      return 0.55 + 0.45 * pulse(u, front * 0.5, 0.06) + 0.45 * pulse(u, 1 - front * 0.5, 0.06);
    }
    case 'stopped': return 0.2;
    // Listening: lit evenly, a slow shimmer round the loop; the breath (below) follows the voice.
    case 'listening': return 0.55 + 0.25 * Math.sin(u * Math.PI * 6 - t * 2.4);
  }
}

const MOVES: ReadonlySet<string> = new Set(['thinking', 'reading', 'searching', 'writing', 'working', 'listening']);
export const trefoilMoves = (mode: TrefoilMode) => MOVES.has(mode);

/**
 * Every dot, placed and lit. `still` keeps the knot flat and unmoving (Reduce Motion, or at rest). `lean` is an angle
 * (radians, 0 = right) the nearest lobe reaches toward; `turned` (0..1) is the turn-over after a change of mode.
 */
export function trefoilDots(mode: TrefoilMode, t: number, opts: { still?: boolean; lean?: number; since?: number; turned?: number; count?: number; voice?: number; order?: 'depth' | 'path' } = {}): TrefoilDot[] {
  const count = opts.count ?? TREFOIL_DOTS;
  const moving = !opts.still && trefoilMoves(mode);
  const tilt = moving ? 0.38 * Math.sin(t * 0.35) : 0;
  const spin = moving ? t * 0.12 : 0;
  // Breathing; while listening it swells with the voice (0..1) instead.
  const breath = moving ? (mode === 'listening' ? 1 + 0.14 * Math.min(1, Math.max(0, opts.voice ?? 0)) : 1 + 0.035 * Math.sin(t * 1.3)) : 1;
  // The turn-over: once right round the horizontal axis, easing in and out, so it ends as it began.
  const turned = opts.still ? 1 : Math.min(1, Math.max(0, opts.turned ?? 1));
  const flip = Math.PI * (1 - Math.cos(Math.PI * turned));
  // The Möbius band: while it works, the band shows its half-twist, narrowing where it turns edge-on, and the twist
  // travels slowly round the loop. It eases in as work starts; at rest the band is the mark's, even all round.
  const twist = moving ? Math.min(1, Math.max(0, (opts.since ?? t) / 1.2)) : 0;
  const twistAt = t * 0.07;
  const dots: TrefoilDot[] = [];
  for (let i = 0; i < count; i++) {
    const u = i / count;
    let { x, y, z } = knotAt(u);
    if (opts.lean !== undefined && moving) {
      // The lobe pointing toward `lean` reaches out a little.
      const toward = Math.cos(Math.atan2(y, x) - opts.lean);
      const reach = 1 + 0.08 * Math.max(0, toward) * Math.hypot(x, y);
      x *= reach; y *= reach;
    }
    // Turn in its plane, then tilt round the vertical, then the turn-over round the horizontal.
    [x, y] = [x * Math.cos(spin) - y * Math.sin(spin), x * Math.sin(spin) + y * Math.cos(spin)];
    [x, z] = [x * Math.cos(tilt) + z * Math.sin(tilt), -x * Math.sin(tilt) + z * Math.cos(tilt)];
    [y, z] = [y * Math.cos(flip) - z * Math.sin(flip), y * Math.sin(flip) + z * Math.cos(flip)];
    // A little perspective while it moves: nearer is larger, further smaller and fainter. Flat at rest, like the mark.
    const depth = moving ? 1 / (1 - z * 0.25) : 1;
    const face = Math.abs(Math.cos(Math.PI * (u - twistAt)));
    const width = 1 - twist * 0.62 * (1 - face);
    const level = trefoilLevel(mode, u, opts.still ? 1.2 : t, opts.still ? 2 : opts.since ?? t) * (1 - twist * 0.18 * (1 - face));
    dots.push({ x: x * breath * depth, y: y * breath * depth, z, size: depth, width, level: level * (0.75 + 0.25 * depth), u });
  }
  // Far dots first, so near ones draw over them at the crossings; or in order round the loop, for drawing a ribbon.
  return opts.order === 'path' ? dots : dots.sort((a, b) => a.z - b.z);
}
