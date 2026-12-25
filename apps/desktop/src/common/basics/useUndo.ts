import { useCallback, useEffect, useRef, useState } from 'react';
import { KeptSteps } from '../../review/kept-steps';
import { cameFrom, carriedAll } from '../../editor/live-text';

const LIMIT = 100;

type Steps = { back: string[]; ahead: string[] };
const fresh = (): Steps => ({ back: [], ahead: [] });

/** The steps of every file these editors have open or have left, by app and file, so a work tab that comes back to a
 * design or a board brings its history with it (docs/design/work-tabs.md). Stamped by the file's text. */
const KEPT = new KeptSteps<Steps>(24, (s, was, now) => {
  // Changed while away (another window through the live copy, Mobius): the steps take that change in too, if they can.
  const back = carriedAll(s.back, was, now);
  const ahead = back && carriedAll(s.ahead, was, now);
  return ahead ? { back: back!, ahead } : null;
});

/**
 * Undo and redo for an editor that writes its whole file on each change (Board, Design, CAD, Scene and the rest):
 * `record` is called with the text before a change, `undo` and `redo` write the text back. When the file changes some
 * other way (Mobius, another program), the history starts again, so undo never puts back what someone else did.
 *
 * The history is kept per file while Mobius is open: leaving a file (for another file, or another app's tab) and coming
 * back to it unchanged gives back its undo; coming back to it changed starts again. `scope` is the app, so two apps'
 * files of the same name keep their own. `canUndo` and `canRedo` say whether there is a step to take, for the bar's buttons.
 */
export function useUndo(scope: string, key: string | null, text: string, write: (text: string) => void) {
  const id = key === null ? null : `${scope}\u0000${key}`;
  const steps = useRef<Steps>(fresh());
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const tell = useCallback(() => { setCanUndo(steps.current.back.length > 0); setCanRedo(steps.current.ahead.length > 0); }, []);
  /** The text this editor last wrote or saw; anything else arriving means the history no longer fits. */
  const mine = useRef<string | null>(null);
  /** The file was just come to: its kept steps are checked against the first text seen for it. */
  const due = useRef(false);
  const settle = useCallback((now: string) => {
    if (!due.current || id === null) return;
    due.current = false;
    KEPT.arrived(id, now);
    steps.current = KEPT.get(id, fresh);
  }, [id]);
  useEffect(() => {
    if (id === null) { steps.current = fresh(); mine.current = null; due.current = false; tell(); return; }
    steps.current = KEPT.get(id, fresh);
    mine.current = null;
    due.current = true;
    tell();
    return () => {
      // Not yet checked since it was come to: the stamp from when it was last left still stands.
      if (mine.current !== null && !due.current) KEPT.left(id, mine.current);
      due.current = false;
    };
  }, [id, tell]);
  useEffect(() => {
    if (due.current) settle(text);
    else if (mine.current !== null && text !== mine.current) {
      // Changed in another window (live-text.ts): the steps take that change in too, so undo here takes back only
      // what was done here. Changed any other way (read again from the file): the history no longer fits.
      const s = steps.current;
      const back = cameFrom(text) === mine.current ? carriedAll(s.back, mine.current, text) : null;
      const ahead = back ? carriedAll(s.ahead, mine.current, text) : null;
      s.back = ahead ? back! : [];
      s.ahead = ahead ?? [];
    }
    mine.current = text;
    tell();
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  /** `merge` folds this change into the last one (typing in one place): one undo takes back both. */
  const record = useCallback((before: string, after: string, merge = false) => {
    if (before === after) return;
    settle(before);
    const s = steps.current;
    if (!merge || s.back.length === 0) s.back = [...s.back, before].slice(-LIMIT);
    s.ahead = [];
    mine.current = after;
    tell();
  }, [settle, tell]);
  const undo = useCallback(() => {
    settle(text);
    const s = steps.current;
    const prev = s.back.pop();
    if (prev === undefined) return false;
    s.ahead.push(text);
    mine.current = prev;
    tell();
    write(prev);
    return true;
  }, [settle, tell, text, write]);
  const redo = useCallback(() => {
    settle(text);
    const s = steps.current;
    const next = s.ahead.pop();
    if (next === undefined) return false;
    s.back.push(text);
    mine.current = next;
    tell();
    write(next);
    return true;
  }, [settle, tell, text, write]);
  return { record, undo, redo, canUndo, canRedo };
}
