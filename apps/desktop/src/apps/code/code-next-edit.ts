/**
 * Next edit: after the person changes one word into another (a name, mostly), the other places in the file that still
 * have the old word are offered one by one; Tab makes the same change at the next of them and goes there, Esc puts
 * the offer away. Worked out from what was typed, so it needs no model and is never wrong about what changed.
 */

const WORD = /[\p{L}\p{N}_$]/u;
const isWord = (c: string | undefined) => c !== undefined && WORD.test(c);

/** The word around `[from, to)` in `text`, as its start and end (the span itself when it is inside no word). */
function wordAround(text: string, from: number, to: number): [number, number] {
  let a = from;
  let b = to;
  while (a > 0 && isWord(text[a - 1])) a--;
  while (b < text.length && isWord(text[b])) b++;
  return [a, b];
}

export interface WordEdit {
  /** The word as it was. */
  old: string;
  /** What it became. */
  now: string;
  /** Where the changed word starts in the new text. */
  at: number;
}

/**
 * The one word `before` → `after` changed, when that is all that changed: one run of text replaced, inside one word,
 * the word before and after both names (letters, digits, _ or $; not starting with a digit), different, and the old one
 * two characters or more. Anything else (a line typed, a word added) is not a rename and gives null.
 */
export function editedWord(before: string, after: string): WordEdit | null {
  if (before === after) return null;
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before[start] === after[start]) start++;
  let end = 0;
  while (end < max - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  const [oa, ob] = wordAround(before, start, before.length - end);
  const [na, nb] = wordAround(after, start, after.length - end);
  const old = before.slice(oa, ob);
  const now = after.slice(na, nb);
  if (oa !== na || before.length - ob !== after.length - nb) return null;
  const name = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;
  if (!name.test(old) || !name.test(now) || old === now || old.length < 2) return null;
  return { old, now, at: na };
}

/** Where `word` stands as a whole word in `text`, the first at or after `from` first, then the rest from the top. */
export function nextPlaces(text: string, word: string, from: number): number[] {
  if (!word) return [];
  const all: number[] = [];
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + word.length)) {
    if (!isWord(text[i - 1]) && !isWord(text[i + word.length])) all.push(i);
  }
  return [...all.filter((i) => i >= from), ...all.filter((i) => i < from)];
}
