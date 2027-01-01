import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type NotesFailure, type TaskAt, type TaskChange, type TaskFrom, type TaskHeading, type TaskItem, type TaskList, type TaskListInfo, type TaskRepeat } from '@mobius/shared';
import { freedBy, SMART_VIEWS, type SmartView } from '../../common/time/tasks-view';

import { freeName } from '../../common/library/starts';
import { renamePieceItem } from '../../common/between/pieces';
export type TasksView = { kind: 'list'; name: string } | { kind: 'smart'; id: SmartView };
const UNDO_MS = 8000;
const RETRY_MS = 1000;
/** One task among all of them, for as long as its words are the same. */
export const taskKey = (list: string, text: string) => `${list}\u0000${text}`;

/** The view last open, so Tasks opens on it again (after a restart too). Per device; Today when there is none. */
const VIEW_KEY = 'mobius.tasks.view';
const TODAY: TasksView = { kind: 'smart', id: 'today' };
function rememberedView(): TasksView {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(VIEW_KEY) ?? 'null');
    if (typeof v === 'object' && v !== null) {
      const { kind, name, id } = v as Record<string, unknown>;
      if (kind === 'list' && typeof name === 'string' && name.length > 0 && name.length <= 200) return { kind, name };
      if (kind === 'smart' && SMART_VIEWS.some((s) => s.id === id)) return { kind, id: id as SmartView };
    }
  } catch { /* Nothing kept. */ }
  return TODAY;
}

/** A task the person picked to look at in the inspector: found again by its words, since lines move. */
export interface Picked { list: string; text: string }
/** What was just deleted, for Undo: a task (with its notes and subtasks) or a whole list. */
export type Deleted = { kind: 'task'; list: string; text: string; line: number; block: string } | { kind: 'list'; list: string; text: string }
  /** Several chosen tasks at once: each list's blocks, put back in line order. */
  | { kind: 'tasks'; count: number; blocks: { list: string; line: number; block: string }[] };
type Days = Pick<TaskItem, 'when' | 'due'>;
/** Tasks just given other days: what each had before, and the new days when it was one. */
export interface MovedDays { list: string; back: { text: string; was: Days }[]; to: Days | null }
/** A chosen task (many can be chosen with Ctrl/⌘- or Shift-click, as in Things), by its list, line and words. */
export interface Chosen { list: string; line: number; text: string }
const chosenKey = (c: Chosen) => `${c.list}\n${c.line}\n${c.text}`;

