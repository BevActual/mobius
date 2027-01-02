/** How a game is photographed: the film looks there are, and a lens as the engine has it where the game says nothing (crates/mobius-play/world/src/lens.rs). */
import type { Lens } from './play-format';

export const LOOKS: readonly { id: string; name: string }[] = [
  { id: 'golden', name: 'Golden' }, { id: 'cold', name: 'Cold' }, { id: 'faded', name: 'Faded' }, { id: 'bleached', name: 'Bleached' },
  { id: 'vivid', name: 'Vivid' }, { id: 'cinema', name: 'Cinema' }, { id: 'black-and-white', name: 'Black and white' },
];
export const USUAL_LENS = { much: 1, blur: 0.4, bright: 0, adapts: true, glow: 0.3, corners: 0, grain: 0, smear: 0 } as const;

/** A lens with something changed, and nothing said that is as usual; none when all of it is. */
export function lensWith(lens: Lens | undefined, to: { [K in keyof Lens]?: Lens[K] | undefined }): Lens | undefined {
  const all = Object.entries({ ...lens, ...to }).filter(([k, v]) => v !== undefined && v !== (USUAL_LENS as Record<string, unknown>)[k]);
  // What is said of a look, or of what is not in focus, goes with it.
  const has = (k: string) => all.some(([x]) => x === k), left = all.filter(([k]) => (k !== 'much' || has('look')) && (k !== 'blur' || has('focus')));
  return left.length ? (Object.fromEntries(left) as Lens) : undefined;
}
export const brightWords = (v: number): string => { const how = Math.abs(v) < 0.05 ? null : Math.abs(v) < 0.75 ? 'A little ' : Math.abs(v) < 1.75 ? '' : 'Much '; if (how === null) return 'As it is'; const words = `${how}${v > 0 ? 'brighter' : 'darker'}`; return words.charAt(0).toUpperCase() + words.slice(1); };
export const blurWords = (v: number): string => (v < 0.3 ? 'A little soft' : v < 0.6 ? 'Soft' : v < 0.85 ? 'Very soft' : 'Dreamy');
