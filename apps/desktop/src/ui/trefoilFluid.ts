import { knotAt, type TrefoilDot, type TrefoilMode } from './trefoil';

/**
 * How the living mark shows what Mobius is doing (LivingTrefoil, docs/design/guide.md, Motion): the logo's shape never
 * moves, only light does. A change of mode changes where each value is heading and every value eases there, so listening
 * flows into working and working settles into the plain logo. Pure functions: `fluidStep` moves the state on,
 * `fluidDots` lights the band.
 *
 * - Listening: in Mobius's colors, brighter as your voice gets louder.
 * - Working: one light travels the band, quicker when it searches.
 * - At rest and waiting for you: plain ink, still. Done: the light finishes one trip round and the color goes.
 */
export interface FluidState {
  /** 0 = ink, 1 = Mobius's colors. */ color: number;
  /** How lit the band is where the light is not. */ base: number;
  /** How strong the travelling light is, and where on the band (0..1, always growing). */ light: number; at: number; speed: number;
  /** The voice as the light follows it: quick to rise, slow to fall. */ voice: number;
  /** Seconds in this mode. */ since: number; mode: TrefoilMode;
}

interface Aim { color: number; base: number; light: number; speed: number }
const AIMS: Record<TrefoilMode, Aim> = {
  rest: { color: 0, base: 0.9, light: 0, speed: 0.1 },
  listening: { color: 1, base: 0.62, light: 0, speed: 0.1 },
  thinking: { color: 1, base: 0.3, light: 1, speed: 0.24 },
  reading: { color: 1, base: 0.3, light: 1, speed: 0.28 },
  searching: { color: 1, base: 0.26, light: 1, speed: 0.42 },
  writing: { color: 1, base: 0.3, light: 1, speed: 0.26 },
  working: { color: 1, base: 0.3, light: 1, speed: 0.3 },
  waiting: { color: 0, base: 0.9, light: 0, speed: 0.1 },
  done: { color: 0, base: 0.9, light: 0, speed: 0.6 },
  stopped: { color: 0, base: 0.34, light: 0, speed: 0.05 },
};

/** The state a mode comes to rest in, for a first frame and for still pictures. */
export function fluidStart(mode: TrefoilMode): FluidState {
  const a = AIMS[mode];
  return { color: a.color, base: a.base, light: a.light, at: 0.12, speed: a.speed, voice: 0, since: 0, mode };
}

/** One step of `dt` seconds toward what `mode` asks for, with the voice at `voice` (0..1). */
export function fluidStep(s: FluidState, mode: TrefoilMode, voice: number, dt: number): FluidState {
  const d = Math.min(0.1, Math.max(0, dt));
  const a = AIMS[mode];
  const since = mode === s.mode ? s.since + d : 0;
  const to = (from: number, aim: number, seconds: number) => from + (aim - from) * (1 - Math.exp(-d / seconds));
  // Done keeps the color and the light for one trip round, then lets go of both.
  const finishing = mode === 'done' && since < 0.9;
  const heard = mode === 'listening' ? Math.min(1, Math.max(0, voice)) : 0;
  const speed = to(s.speed, a.speed, 0.35);
  return {
    color: to(s.color, finishing ? Math.max(s.color, 0.9) : a.color, 0.35),
    base: to(s.base, a.base, 0.3),
    light: to(s.light, finishing ? 1 : a.light, 0.3),
    speed,
    at: s.at + speed * d,
    voice: to(s.voice, heard, heard > s.voice ? 0.06 : 0.25),
    since,
    mode,
  };
}

/** Whether the mark has settled: nothing in it moves until its mode or the voice changes, so it need not be drawn again. */
export function fluidRests(s: FluidState, voice: number): boolean {
  const a = AIMS[s.mode];
  const heard = s.mode === 'listening' ? Math.min(1, Math.max(0, voice)) : 0;
  const near = (x: number, y: number) => Math.abs(x - y) < 0.004;
  return a.light === 0 && !(s.mode === 'done' && s.since < 0.9) && near(s.light, 0) && near(s.color, a.color) && near(s.base, a.base) && near(s.voice, heard);
}

/** The light on the band: a round head with a long soft tail behind it. */
export function fluidLight(u: number, at: number): number {
  const behind = (((at - u) % 1) + 1) % 1;
  const ahead = 1 - behind;
  return behind < 0.5 ? Math.exp(-((behind / 0.17) ** 2) * 1.2) : Math.exp(-((ahead / 0.05) ** 2));
}

const SHAPES = new Map<number, ReturnType<typeof knotAt>[]>();
/** The logo's own shape, worked out once: it never moves. */
function shape(count: number): ReturnType<typeof knotAt>[] {
  let made = SHAPES.get(count);
  if (!made) { made = Array.from({ length: count }, (_, i) => knotAt(i / count)); SHAPES.set(count, made); }
  return made;
}

/** The band, in order round the loop: always the logo's own shape, lit as the state says. */
export function fluidDots(s: FluidState, count = 180): TrefoilDot[] {
  return shape(count).map((place, i) => {
    const u = i / count;
    const lit = Math.max(s.light * fluidLight(u, s.at), s.voice);
    return { ...place, size: 1, width: 1, level: Math.min(1, s.base + (1 - s.base) * lit), u };
  });
}

/**
 * Mobius's colors, once round the loop with no seam, as in the app icon: blue, violet, pink, orange, gold, green, teal
 * and back. Each is a hue (rising all the way round), a lightness and a chroma, evenly spaced. The Live bar's light has
 * the same run (--live-colors in live.css).
 */
const SPECTRUM = [[258, 0.64, 0.24], [295, 0.62, 0.28], [330, 0.67, 0.28], [375, 0.68, 0.24], [410, 0.77, 0.18], [445, 0.86, 0.18], [505, 0.82, 0.2], [555, 0.8, 0.15], [590, 0.74, 0.16], [618, 0.64, 0.24]] as const;

/** The color at `u` round the loop, as lit as `level` (0..1). On a light page the palest ones are deeper, to stay clear. */
export function fluidColor(u: number, level: number, dark: boolean): string {
  // A third of the way on, so each lobe has the color it has in the icon.
  const f = ((((u + 1 / 3) % 1) + 1) % 1) * (SPECTRUM.length - 1);
  const i = Math.floor(f);
  const [a, b] = [SPECTRUM[i]!, SPECTRUM[i + 1]!];
  const [hue, light, chroma] = [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * (f - i)) as [number, number, number];
  const full = dark ? light : 0.6 + (light - 0.6) * 0.8;
  return `oklch(${(full - 0.11 * (1 - level)).toFixed(3)} ${(chroma * (0.72 + 0.28 * level)).toFixed(3)} ${(hue % 360).toFixed(1)})`;
}
