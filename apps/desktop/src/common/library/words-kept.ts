/**
 * Another program wrote over what the person had saved in a page, and Mobius put their words aside (`keepOverwritten` in
 * useNotes.ts): said in one line (window/WordsKept.tsx), with a way to what was kept.
 */
export interface WordsKept {
  /** The page, as a workspace path (`notes/Work/Plan.md`), and what it is called. */
  file: string;
  name: string;
  /** Where the words are: a page of its own (a workspace path), or one of the page's versions. */
  copy?: string;
  version?: number;
}
const KEPT = 'mobius:words-kept';
export const sayWordsKept = (detail: WordsKept): void => { window.dispatchEvent(new CustomEvent<WordsKept>(KEPT, { detail })); };
export function onWordsKept(listener: (kept: WordsKept) => void): () => void {
  const heard = (e: Event) => listener((e as CustomEvent<WordsKept>).detail);
  window.addEventListener(KEPT, heard);
  return () => window.removeEventListener(KEPT, heard);
}

// A version asked for before its page is on screen waits for it.
const SHOW = 'mobius:show-version';
let waiting: { file: string; whenMs: number } | null = null;
export function showVersion(file: string, whenMs: number): void {
  waiting = { file, whenMs };
  window.dispatchEvent(new Event(SHOW));
}
/** Calls `show` when a version of `file` is asked for, at once when one already was. */
export function onShowVersion(file: string, show: (whenMs: number) => void): () => void {
  const take = () => {
    if (waiting?.file !== file) return;
    const { whenMs } = waiting;
    waiting = null;
    show(whenMs);
  };
  take();
  window.addEventListener(SHOW, take);
  return () => window.removeEventListener(SHOW, take);
}
