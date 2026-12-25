/**
 * Words standing in a scene (scene-format.ts, kind `text`): their outlines come from a font this computer has, and are
 * given depth and rounded edges in Rust (crates/mobius-workspace/src/letters.rs). The file keeps only the words and how
 * they look. An answer takes a moment, as a join's does (scene-solids.ts); until it comes there is nothing to draw.
 */
import { isNotesFailure } from '@mobius/shared';
import type { Geometry, Letters } from './scene-format';
import { letterShapes } from './scene-letter-shapes';
import { creased } from './scene-modifiers';
import { fromRust, type Asked } from './scene-solids';

export type LetterMaker = (l: Letters) => Promise<Asked>;
const withRust: LetterMaker = async (l) => {
  const got = await window.mobius.scene?.letters?.(l);
  return !got ? { problem: 'Letters cannot be made here.' } : isNotesFailure(got) ? { problem: got.message } : got;
};
let maker: LetterMaker = withRust;
const shapes = new WeakMap<object, Geometry>();
/** Another way to make letters, for tests. */
export function setLetterMaker(to: LetterMaker | null) { maker = to ?? withRust; }

const keyOf = (l: Letters) => `letters:${JSON.stringify([l.text, l.style, l.height, l.depth, l.round ?? 0])}`;
const ask = (l: Letters) => fromRust(keyOf(l), () => maker(l));

/** Why the words cannot be made, if they cannot. */
export const letterProblem = (l: Letters): string | null => { const got = ask(l); return got && 'problem' in got ? got.problem : null; };

letterShapes.of = (l) => {
  const got = ask(l);
  if (!got || 'problem' in got) return null;
  let made = shapes.get(got);
  // Round sides are shaded round, corners stay sharp.
  if (!made) shapes.set(got, made = creased(got, 30));
  return made;
};
