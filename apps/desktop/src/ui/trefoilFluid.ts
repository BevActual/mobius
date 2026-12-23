import { knotAt, type TrefoilDot, type TrefoilMode } from './trefoil';

/**
 * How the living mark moves (LivingTrefoil, docs/design/guide.md, Motion): one soft body that never jumps. A change of
 * mode changes where each value is heading, and every value eases there, so listening flows into working and working
 * settles into the logo. Pure functions: `fluidStep` moves the state on, `fluidDots` places the band.
 *
 * - The mark stays upright and recognizable: it sways a little in depth and never turns over or spins.
 * - Your voice swells its three lobes one after another, as liquid does; the band thickens with it.
 * - One light travels the band while Mobius works, quicker when it searches. Nothing blinks.
 * - Waiting breathes slowly in ink. Done: the light goes round once and the mark settles as the logo.
 */
export interface FluidState {
  /** 0 = ink, 1 = Mobius's colors. */ color: number;
  /** How lit the band is where the light is not. */ base: number;
  /** How strong the travelling light is, and where on the band (0..1, always growing). */ light: number; at: number; speed: number;
  /** How far it sways in depth, and where in the sway. */ sway: number; phase: number;
  /** The voice as the body follows it: quick to rise, slow to fall. */ voice: number;
  /** Where the colors are on the band. */ hue: number;
  /** Seconds in this mode. */ since: number; mode: TrefoilMode;
}

interface Aim { color: number; base: number; light: number; speed: number; sway: number }
const AIMS: Record<TrefoilMode, Aim> = {
  rest: { color: 0, base: 0.9, light: 0, speed: 0.1, sway: 0 },
  listening: { color: 1, base: 0.86, light: 0.25, speed: 0.1, sway: 0.6 },
  thinking: { color: 1, base: 0.68, light: 1, speed: 0.22, sway: 1 },
  reading: { color: 1, base: 0.68, light: 1, speed: 0.26, sway: 1 },
  searching: { color: 1, base: 0.62, light: 1, speed: 0.42, sway: 1 },
  writing: { color: 1, base: 0.68, light: 1, speed: 0.24, sway: 1 },
  working: { color: 1, base: 0.68, light: 1, speed: 0.28, sway: 1 },
  waiting: { color: 0, base: 0.72, light: 0, speed: 0.1, sway: 0 },
  done: { color: 0, base: 0.9, light: 0, speed: 0.6, sway: 0 },
  stopped: { color: 0, base: 0.34, light: 0, speed: 0.05, sway: 0 },
};

/** The state a mode comes to rest in, for a first frame and for still pictures. */
export function fluidStart(mode: TrefoilMode): FluidState {
  const a = AIMS[mode];
  return { color: a.color, base: a.base, light: a.light, at: 0.12, speed: a.speed, sway: a.sway, phase: 0.6, voice: 0, hue: 0, since: 0, mode };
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
    sway: to(s.sway, a.sway, 0.5),
    phase: s.phase + d,
    voice: to(s.voice, heard, heard > s.voice ? 0.05 : 0.22),
    hue: s.hue + 0.07 * d * Math.min(1, s.color * 1.5),
    since,
    mode,
  };
}

/** The light on the band: a round head with a long soft tail behind it. */
export function fluidLight(u: number, at: number): number {
  const behind = (((at - u) % 1) + 1) % 1;
  const ahead = 1 - behind;
  return behind < 0.5 ? Math.exp(-((behind / 0.17) ** 2) * 1.2) : Math.exp(-((ahead / 0.05) ** 2));
}

/** The band, in order round the loop. `lean` is where the nearest lobe reaches toward (radians, 0 = right). */
export function fluidDots(s: FluidState, count = 180, lean?: number): TrefoilDot[] {
  const t = s.phase;
  const yaw = s.sway * 0.42 * Math.sin(t * 0.9);
  const pitch = s.sway * 0.26 * Math.sin(t * 0.67 + 1.1);
  const roll = s.sway * 0.07 * Math.sin(t * 0.5);
  // Waiting breathes: once every three seconds, in brightness and barely in size.
  const wait = s.mode === 'waiting' ? 0.5 - 0.5 * Math.cos(s.since * ((2 * Math.PI) / 3)) : 0;
  const breath = 1 + s.sway * 0.018 * Math.sin(t * 1.5) + wait * 0.03;
  const dots: TrefoilDot[] = [];
  for (let i = 0; i < count; i++) {
    const u = i / count;
    let { x, y, z } = knotAt(u);
    const angle = Math.atan2(y, x);
    const far = Math.min(1, Math.hypot(x, y));
    // The three lobes (up, lower right, lower left) swell one after another with the voice.
    const swell = s.voice * far * (0.1 + 0.09 * Math.sin(t * 7 - angle * 2) + 0.05 * Math.sin(t * 11 + angle * 3));
    const reach = lean === undefined ? 0 : s.sway * 0.08 * far * Math.max(0, Math.cos(angle - lean));
    const k = breath * (1 + swell + reach);
    x *= k; y *= k;
    [x, y] = [x * Math.cos(roll) - y * Math.sin(roll), x * Math.sin(roll) + y * Math.cos(roll)];
    [x, z] = [x * Math.cos(yaw) + z * Math.sin(yaw), -x * Math.sin(yaw) + z * Math.cos(yaw)];
    [y, z] = [y * Math.cos(pitch) - z * Math.sin(pitch), y * Math.sin(pitch) + z * Math.cos(pitch)];
    const depth = 1 / (1 - z * 0.2 * s.sway);
    const light = s.light * fluidLight(u, s.at);
    dots.push({ x: x * depth, y: y * depth, z, size: depth, width: 1 + s.voice * 0.16 + light * 0.1, level: Math.min(1, s.base + (1 - s.base) * light - wait * 0.3), u });
  }
  return dots;
}

/** Mobius's colors round the band, as in the Live bar's light: blue, violet, pink, coral and back, with no seam. */
const HUES = [258, 282, 312, 345, 382, 345, 312, 282];
export function fluidHue(u: number): number {
  const f = (((u % 1) + 1) % 1) * HUES.length;
  const i = Math.floor(f);
  const e = f - i;
  const [a, b] = [HUES[i % HUES.length]!, HUES[(i + 1) % HUES.length]!];
  return (a + (b - a) * (e * e * (3 - 2 * e))) % 360;
}
