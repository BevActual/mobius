import { useEffect, useRef } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { isLockedNote } from './note-lock';
import { boxesTicked, tasksTicked, withBox, type Ticked } from './note-ticks';
import type { NotesState } from './useNotes';
import type { TasksState } from './useTasks';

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

  const path = notes.page && !notes.page.way ? notes.page.path : null;
  const text = useRef({ path, text: notes.text });
  useEffect(() => {
    const was = text.current;
    text.current = { path, text: notes.text };
    if (!path || was.path !== path || was.text === notes.text) return;
    const { tasks: t } = now.current;
    const made = Object.entries(t.all).flatMap(([list, all]) => all.filter((x) => x.from?.kind === 'note' && x.from.id === path).map((task) => ({ list, task })));
    if (made.length === 0) return;
    for (const { words, done } of boxesTicked(was.text, notes.text, new Date())) {
      const found = made.find((m) => m.task.text === words && m.task.done !== done);
      if (found) void t.change(found.list, found.task, { done });
    }
  }, [path, notes.text]);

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
