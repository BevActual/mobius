/** The skies a game can have: the photographed ones that come with Play, and what one is where the game says no more than its name. */
import list from '../../../../../crates/mobius-play/skies/skies.json' with { type: 'json' };
import type { MadeSky, Sky } from './play-format';

export interface RealSky { id: string; name: string; group: string; sun: { from: number; height: number; colour: string; strength: number }; top: string; middle: string; horizon: string; below: string; /** How far one sees in its air, in meters. */ clear: number }
export const SKIES: readonly RealSky[] = list;
export const realSky = (sky: Sky | undefined): RealSky | undefined => SKIES.find((s) => s.id === sky?.real);

/** A sky with all it is, as the engine has it: what it does not say is as in its picture, or as usual. */
export function skyOf(sky: Sky | undefined): Omit<Required<Sky>, 'sun' | 'real' | 'made'> & { real?: string; made?: MadeSky; sun: RealSky['sun'] } {
  const { sun, ...own } = realSky(sky) ?? { top: '#5b8fd0', middle: '#a9c9ea', horizon: '#e8eef2', below: '#c9d4dc', clear: 600, sun: { from: 220, height: 48, colour: '#fff1dc', strength: 1 } };
  return { top: own.top, middle: own.middle, horizon: own.horizon, below: own.below, clear: own.clear, strength: 1, bounces: true, ...sky, sun: { ...sun, ...sky?.sun } };
}

/** Another sky in the place of a game's: it brings all of its own, and whether light bounces stays as it was. */
export const inPlaceOf = (was: Sky | undefined, to: Sky): Sky => ({ ...structuredClone(to), ...(was?.bounces === false ? { bounces: false } : null) });

const SIDES = ['In front', 'Front left', 'Left', 'Back left', 'Behind', 'Back right', 'Right', 'Front right'] as const;
/** Where the sun stands beside the way one faces at the start. */
export const sunFrom = (from: number, facing = 0): string => SIDES[Math.round((((from - facing) % 360) + 360) % 360 / 45) % 8]!;
export const sunHigh = (height: number): string => `${Math.round(height)}° high`;

// ---- Skies made by rule ---------------------------------------------------------------------------------------------

/** One as the engine has it where the game says nothing (crates/mobius-play/world/src/air.rs). */
export const USUAL: Required<MadeSky> = { time: 14.5, clouds: 0, tall: 1.6, low: 1.2, thin: 0, haze: 0.15, wind: 0, seed: 1 };
/** Skies to start from; each keeps the sun where it is round. */
export const MADE: readonly { id: string; name: string; made: MadeSky }[] = [
  { id: 'clear', name: 'Clear', made: { haze: 0.05 } },
  { id: 'fair', name: 'Fair', made: { clouds: 0.45, seed: 2 } },
  { id: 'towers', name: 'Towers', made: { time: 16.7, clouds: 0.5, tall: 3.5, thin: 0.3, seed: 9 } },
  { id: 'overcast', name: 'Overcast', made: { clouds: 0.92, tall: 1.2, low: 0.9, seed: 4 } },
  { id: 'storm', name: 'Storm', made: { time: 17.1, clouds: 0.97, tall: 5, low: 0.7, haze: 0.3, seed: 6 } },
  { id: 'high', name: 'High', made: { time: 16, thin: 0.8, seed: 4 } },
  { id: 'sunset', name: 'Sunset', made: { time: 17.75, clouds: 0.45, thin: 0.5, haze: 0.25, seed: 7 } },
  { id: 'night', name: 'Night', made: { time: 21, clouds: 0.3, seed: 3 } },
];
export const isNight = (time: number): boolean => time < 5.75 || time > 18.25;
const PEAK = 62, MOON = 50;
/** How high the sun stands at a time of day, or the moon at night, in degrees. */
export const highAt = (time: number): number => (isNight(time) ? Math.max(8, MOON * Math.sin((((time + 6) % 24) / 12) * Math.PI)) : Math.max(0.6, PEAK * Math.sin(((time - 6) / 12) * Math.PI)));
/** The time of day at which it stands so high, on the same side of noon or of midnight as it was. */
export function timeFor(height: number, was: number): number {
  const night = isNight(was), peak = night ? MOON : PEAK, since = (Math.asin(Math.min(1, Math.max(night ? 0.2 : 0, height / peak))) / Math.PI) * 12;
  const start = night ? 18 : 6, late = night ? (was + 6) % 24 > 6 : was > 12;
  return Math.round(((start + (late ? 12 - since : since)) % 24) * 100) / 100;
}
/** The same sky at another time: the sun goes on round as it rises and sets, a quarter of the way in six hours. */
export function atTime(sky: Sky, time: number): Sky {
  const { made, sun } = sky, was = made?.time ?? USUAL.time, { height: _, ...rest } = sun ?? {};
  const on = isNight(was) === isNight(time) ? (time - was + 36) % 24 - 12 : 0;
  return { ...sky, made: { ...made, time }, sun: { ...rest, from: Math.round(((((sun?.from ?? 220) - on * 15) % 360) + 360) % 360) } };
}
/** The sun put somewhere by hand: a made sky has the time of day at which it stands so high. */
export function sunAt(sky: Sky | undefined, from: number, height: number): Sky {
  if (!sky?.made) return { ...sky, sun: { ...sky?.sun, from, height } };
  const { height: _, ...rest } = sky.sun ?? {};
  return { ...sky, made: { ...sky.made, time: timeFor(height, sky.made.time ?? USUAL.time) }, sun: { ...rest, from } };
}
/** Twelve hours and what part of the day it is. */
export function clock(time: number): string {
  const all = Math.round(time * 60) % 1440, h = Math.floor(all / 60), m = all % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
const SHARES = ['None', 'A few', 'Some', 'About half', 'Many', 'Nearly everywhere', 'Everywhere'] as const;
export const share = (v: number): string => (v <= 0 ? SHARES[0] : v >= 1 ? SHARES[6] : SHARES[1 + Math.min(4, Math.floor(v * 5))]!);
const LITTLE = ['None', 'A little', 'Some', 'A lot', 'Thick'] as const;
export const little = (v: number): string => (v <= 0 ? LITTLE[0] : LITTLE[1 + Math.min(3, Math.floor(v * 4))]!);
const WINDS = ['Still', 'Clouds drift slowly', 'Clouds drift', 'Clouds race'] as const;
export const windy = (v: number): string => (v <= 0 ? WINDS[0] : WINDS[1 + Math.min(2, Math.floor(v * 3))]!);
/** Which of them it was begun from, whatever its sun does: null once it is its own. */
export const madeFrom = (made: MadeSky | undefined): string | null => (made && MADE.find((m) => { const { time: _, ...is } = { ...USUAL, ...made }, { time: __, ...was } = { ...USUAL, ...m.made }; return (Object.keys(was) as (keyof typeof was)[]).every((k) => is[k] === was[k]); })?.id) ?? null;
