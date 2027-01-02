/** The skies a game can have: the photographed ones that come with Play, and what one is where the game says no more than its name. */
import list from '../../../../../crates/mobius-play/skies/skies.json' with { type: 'json' };
import type { Sky } from './play-format';

export interface RealSky { id: string; name: string; group: string; sun: { from: number; height: number; colour: string; strength: number }; top: string; middle: string; horizon: string; below: string; /** How far one sees in its air, in meters. */ clear: number }
export const SKIES: readonly RealSky[] = list;
export const realSky = (sky: Sky | undefined): RealSky | undefined => SKIES.find((s) => s.id === sky?.real);

/** A sky with all it is, as the engine has it: what it does not say is as in its picture, or as usual. */
export function skyOf(sky: Sky | undefined): Omit<Required<Sky>, 'sun' | 'real'> & { real?: string; sun: RealSky['sun'] } {
  const { sun, ...own } = realSky(sky) ?? { top: '#5b8fd0', middle: '#a9c9ea', horizon: '#e8eef2', below: '#c9d4dc', clear: 600, sun: { from: 220, height: 48, colour: '#fff1dc', strength: 1 } };
  return { top: own.top, middle: own.middle, horizon: own.horizon, below: own.below, clear: own.clear, strength: 1, bounces: true, ...sky, sun: { ...sun, ...sky?.sun } };
}

/** Another sky in the place of a game's: it brings all of its own, and whether light bounces stays as it was. */
export const inPlaceOf = (was: Sky | undefined, to: Sky): Sky => ({ ...structuredClone(to), ...(was?.bounces === false ? { bounces: false } : null) });

const SIDES = ['In front', 'Front left', 'Left', 'Back left', 'Behind', 'Back right', 'Right', 'Front right'] as const;
/** Where the sun stands beside the way one faces at the start. */
export const sunFrom = (from: number, facing = 0): string => SIDES[Math.round((((from - facing) % 360) + 360) % 360 / 45) % 8]!;
export const sunHigh = (height: number): string => `${Math.round(height)}° high`;
