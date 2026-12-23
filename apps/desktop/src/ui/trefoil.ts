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
