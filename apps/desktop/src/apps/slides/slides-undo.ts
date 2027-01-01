import { useLayoutEffect, useRef } from 'react';
import { listHunks } from '../../common/pages/text-merge';

/** Where the deck's own steps are what Undo means while typing: the slide's words, its boxes and the presenter notes. */
export const DECK_WORDS = { 'data-own-undo': '' } as const;

/** Whether Undo from here takes back a step of the deck (a dialog's field over the deck keeps the browser's own). */
export const inDeckWords = (t: EventTarget | null): boolean => t instanceof Element && t.closest('[data-own-undo]') !== null;

/** Where the caret belongs once `was` has become `now` by a step taken: at the end of what changed. */
export function caretAfter(was: string, now: string): number {
  const most = Math.min(was.length, now.length);
  let start = 0;
  while (start < most && was[start] === now[start]) start++;
  let end = 0;
  while (end < most - start && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  return now.length - end;
}

/** Where the caret at `at` belongs once someone else has made `now` of `was`: beside the words it stood after. */
export function caretStays(was: string, now: string, at: number): number {
  let to = at;
  for (const h of listHunks(was.split(''), now.split(''))) {
    if (h.aFrom >= at) break;
    to = h.aTo <= at ? at + h.bTo - h.aTo : h.bTo;
  }
  return to;
}

/** Remembers the field being typed in before the words change; call what it gives back once they are drawn. With
 *  `stay` the caret keeps its place in the words around it: the change was someone else's. */
export function keepCaret(stay = false): () => void {
  const field = document.activeElement;
  if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) || !inDeckWords(field)) return () => {};
  const was = field.value;
  const from = stay ? field.selectionStart : null, to = stay ? field.selectionEnd : null;
  return () => {
    // A box that moved in the list is a new field, already typed in.
    const now = document.activeElement;
    if (!(now instanceof HTMLTextAreaElement || now instanceof HTMLInputElement) || !inDeckWords(now) || (now === field && now.value === was)) return;
    const place = (at: number | null) => (at === null ? caretAfter(was, now.value) : caretStays(was, now.value, at));
    now.setSelectionRange(place(from), place(to));
  };
}

/** Keeps the caret in place when `text` becomes something not written here (`mine`). */
export function useCaretStays(text: string, mine: () => string | null): void {
  const drawn = useRef(text);
  // Read before the new words are drawn: drawing them puts the caret at the end.
  const back = text !== drawn.current && text !== mine() ? keepCaret(true) : null;
  useLayoutEffect(() => { drawn.current = text; back?.(); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Where item `i` of a list is once the list has become `now`; null when it was taken out. */
export function indexAfter(was: readonly string[], now: readonly string[], i: number): number | null {
  let to = i;
  for (const h of listHunks(was, now)) {
    if (h.aFrom > i) break;
    if (h.aTo <= i) { to = i + h.bTo - h.aTo; continue; }
    return h.bFrom === h.bTo ? null : Math.min(h.bFrom + i - h.aFrom, h.bTo - 1);
  }
  return to;
}