/** The Tasks app's state: every list and its tasks, the view that is open, and changes that show at once. */
export function useTasks() {
  const api = window.mobius.tasks;
  const [lists, setLists] = useState<TaskListInfo[]>([]);
  const [all, setAll] = useState<Record<string, TaskItem[]>>({});
  // Each list's headings (`## Packing`), in file order: their tasks are their sections.
  const [headings, setHeadings] = useState<Record<string, TaskHeading[]>>({});
  const [view, setViewState] = useState<TasksView>(rememberedView);
  useEffect(() => { try { window.localStorage.setItem(VIEW_KEY, JSON.stringify(view)); } catch { /* Not kept. */ } }, [view]);
  const [message, setMessage] = useState('');
  // False until the lists are first read, so the page shows placeholder rows, not "nothing here".
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Picked | null>(null);
  const [deleted, setDeleted] = useState<Deleted | null>(null);
  // Many chosen at once, for doing one thing to all of them (the bar's Selection group).
  const [chosen, setChosenState] = useState<Chosen[]>([]);
  const setChosen = useCallback((next: Chosen[]) => { const seen = new Set<string>(); setChosenState(next.filter((c) => !seen.has(chosenKey(c)) && seen.add(chosenKey(c)))); }, []);
  const isChosen = useCallback((list: string, task: TaskItem) => chosen.some((c) => c.list === list && c.line === task.line && c.text === task.text), [chosen]);
  // The task just ticked off, for Undo: it leaves the list, so the toast is the one way back short of Completed.
  const [finished, setFinished] = useState<(Picked & { freed: string[] }) | null>(null);
  // Days just changed on the timeline, for Undo: each task by its words, and the days it had.
  const [moved, setMoved] = useState<MovedDays | null>(null);
  // The tasks (taskKey) Mobius added last, to be seen arriving (arrive.ts).
  const [made, setMade] = useState<ReadonlySet<string>>(new Set());
  const live = useRef(all);
  live.current = all;
  /** Mobius's starts: the sidebar hands over how to fill the message box, for the page's own starts. */
  const ask = useRef<((prompt: string) => void) | null>(null);
  /** Told when a list gets another name, so a space follows its own; the window sets it (App.tsx). */
  const renamed = useRef<((from: string, to: string) => void) | null>(null);
  /** Opens a new event in Calendar for a task, to be added there; the window sets it (App.tsx). */
  const setAside = useRef<((list: string, task: TaskItem) => void) | null>(null);

  // Changes sent and not yet answered. A reply to an earlier change, or a reload, can land before them;
  // laying them over what came back keeps a switch or field from flicking back to its old value.
  const pending = useRef(new Map<number, { list: string; text: string; what: TaskChange }>());
  const sent = useRef(0);
  const withPending = useCallback((list: string, tasks: TaskItem[]) => {
    let out = tasks;
    for (const p of pending.current.values()) {
      if (p.list !== list) continue;
      out = out.map((t) => (t.text === p.text || (p.what.text !== undefined && t.text === p.what.text.trim()) ? { ...t, ...p.what, text: p.what.text !== undefined ? p.what.text.trim() : t.text, due: p.what.due === undefined ? t.due : p.what.due } : t));
    }
    return out;
  }, []);

  const setView = useCallback((next: TasksView) => { setViewState(next); setQuery(''); setPicked(null); setChosenState([]); }, []);

  // Reads can overlap (start-up, a view opening, a change notice): only the newest one paints.
  const reads = useRef(0);
  const retried = useRef(false);
  /** The lists have been read once: before that every task is new, and none was just made. */
  const known = useRef(false);
  const refreshRef = useRef<() => Promise<Record<string, TaskItem[]>>>(async () => ({}));
  const read = useCallback(async (byMobius: boolean): Promise<Record<string, TaskItem[]>> => {
    const mine = ++reads.current;
    const got = await api?.lists().catch((e: unknown) => ({ ok: false, message: String(e) }) as NotesFailure);
    if (got && isNotesFailure(got)) console.warn(`[mobius] tasks: the lists could not be read: ${got.message}`);
    if (mine !== reads.current) return live.current;
    if (!got || isNotesFailure(got)) {
      // Read again once, in case it failed while Mobius was still starting; nothing else may ask again soon.
      if (got && !retried.current) { retried.current = true; window.setTimeout(() => void refreshRef.current(), RETRY_MS); }
      setLoaded(true);
      return live.current;
    }
    retried.current = false;
    // In the lists' own order from the start: the pages that show several lists go by it, not by which was read first.
    const next: Record<string, TaskItem[]> = Object.fromEntries(got.map((l) => [l.name, []]));
    const heads: Record<string, TaskHeading[]> = {};
    await Promise.all(got.map(async (l) => {
      const one = await api!.read(l.name).catch((e: unknown) => ({ ok: false, message: String(e) }) as NotesFailure);
      if (isNotesFailure(one)) console.warn(`[mobius] tasks: ${l.name} could not be read: ${one.message}`);
      next[l.name] = isNotesFailure(one) ? [] : one.tasks;
      heads[l.name] = isNotesFailure(one) ? [] : one.headings ?? [];
    }));
    for (const l of Object.keys(next)) next[l] = withPending(l, next[l]!);
    if (mine !== reads.current) return next;
    if (byMobius && known.current) {
      const keys = (all: Record<string, TaskItem[]>) => Object.entries(all).flatMap(([l, ts]) => ts.map((t) => taskKey(l, t.text)));
      const had = new Set(keys(live.current));
      setMade(new Set(keys(next).filter((k) => !had.has(k))));
    }
    known.current = true;
    setLists(got);
    setAll(next);
    setHeadings(heads);
    setLoaded(true);
    return next;
  }, [api, withPending]);
  const refresh = useCallback(() => read(false), [read]);
  refreshRef.current = refresh;

  // Another way of the space shown, or the real one again (useWays.ts): Tasks is told to read again, and what could be
  // undone or was chosen was in the lists it came from.
  const wayShown = useRef<string | null>(null);
  useEffect(() => window.mobius.ways?.onChanged((change) => {
    if (change.showing === wayShown.current) return;
    wayShown.current = change.showing;
    setDeleted(null);
    setFinished(null);
    setChosenState([]);
  }), []);
  useEffect(() => {
    // A remembered list that is gone (deleted, renamed) opens Today instead.
    void refresh().then((got) => setViewState((v) => (v.kind === 'list' && !(v.name in got) ? TODAY : v)));
    return api?.onChanged((change) => { void read(change.by !== 'person' && change.by !== 'undo'); });
  }, [api, read, refresh]);

  // The lists are ordinary files another editor may change: read them again when one is saved, a view opens or the
  // window comes back.
  useEffect(() => api?.onDisk?.(() => void refresh()), [api, refresh]);
  useEffect(() => { void refresh(); }, [view, refresh]);
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => { window.removeEventListener('focus', again); document.removeEventListener('visibilitychange', again); };
  }, [refresh]);
  // A note or document that moved, or whose folder was renamed: the tasks made from it follow.
  useEffect(() => {
    const moved = async (moves: { from: string; to: string }[]) => {
      for (const { from: was, to: now } of moves) {
        const folder = was.split('/')[0]!, mine = folder === 'notes' ? 'note' : folder === 'docs' ? 'doc' : null;
        if (!mine || !now.startsWith(`${folder}/`)) continue;
        const [from, to] = [was.slice(folder.length + 1), now.slice(folder.length + 1)];
        let any = false;
        for (const [list, all] of Object.entries(live.current)) {
          for (const t of all) {
            if (t.from?.kind !== mine) continue;
            const id = t.from.id === from ? to : t.from.id.startsWith(`${from}/`) ? to + t.from.id.slice(from.length) : null;
            if (id !== null) { any = true; await api?.update(list, t.line, t.text, { from: { ...t.from, id } }).catch(() => undefined); }
          }
        }
        if (any) await refreshRef.current();
      }
    };
    return window.mobius.files?.onMoved?.((moves) => void moved(moves));
  }, [api]);
  // Undo is offered for a few seconds.
  useEffect(() => {
    if (!deleted) return undefined;
    const t = window.setTimeout(() => setDeleted(null), UNDO_MS);
    return () => window.clearTimeout(t);
  }, [deleted]);
  useEffect(() => {
    if (!finished) return undefined;
    const t = window.setTimeout(() => setFinished(null), UNDO_MS);
    return () => window.clearTimeout(t);
  }, [finished]);

  useEffect(() => {
    if (!moved) return undefined;
    const t = window.setTimeout(() => setMoved(null), UNDO_MS);
    return () => window.clearTimeout(t);
  }, [moved]);

  /** Apply what the window got back for one list, or say what went wrong and reload. */
  const settle = useCallback(async (result: TaskList | { ok: false; message: string; conflict?: boolean } | undefined) => {
    if (!result) return false;
    if (isNotesFailure(result)) {
      setMessage(result.conflict ? '' : result.message);
      await refresh();
      return false;
    }
    setMessage('');
    setAll((cur) => ({ ...cur, [result.list]: withPending(result.list, result.tasks) }));
    setHeadings((cur) => ({ ...cur, [result.list]: result.headings ?? [] }));
    const open = result.tasks.filter((t) => !t.done).length;
    setLists((cur) => cur.map((l) => (l.name === result.list ? { ...l, open, done: result.tasks.length - open } : l)));
    return true;
  }, [refresh, withPending]);

  const add = useCallback(async (list: string, text: string, due: string | null, options?: { flagged?: boolean; under?: TaskAt; heading?: TaskAt; time?: string; repeat?: TaskRepeat; when?: string; from?: TaskFrom }) => {
    if (!(list in live.current)) await refresh();
    return settle(await api?.add(list, text, due, options));
  }, [api, settle, refresh]);

  const change = useCallback(async (list: string, task: TaskItem, what: TaskChange) => {
    // Shown at once; the reply (or a reload, if it was refused) settles it.
    setAll((cur) => ({ ...cur, [list]: (cur[list] ?? []).map((t) => (t.line === task.line ? { ...t, ...what, due: what.due === undefined ? t.due : what.due } : t)) }));
    if (what.text !== undefined) setPicked((p) => (p && p.list === list && p.text === task.text ? { list, text: what.text!.trim() } : p));
    const id = ++sent.current;
    pending.current.set(id, { list, text: task.text, what });
    let result: Awaited<ReturnType<NonNullable<typeof api>['update']>> | undefined;
    try { result = await api?.update(list, task.line, task.text, what); } finally { pending.current.delete(id); }
    return settle(result);
  }, [api, settle]);

  const remove = useCallback(async (list: string, task: TaskItem) => {
    setAll((cur) => ({ ...cur, [list]: (cur[list] ?? []).filter((t) => t.line !== task.line && t.parent !== task.line) }));
    setPicked((p) => (p && p.list === list && p.text === task.text ? null : p));
    const result = await api?.remove(list, task.line, task.text);
    const ok = await settle(result);
    if (ok && result && !isNotesFailure(result) && result.removed) { setFinished(null); setMoved(null); setDeleted({ kind: 'task', list, text: task.text, line: result.removed.line, block: result.removed.text }); }
    return ok;
  }, [api, settle]);

  /** Ticks a task off and offers Undo. A repeating task only moves on to its next date, so it stays and needs none. */
  const complete = useCallback(async (list: string, task: TaskItem) => {
    const freed = freedBy(task, live.current[list] ?? []);
    const ok = await change(list, task, { done: true });
    if (ok && !task.repeat) { setDeleted(null); setMoved(null); setFinished({ list, text: task.text, freed }); }
    return ok;
  }, [change]);
  const undoComplete = useCallback(async () => {
    const f = finished;
    if (!f) return false;
    setFinished(null);
    const task = (live.current[f.list] ?? []).find((t) => t.text === f.text && t.done);
    return task ? change(f.list, task, { done: false }) : false;
  }, [change, finished]);

  /** New days for one or more tasks of a list (the timeline), with one Undo for all of them and for `first`, the task whose move they follow. */
  const setDays = useCallback(async (list: string, items: readonly { task: TaskItem; to: Days }[], first?: TaskItem) => {
    const back = [...(first ? [first] : []), ...items.map((i) => i.task)].map((t) => ({ text: t.text, was: { when: t.when ?? null, due: t.due } }));
    setDeleted(null);
    setFinished(null);
    setMoved({ list, back, to: first ? null : items[0]!.to });
    let ok = true;
    for (const { task, to } of items) ok = (await change(list, task, to)) && ok;
    if (!ok) setMoved(null);
    return ok;
  }, [change]);
  const undoMoved = useCallback(async () => {
    const m = moved;
    if (!m) return false;
    setMoved(null);
    let ok = true;
    for (const { text, was } of m.back) {
      const task = (live.current[m.list] ?? []).find((t) => t.text === text && !t.done);
      if (task) ok = (await change(m.list, task, was)) && ok;
    }
    return ok;
  }, [change, moved]);

  const undoDelete = useCallback(async () => {
    const d = deleted;
    if (!d) return false;
    setDeleted(null);
    if (d.kind === 'task') return api?.restore ? settle(await api.restore(d.list, d.line, d.block)) : false;
    if (d.kind === 'tasks') {
      // Back in line order, so each goes where it was.
      let ok = true;
      for (const b of [...d.blocks].sort((x, y) => x.list.localeCompare(y.list) || x.line - y.line)) ok = (api?.restore ? await settle(await api.restore(b.list, b.line, b.block)) : false) && ok;
      return ok;
    }
    const back = await api?.restoreList?.(d.list, d.text);
    if (!back || isNotesFailure(back)) { if (back) setMessage(back.message); return false; }
    await refresh();
    setViewState({ kind: 'list', name: back.name });
    return true;
  }, [api, deleted, settle, refresh]);

  /** Move a task (with its subtasks) to the end of `to`, or before a task there. */
  const move = useCallback(async (list: string, task: TaskItem, to: string, before?: TaskItem) => {
    if (!api?.move || (before && before.line === task.line && list === to)) return false;
    const ok = await settle(await api.move(list, task.line, task.text, to, before ? { line: before.line, expect: before.text } : undefined));
    if (ok) {
      await refresh();
      setPicked((p) => (p && p.list === list && p.text === task.text ? { list: to, text: task.text } : p));
    }
    return ok;
  }, [api, settle, refresh]);

  /** Headings in a list: a new one at the end, new words, or gone (its tasks stay, in the section above). */
  const addHeading = useCallback(async (list: string, text: string) => (api?.addHeading ? settle(await api.addHeading(list, text)) : false), [api, settle]);
  const renameHeading = useCallback(async (list: string, h: TaskHeading, to: string) => (api?.renameHeading ? settle(await api.renameHeading(list, h.line, h.text, to)) : false), [api, settle]);
  const removeHeading = useCallback(async (list: string, h: TaskHeading) => (api?.removeHeading ? settle(await api.removeHeading(list, h.line, h.text)) : false), [api, settle]);
  /** A task to the end of a heading's section, or (`null`) to the part above the first heading. */
  const moveInto = useCallback(async (list: string, task: TaskItem, h: TaskHeading | null) => (
    api?.moveInto ? settle(await api.moveInto(list, task.line, task.text, h ? { line: h.line, expect: h.text } : undefined)) : false
  ), [api, settle]);

  /**
   * One thing done to every chosen task: a change, Delete (one Undo puts them all back), or Move to a list. Done from
   * the last line up in each list, so a task taken out never moves the ones still to do.
   */
  const bulk = useCallback(async (what: { change: TaskChange } | { remove: true } | { move: string }) => {
    const items = chosen.map((c) => ({ c, task: (live.current[c.list] ?? []).find((t) => t.line === c.line && t.text === c.text) }))
      .filter((x): x is { c: Chosen; task: TaskItem } => x.task !== undefined)
      // A subtask goes with its task when both are chosen.
      .filter((x, _, all) => !('remove' in what || 'move' in what) || x.task.parent == null || !all.some((p) => p.c.list === x.c.list && p.task.line === x.task.parent))
      .sort((a, b) => a.c.list.localeCompare(b.c.list) || b.task.line - a.task.line);
    setChosenState([]);
    setPicked(null);
    if ('change' in what) {
      for (const { c, task } of items) await change(c.list, task, what.change);
      return true;
    }
    if ('move' in what) {
      if (!api?.move) return false;
      for (const { c, task } of items) if (c.list !== what.move) await settle(await api.move(c.list, task.line, task.text, what.move));
      await refresh();
      return true;
    }
    const blocks: { list: string; line: number; block: string }[] = [];
    for (const { c, task } of items) {
      const result = await api?.remove(c.list, task.line, task.text);
      if (await settle(result) && result && !isNotesFailure(result) && result.removed) blocks.push({ list: c.list, line: result.removed.line, block: result.removed.text });
    }
    if (blocks.length) { setFinished(null); setMoved(null); setDeleted({ kind: 'tasks', count: blocks.length, blocks }); }
    return true;
  }, [api, change, chosen, refresh, settle]);

  const clearDone = useCallback(async (list: string) => settle(await api?.clearDone(list)), [api, settle]);

  /** How many lists were made here: each one leaves the keyboard in the field for its first task. */
  const [listsMade, setListsMade] = useState(0);
  const createList = useCallback(async (name: string) => {
    const made = await api?.createList(name);
    if (!made || isNotesFailure(made)) { if (made) setMessage(made.message); return null; }
    await refresh();
    setView({ kind: 'list', name: made.name });
    setListsMade((n) => n + 1);
    return made.name;
  }, [api, refresh, setView]);

  /** A list made from one of the starts (starts.ts), then shown. */
  const startList = useCallback(async (start: { name: string; text: string }) => {
    const made = await api?.restoreList?.(freeName(start.name, lists), start.text);
    if (!made || isNotesFailure(made)) { if (made) setMessage(made.message); return null; }
    await refresh();
    setView({ kind: 'list', name: made.name });
    setListsMade((n) => n + 1);
    return made.name;
  }, [api, lists, refresh, setView]);

  const renameList = useCallback(async (list: string, to: string) => {
    const done = await api?.renameList?.(list, to);
    if (!done || isNotesFailure(done)) { if (done) setMessage(done.message); return null; }
    setMessage('');
    renamePieceItem('tasks.list', list, done.name);
    renamed.current?.(list, done.name);
    await refresh();
    setViewState((v) => (v.kind === 'list' && v.name === list ? { kind: 'list', name: done.name } : v));
    return done.name;
  }, [api, refresh]);

  const deleteList = useCallback(async (list: string) => {
    const done = await api?.deleteList?.(list);
    if (!done || isNotesFailure(done)) { if (done) setMessage(done.message); return false; }
    setMessage('');
    if (done.text !== undefined) setDeleted({ kind: 'list', list, text: done.text });
    await refresh();
    setViewState((v) => (v.kind === 'list' && v.name === list ? TODAY : v));
    return true;
  }, [api, refresh]);

  /** The picked task as it is now, if it is still there. */
  const pickedTask = picked ? (all[picked.list] ?? []).find((t) => t.text === picked.text) ?? null : null;

  return {
    available: api !== undefined, loaded: loaded || api === undefined, lists, all, headings, view, setView, message, query, setQuery, picked: pickedTask ? { list: picked!.list, task: pickedTask } : null, pick: setPicked,
    deleted, undoDelete, dismissDeleted: () => setDeleted(null), ask, setAside, renamed,
    chosen, setChosen, isChosen, bulk,
    finished, undoComplete, dismissFinished: () => setFinished(null),
    moved, setDays, undoMoved, dismissMoved: () => setMoved(null),
    /** Undo for whatever was last done that offers it: a delete, a tick or new days. */
    undoLast: () => (deleted ? undoDelete() : finished ? undoComplete() : moved ? undoMoved() : Promise.resolve(false)),
    add, change, complete, remove, move, clearDone, addHeading, renameHeading, removeHeading, moveInto, createList, startList, listsMade, canStart: Boolean(api?.restoreList), renameList, deleteList, made, refresh,
  };
}

export type TasksState = ReturnType<typeof useTasks>;
