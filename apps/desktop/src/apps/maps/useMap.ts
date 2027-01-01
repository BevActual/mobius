import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NotesState } from '../../common/library/useNotes';
import { EMPTY, parseMap, writeMap, type MapDoc } from './maps-format';

/** The open map and the one way to change it: a step that can be undone. With no map open, the first change makes one. */
export function useMap(notes: NotesState) {
  const path = notes.page?.path ?? null, parsed = useMemo(() => parseMap(notes.page ? notes.text : ''), [notes.text, notes.page]);
  const map = 'map' in parsed ? parsed.map : EMPTY;
  const [note, setNote] = useState<string | null>(null), [, drawn] = useState(0);
  const now = useRef({ text: notes.text, path }), stack = useRef<{ undo: [string, string][]; redo: [string, string][] }>({ undo: [], redo: [] }), waiting = useRef<((m: MapDoc) => MapDoc)[]>([]);
  now.current = { text: notes.text, path };
  useEffect(() => { stack.current = { undo: [], redo: [] }; drawn((n) => n + 1); }, [path]);
  useEffect(() => { if (!note) return undefined; const t = setTimeout(() => setNote(null), 6000); return () => clearTimeout(t); }, [note]);
  const put = useCallback((text: string) => { now.current.text = text; notes.edit(text); drawn((n) => n + 1); }, [notes]);
  const apply = useCallback((make: (m: MapDoc) => MapDoc) => {
    const was = now.current.text, read = parseMap(was);
    if ('problem' in read) { setNote(read.problem); return; }
    const next = writeMap(make(read.map));
    if (next === was) return;
    stack.current.undo.push([was, next]);
    stack.current.redo = [];
    put(next);
  }, [put]);
  // What was asked for while the first map was being made.
  useEffect(() => { if (path && waiting.current.length) for (const make of waiting.current.splice(0)) apply(make); }, [path, apply]);
  const change = useCallback((make: (m: MapDoc) => MapDoc) => {
    if (now.current.path) { apply(make); return; }
    waiting.current.push(make);
    if (waiting.current.length > 1) return;
    void (async () => {
      const folder = notes.notebooks[0]?.name ?? (await notes.createNotebook('Maps'));
      if (!folder || !(await notes.createPage(folder, 'My map'))) { waiting.current = []; setNote('A new map could not be made.'); }
    })();
  }, [apply, notes]);
  const undo = useCallback(() => { const s = stack.current.undo.pop(); if (s) { stack.current.redo.push(s); put(s[0]); } }, [put]);
  const redo = useCallback(() => { const s = stack.current.redo.pop(); if (s) { stack.current.undo.push(s); put(s[1]); } }, [put]);
  return { path, map, problem: 'problem' in parsed ? parsed.problem : null, change, undo, redo, canUndo: stack.current.undo.length > 0, canRedo: stack.current.redo.length > 0, note, setNote };
}
