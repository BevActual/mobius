/**
 * A key alone that does something ("?", a letter) is easily pressed by someone who thinks they are typing: what they
 * just made has not taken the keyboard, or they left the field. One that comes right behind another letter is part of
 * a word, and not a shortcut.
 */
const WORD_MS = 700;
let last = 0;
let before = 0;

/** Whether this press writes something: a letter, a digit or a sign, with nothing but Shift held. A space or a held key is no word. */
export const writes = (e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; repeat?: boolean }): boolean => e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat;

/** Hears every press first, wherever the keyboard is. Called once, as the window starts. */
export function hearTyping(): () => void {
  const on = (e: KeyboardEvent) => { if (writes(e)) { before = last; last = e.timeStamp; } };
  window.addEventListener('keydown', on, true);
  return () => window.removeEventListener('keydown', on, true);
}

/** Whether the press being answered follows another one as in a word. */
export const inAWord = (): boolean => before > 0 && last - before < WORD_MS;
