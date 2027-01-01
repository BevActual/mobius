import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NotesState } from '../../common/library/useNotes';
import { changedYears, NOTHING, parseRecord, readYears, starterRecord, writeRecord, type Happened, type HealthRecord } from './health-format';

interface Step { record?: readonly [string, string]; happened?: readonly [Happened, Happened] }

/** The open record and what happened beside it, and the one way to change either: a step that can be undone. */
export function useHealth(notes: NotesState) {
  const path = notes.page?.path ?? null;
  const parsed = useMemo(() => parseRecord(notes.text), [notes.text]);
  const record: HealthRecord = 'record' in parsed ? parsed.record : starterRecord();
  const [happened, setHappened] = useState<Happened | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const now = useRef({ happened, text: notes.text, path });
  now.current = { happened, text: notes.text, path };
  const stack = useRef<{ undo: Step[]; redo: Step[] }>({ undo: [], redo: [] });

  const load = useCallback(async (p: string) => {
    const files = await window.mobius.health?.years(p);
    if (now.current.path !== p) return;
    if (Array.isArray(files)) setHappened(readYears(files));
    else { setHappened(NOTHING); if (files) setNote(files.message); }
  }, []);
  useEffect(() => {
    setHappened(null); setNote(null); stack.current = { undo: [], redo: [] };
    if (path) void load(path);
  }, [path, load]);
  useEffect(() => {
    if (!path) return undefined;
    const beside = `${path.replace(/\.json$/, '')} files/`;
    return window.mobius.health?.onChanged((c) => { if (c.by !== 'person' && c.path && (c.path === path || c.path.startsWith(beside))) void load(path); });
  }, [path, load]);
  useEffect(() => { if (!note) return undefined; const t = setTimeout(() => setNote(null), 6000); return () => clearTimeout(t); }, [note]);

  const write = useCallback(async (was: Happened, next: Happened) => {
    const p = now.current.path;
    if (!p) return;
    setHappened(next);
    now.current.happened = next;
    for (const f of changedYears(was, next)) {
      const r = await window.mobius.health?.setYear(p, f.name, f.text);
      if (!r?.ok) setNote(`This was not kept: ${r?.message ?? 'Health is not available.'}`);
    }
  }, []);
  const apply = useCallback((s: Step, back: boolean) => {
    if (s.record) { const text = s.record[back ? 0 : 1]; now.current.text = text; notes.edit(text); }
    if (s.happened) void write(s.happened[back ? 1 : 0], s.happened[back ? 0 : 1]);
  }, [notes, write]);
  /** One change the person made, to the record, to what happened or to both. */
  const change = useCallback((next: { record?: HealthRecord; happened?: Partial<Happened> }) => {
    const { happened: was, text } = now.current, words = next.record ? writeRecord(next.record) : text;
    const step: Step = { ...(words !== text ? { record: [text, words] as const } : {}), ...(next.happened && was ? { happened: [was, { ...was, ...next.happened }] as const } : {}) };
    if (!step.record && !step.happened) return;
    stack.current.undo.push(step);
    stack.current.redo = [];
    apply(step, false);
  }, [apply]);
  const undo = useCallback(() => { const s = stack.current.undo.pop(); if (s) { stack.current.redo.push(s); apply(s, true); } }, [apply]);
  const redo = useCallback(() => { const s = stack.current.redo.pop(); if (s) { stack.current.undo.push(s); apply(s, false); } }, [apply]);
  return { path, record, problem: 'problem' in parsed && notes.page ? parsed.problem : null, happened, change, undo, redo, canUndo: stack.current.undo.length > 0, canRedo: stack.current.redo.length > 0, note, setNote, /** As they are this moment, for what comes back later. */ now };
}
export type HealthState = ReturnType<typeof useHealth>;
