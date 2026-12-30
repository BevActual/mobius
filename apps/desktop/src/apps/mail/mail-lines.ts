import { linesOf } from '../../common/between/handing';

/** Mail made to fit a screen of 80 letters breaks its lines somewhere between here and there. */
const NARROWEST = 60, WIDEST = 80;

/**
 * The lines of some words picked in a message, for another app. Plain mail breaks a long line in two by itself: such a
 * piece goes back onto the line before it. One was broken when its next word would not have fitted, as wide as the
 * message's (`whole`) widest line.
 */
export function pickedLines(picked: string, whole: string): string[] {
  const widest = Math.max(0, ...whole.split(/\r?\n/).map((l) => l.trimEnd().length).filter((n) => n <= WIDEST));
  if (widest < NARROWEST) return linesOf(picked);
  const out: string[] = [];
  let before = '';
  // The first line may be picked from its middle: how long it was is known from the message.
  const first = picked.split(/\r?\n/, 1)[0]!;
  const full = whole.split(/\r?\n/).find((l) => first.trim() && l.trimEnd().endsWith(first.trimEnd())) ?? first;
  for (const [i, line] of picked.split(/\r?\n/).entries()) {
    const word = /^\s*(\S+)/.exec(line)?.[1] ?? '';
    const isNew = !word || !before.trim() || /^\s*(?:[-*+•>]|\d{1,3}[.)]|\[)/.test(line) || before.length + 1 + word.length <= widest || before.length > WIDEST;
    if (isNew) out.push(line); else out[out.length - 1] = `${out.at(-1)!.trimEnd()} ${line.trim()}`;
    before = (i === 0 ? full : line).trimEnd();
  }
  return linesOf(out.join('\n'));
}
