/** Where the deck's own steps are what Undo means while typing: the slide's words, its boxes and the presenter notes. */
export const DECK_WORDS = { 'data-own-undo': '' } as const;

/** Whether Undo from here takes back a step of the deck (a dialog's field over the deck keeps the browser's own). */
export const inDeckWords = (t: EventTarget | null): boolean => t instanceof Element && t.closest('[data-own-undo]') !== null;

/** Where the caret belongs once `was` has become `now`: at the end of what changed, not at the end of the field. */
export function caretAfter(was: string, now: string): number {
  const most = Math.min(was.length, now.length);
  let start = 0;
  while (start < most && was[start] === now[start]) start++;
  let end = 0;
  while (end < most - start && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  return now.length - end;
}

/** Remembers the field being typed in before a step; call what it gives back once the step is drawn. */
export function keepCaret(): () => void {
  const field = document.activeElement;
  if (!(field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) || !inDeckWords(field)) return () => {};
  const was = field.value;
  return () => {
    if (document.activeElement !== field || field.value === was) return;
    const at = caretAfter(was, field.value);
    field.setSelectionRange(at, at);
  };
}
