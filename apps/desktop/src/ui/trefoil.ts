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
 * - Moving in place, while working: a slow tilt round the vertical (it is a knotted band, so it reads as 3D), a slow
 *   turn in its own plane, and a gentle breath; the lobe toward `lean` reaches out a little. A change of mode turns the
 *   knot over once.
 */

/** The matrix's modes, plus the knot at rest and listening while the person talks (hold-to-talk). */
export type TrefoilMode = MatrixMode | 'rest' | 'listening';

export const TREFOIL_DOTS = 84;

export interface TrefoilDot { x: number; y: number; z: number; size: number; level: number; u: number }

/** The trefoil knot at `u` (0..1 round the loop): x = sin t + 2 sin 2t, y = cos t − 2 cos 2t, z = −sin 3t, scaled to fit. */
export function knotAt(u: number): { x: number; y: number; z: number } {
  const t = u * Math.PI * 2;
  return { x: (Math.sin(t) + 2 * Math.sin(2 * t)) / 3, y: -(Math.cos(t) - 2 * Math.cos(2 * t)) / 3, z: -Math.sin(3 * t) / 3 };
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
    // A little perspective: nearer dots are larger and further ones smaller and fainter.
    const depth = 1 / (1 - z * 0.35);
    const level = trefoilLevel(mode, u, opts.still ? 1.2 : t, opts.still ? 2 : opts.since ?? t);
    dots.push({ x: x * breath * depth, y: y * breath * depth, z, size: depth, level: level * (0.75 + 0.25 * depth), u });
  }
  // Far dots first, so near ones draw over them at the crossings; or in order round the loop, for drawing a ribbon.
  return opts.order === 'path' ? dots : dots.sort((a, b) => a.z - b.z);
}
