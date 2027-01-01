/**
 * Suggestions as you type (Code, from a model on this computer): when to ask, what of the answer to show, and how
 * much of it a key takes. The model fills in the middle; the editor shows its answer as grey text at the cursor.
 */

/** What may follow the cursor on its line for a suggestion to make sense there: nothing, or only closing marks. */
const CLOSERS = /^[\s)\]}>'"`;,]*$/;

/** A suggestion is asked for at the end of a line (or before its closing marks), with one cursor and nothing selected. */
export function suggestsHere(lineAfter: string): boolean {
  return CLOSERS.test(lineAfter);
}

/**
 * The part of an answer to show: its trailing space and blank lines dropped, and the closing marks the line already
 * has after the cursor left out of its first line (a model often writes them again). Nothing when only space is left.
 */
export function ghostFrom(raw: string, lineAfter: string): string {
  let text = raw.replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  const closing = lineAfter.trim();
  if (closing) {
    const nl = text.indexOf('\n');
    const first = nl < 0 ? text : text.slice(0, nl);
    if (first.trimEnd().endsWith(closing)) {
      const cut = first.trimEnd().slice(0, -closing.length);
      text = cut + (nl < 0 ? '' : text.slice(nl));
    }
  }
  return text.trim() ? text : '';
}

/** Ctrl+Right takes the suggestion a word at a time: its leading space with the next word, or the next run of marks. */
export function nextWord(ghost: string): string {
  const m = /^(\s*)([\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]+)?/u.exec(ghost)!;
  return m[0] || ghost.slice(0, 1);
}

/** The suggestion after the person typed `typed` at the cursor: what is left of it when it began with that, else none. */
export function afterTyping(ghost: string, typed: string): string | null {
  return typed && ghost.startsWith(typed) && ghost.length > typed.length ? ghost.slice(typed.length) : null;
}
