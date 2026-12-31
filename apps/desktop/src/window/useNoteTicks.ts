import { useEffect, useRef } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { isLockedNote } from '../common/library/note-lock';
import { NOTE_TICKED_EVENT, boxesTicked, noteTaskKey, noteTasks, tasksTicked, withBox, type NoteTicked, type Ticked } from '../apps/notes/note-ticks';
import type { NotesState } from '../common/library/useNotes';
import type { TasksState } from '../apps/tasks/useTasks';

/** Ticks one box of a note that is not open, in its file. Read again when it changed in between; a locked one is left. */
async function tickInFile(path: string, { words, done }: Ticked): Promise<void> {
  const api = window.mobius.notes;
  for (let tries = 0; api && tries < 3; tries++) {
    const got = await api.read(path);
    if (isNotesFailure(got) || got.way || isLockedNote(got.content)) return;
    const next = withBox(got.content, words, done, new Date());
    if (next === null) return;
    const saved = await api.save(path, next, got.modified);
    if (!isNotesFailure(saved) || !saved.conflict) return;
  }
}

/**
 * Ticking a note's line ticks the task made from it, and the other way round. Only a change seen here is passed on, and
 * only to one that does not have it already, so the two never answer each other. `files`: this window also writes to
 * notes that are not open, which one window does for all.
 */
export function useNoteTicks(notes: NotesState, tasks: TasksState, files: boolean): void {
  const now = useRef({ notes, tasks, files });
  now.current = { notes, tasks, files };

  /** Boxes ticked in a note: the tasks made from their lines are ticked too. */
  const passOn = useRef(({ note, before, after }: NoteTicked) => {
    const { tasks: t } = now.current;
    const made = noteTasks(t.all);
    if (![...made.values()].some((m) => m.note === note)) return;
    for (const { words, done } of boxesTicked(before, after, new Date())) {
      const found = made.get(noteTaskKey(note, words));
      if (found && found.task.done !== done) void t.change(found.list, found.task, { done });
    }
  });

  const path = notes.page && !notes.page.way ? notes.page.path : null;
  const text = useRef({ path, text: notes.text });
  useEffect(() => {
    const was = text.current;
    text.current = { path, text: notes.text };
    if (!path || was.path !== path || was.text === notes.text) return;
    passOn.current({ note: path, before: was.text, after: notes.text });
  }, [path, notes.text]);
  // On the wall of notes, a line is ticked in a note that is not open.
  useEffect(() => {
    const on = (e: Event) => passOn.current((e as CustomEvent<NoteTicked>).detail);
    window.addEventListener(NOTE_TICKED_EVENT, on);
    return () => window.removeEventListener(NOTE_TICKED_EVENT, on);
  }, []);

  const lists = useRef(tasks.all);
  const writing = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    const was = lists.current;
    lists.current = tasks.all;
    for (const ticked of tasksTicked(was, tasks.all)) {
      const { notes: n } = now.current;
      if (n.page && !n.page.way && n.page.path === ticked.note) {
        const next = withBox(n.textNow(), ticked.words, ticked.done, new Date());
        if (next !== null) n.edit(next);
      } else if (now.current.files) {
        // One after another: several ticked at once can be lines of one note.
        writing.current = writing.current.then(() => tickInFile(ticked.note, ticked)).catch(() => undefined);
      }
    }
  }, [tasks.all]);
}
