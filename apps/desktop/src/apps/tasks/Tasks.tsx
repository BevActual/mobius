import { PagePreview, Starts } from '../../common/library/StartChoices';
import { TASK_STARTS } from '../../common/library/starts';
import { assignEntries, taskAssignment } from '../../common/people/assign';
import { startBranch } from '../code/code-branch';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { onCommand } from '../../common/basics/commands';
import type { ProjectMilestone, TaskAt, TaskHeading, TaskItem, TaskRepeat } from '@mobius/shared';
import { canWaitFor, isWaiting, waitsWords, arrange, byDay, byDone, byList, DEFAULT_LIST_NAME, planDay, SOMEDAY, upcomingDay, whenLabel, TASK_FILTERS, TASK_SORTS, type TaskFilter, type TaskSort, dueLabel, isoDay, listColor, nest, REPEATS, repeatName, searchTasks, SMART_VIEWS, tagSearched, tasksTagged, withTags, smartName, smartView, splitDone, tasksGlance, timeWords, type Located, type SmartView } from '../../common/time/tasks-view';
import { taskKey, type Chosen, type TasksState } from './useTasks';
import { useArrivals } from '../../common/basics/arrive';
import { ChangeBar, ReviewActions, WhyThis } from '../../review/ReviewBar';
import { keepTurn, turnId } from '../../review/ReviewStrip';
import { useTurnFileChanged } from '../../common/work/liveMarks';
import { tasksIn } from '../../common/time/tasks-view';
import { FromRow } from '../../common/between/GoesWith';
import type { HubTarget } from '../../common/work/search-hub';
import { NewTask, NewTaskFoot } from './NewTask';
import { TasksNext, TasksToday, useEventsToday, useMinute } from './TasksToday';
import { doneToday } from './tasks-day';
import { SideNew, type Start } from '../../common/library/SideNew';
import { FromMobius } from '../../common/between/FromMobius';
import { AppSidebar, DateField, Menu, PointMenu, Select, SidebarRow, SidebarSearch, SidebarSection, Switch, TimeField, ToolbarControls, UndoToast, PanelLayout, PanelTab, useInspector, useNoSide, useOneBar, useToolbarTabs, ToolbarUndoFrom, type MenuEntry, type PanelSpec } from '../../ui';
import { TasksAs, TasksBar, TasksOver, type ListAs, type TasksLook } from './TasksBar';
import { TasksTimeline } from './TasksTimeline';
import { daysOf } from '../../common/time/task-days';
import { spanWords } from './tasks-timeline';
import './tasks.css';
import './tasks-one.css';
import './tasks-desk.css';
import { showPiece } from '../../common/between/pieces';
import { foldWhile } from '../../common/basics/app-motion';
import { FADE_MS, GROW_MS } from '../../common/basics/motion';
import { AppGlance, useGlanceSlot } from '../../common/basics/PanelSlots';
import { TaskRepeatDialog } from './TaskRepeatDialog';

/** The Repeat menu's last choice: opens the custom repeat sheet. */
const CUSTOM = '__custom';

/** Tasks' Glance (Instrument, "The Mobius panel: slots"): across every list, what is overdue, due today and flagged. */
const TASKS_TABS = [{ id: 'home', label: 'Home', key: 'H' }] as const;
function TasksTabs() {
  useToolbarTabs(TASKS_TABS);
  return null;
}
const barText = (label: string, title: string, onClick: () => void, pressed?: boolean) => (
  <button type="button" className="strip-btn bar-text-btn" title={title} {...(pressed === undefined ? {} : { 'aria-pressed': pressed })} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{label}</button>
);

export function TasksGlance({ tasks }: { tasks: TasksState }) {
  const slot = useGlanceSlot();
  if (!slot) return null;
  return <AppGlance slot={slot} title="Your day" facts={tasksGlance(tasks.all, new Date())} />;
}

/** A task being dragged: which list it is in and where. */
const DRAG = 'application/x-mobius-task';
interface Dragged { list: string; line: number; text: string }
const dragged = (e: DragEvent): Dragged | null => { try { return JSON.parse(e.dataTransfer.getData(DRAG)) as Dragged; } catch { return null; } };
const isTaskDrag = (e: DragEvent) => e.dataTransfer.types.includes(DRAG);
const findTask = (tasks: TasksState, d: Dragged) => (tasks.all[d.list] ?? []).find((t) => t.line === d.line && t.text === d.text) ?? null;
const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
const DEADLINE_KEYS = MOD === '⌘' ? '⌘⇧D' : 'Ctrl+Shift+D';

/** The field a new task is typed in: at the top of the page, or at its foot. */
const addField = (page: Element | null) => (page?.closest('.tasks-page') ?? page)?.querySelector<HTMLInputElement>('input[aria-label="New task"]') ?? null;

/** Moves the keyboard to the task row before or after this one on the page (or back to the add field from the first). */
function stepRow(from: HTMLElement, by: 1 | -1): HTMLElement | null {
  const page = from.closest('.tasks-main');
  if (!page) return null;
  const rows = [...page.querySelectorAll<HTMLElement>('.task-line[tabindex]')];
  const at = rows.indexOf(from);
  const next = rows[at + by];
  if (next) { next.focus(); next.scrollIntoView({ block: 'nearest' }); }
  else if (by === -1) addField(page)?.focus();
  return next ?? null;
}

/** The task a row stands for, from its `data-choose`. */
function choiceOf(row: HTMLElement): Chosen | null {
  try { return JSON.parse(row.dataset.choose ?? 'null') as Chosen | null; } catch { return null; }
}
/** Every task row on the page from the one for `anchor` to `to`, either way round (Shift-click). */
function rowsBetween(to: HTMLElement, anchor: Chosen | undefined): Chosen[] {
  const page = to.closest('.tasks-main');
  if (!page || !anchor) return [];
  const rows = [...page.querySelectorAll<HTMLElement>('.task-line[data-choose]')];
  const end = rows.indexOf(to);
  const start = rows.findIndex((r) => { const c = choiceOf(r); return c?.list === anchor.list && c.line === anchor.line; });
  if (start < 0 || end < 0) return [];
  return rows.slice(Math.min(start, end), Math.max(start, end) + 1).map(choiceOf).filter((c): c is Chosen => c !== null);
}

/**
 * Before a focused row leaves (ticked off or deleted), hands the keyboard to the row after it, or the one before at the end.
 * Rows are keyed by their line, so the save can remount the rows below: once `saved` settles, the same task gets it back.
 */
function stepAway(from: HTMLElement | null, saved: () => Promise<unknown>) {
  if (!from || !from.contains(document.activeElement)) return saved();
  const page = from.closest('.tasks-main');
  const leaving = from.closest('li.task') ?? from;
  // Its subtasks leave with it, so the next row is the first one outside it.
  const rows = page ? [...page.querySelectorAll<HTMLElement>('.task-line[tabindex]')] : [];
  const at = rows.indexOf(from);
  const to = rows.slice(at + 1).find((r) => !leaving.contains(r)) ?? rows.slice(0, Math.max(at, 0)).reverse().find((r) => !leaving.contains(r))
    ?? addField(page) ?? null;
  to?.focus();
  to?.scrollIntoView({ block: 'nearest' });
  const label = to?.getAttribute('aria-label');
  // After the save's render, which lands a frame after it settles.
  return saved().finally(() => window.requestAnimationFrame(() => {
    if (!page || !label || (document.activeElement && document.activeElement !== document.body)) return;
    ([...page.querySelectorAll<HTMLElement>('.task-line[tabindex]')].find((el) => el.getAttribute('aria-label') === label) ?? (label === 'New task' ? addField(page) : null))?.focus();
  }));
}

/** The smart lists' marks, one line glyph each. Today is a star, as in Things, so it never reads as a second
 * calendar beside Upcoming's. */
function SmartIcon({ id }: { id: SmartView }) {
  const glyph: Record<SmartView, ReactNode> = {
    today: <path d="m10 4.2 1.75 3.6 3.95.55-2.87 2.77.7 3.93L10 13.2l-3.53 1.85.7-3.93L4.3 8.35l3.95-.55z" />,
    scheduled: <><rect x="5" y="6" width="10" height="9" rx="1.5" /><path d="M5 9h10M8 11.5h1M11 11.5h1M8 13.5h1" /></>,
    all: <><path d="M5.5 6.5h9M5.5 10h9M5.5 13.5h9" /></>,
    someday: <><rect x="4.5" y="5" width="11" height="3" rx="1" /><path d="M5.5 8v6.5h9V8M8.5 11h3" /></>,
    flagged: <path d="M7 15.5V5.2c2.4-1.3 4 1 6.5-.2v5.6c-2.5 1.2-4.1-1.1-6.5.2" />,
    completed: <path d="M6 10.3 8.8 13 14 7.2" />,
  };
  return <span className="smart-icon" data-view={id} aria-hidden="true"><svg viewBox="0 0 20 20">{glyph[id]}</svg></span>;
}

/** How far a list has got, as a pie in its colour that fills as tasks are ticked off. */
function ListRing({ done, total }: { done: number; total: number }) {
  const round = 2 * Math.PI * 4.5;
  const share = total > 0 ? done / total : 0;
  return (
    <svg className="tasks-ring" data-full={share === 1 || undefined} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" />
      <circle cx="12" cy="12" r="4.5" className="tasks-ring-part" transform="rotate(-90 12 12)" strokeDasharray={`${round * share} ${round}`} />
      <path d="m7.5 12.3 3 3 6-6.5" />
    </svg>
  );
}

/** A list's mark in the sidebar: a small dot in its colour, as Calendar marks its calendars. */
function ListIcon({ name }: { name: string }) {
  return <span className="list-dot" data-color={listColor(name)} aria-hidden="true" />;
}

/** The lists: a search field, the views across every list as tiles, then each list with how many tasks are open. */
/** `changed`: lists the agent's last turn changed. */
export function TasksSidebar({ tasks, pin, changed, pinned, onPin, starts, onStart }: { tasks: TasksState; pin: ReactNode; changed?: ReadonlySet<string>; pinned?: ReadonlySet<string>; onPin?: (name: string) => void; starts?: readonly Start[]; onStart?: (prompt: string) => void }) {
  const [naming, setNaming] = useState(false);
  // The menus' New list opens the same naming field.
  useEffect(() => onCommand('new-list', () => setNaming(true)), []);
  // The page's own Mobius starts fill the message box the same way.
  useEffect(() => { if (onStart) tasks.ask.current = onStart; }, [onStart, tasks.ask]);
  const [name, setName] = useState('');
  const [menu, setMenu] = useState<{ name: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const now = new Date();
  const count = (id: SmartView) => (id === 'completed' ? 0 : smartView(id, tasks.all, now).length);
  const searching = tasks.query.trim() !== '';
  const current = (kind: 'list' | 'smart', id: string) => (!searching && tasks.view.kind === kind && (tasks.view.kind === 'list' ? tasks.view.name : tasks.view.id) === id ? 'page' : undefined);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await tasks.createList(name.trim() || 'List')) { setNaming(false); setName(''); }
  };
  const drop = (list: string) => ({
    onDragOver: (e: DragEvent) => { if (isTaskDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropOn(list); } },
    onDragLeave: () => setDropOn((d) => (d === list ? null : d)),
    onDrop: (e: DragEvent) => {
      setDropOn(null);
      const d = dragged(e);
      const task = d && findTask(tasks, d);
      if (d && task && d.list !== list) { e.preventDefault(); void tasks.move(d.list, task, list); }
    },
  });
  const deletingInfo = tasks.lists.find((l) => l.name === deleting);
  // #tags in the tasks' words (as Notes has them): each one lists its open tasks across every list.
  const tagged = useMemo(() => tasksTagged(tasks.all), [tasks.all]);
  return (
    <AppSidebar label="Lists">
      <SidebarSearch label="Search tasks" value={tasks.query} onChange={tasks.setQuery} />
      <SideNew item="list" onNew={() => setNaming(true)} />
      <nav className="task-lists tasks-nav" aria-label="Lists">
        <SidebarSection title="Smart lists">
          {SMART_VIEWS.map((v) => (
            <SidebarRow key={v.id} icon={<SmartIcon id={v.id} />} label={v.name} count={count(v.id)} current={current('smart', v.id) === 'page'} onSelect={() => tasks.setView({ kind: 'smart', id: v.id })} />
          ))}
        </SidebarSection>
        <SidebarSection title="My lists" action={pin}>
        {naming && (
          <li>
          <form className="notes-name" onSubmit={(e) => void submit(e)}>
            <input autoFocus aria-label="List name" placeholder="List name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(false); }} />
            <button type="submit" className="btn primary">Create</button>
          </form>
          </li>
        )}
          {tasks.lists.map((l) => (
            <li key={l.name} className="list-item" data-drop={dropOn === l.name || undefined} {...drop(l.name)}>
              {renaming === l.name ? (
                <form className="notes-name list-rename" onSubmit={(e) => { e.preventDefault(); const to = new FormData(e.currentTarget).get('name'); void tasks.renameList(l.name, String(to ?? '')).then((ok) => { if (ok) setRenaming(null); }); }}>
                  <input autoFocus name="name" aria-label={`New name for ${l.name}`} defaultValue={l.name} maxLength={80} onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} />
                  <button type="submit" className="btn primary">Rename</button>
                </form>
              ) : (
                <>
                  <button type="button" className="list-row" data-proposed={changed?.has(l.name) || undefined} aria-current={current('list', l.name)} onClick={() => tasks.setView({ kind: 'list', name: l.name })}
                    onContextMenu={(e) => { e.preventDefault(); setMenu({ name: l.name, x: e.clientX, y: e.clientY }); }}>
                    <ListIcon name={l.name} />
                    <span className="list-name">{l.name}</span>
                    <span className="list-count" title={changed?.has(l.name) ? 'Mobius changed this list. Open it to keep or discard the change' : undefined}>{l.open || ''}</span>
                  </button>
                  {onPin && <button type="button" className="list-pin" aria-pressed={pinned?.has(l.name) ?? false} aria-label={pinned?.has(l.name) ? `Unpin ${l.name}` : `Pin ${l.name}`} title={pinned?.has(l.name) ? 'Unpin' : 'Pin to the top'} onClick={() => onPin(l.name)}>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3h6M8 3v6l-3 4h10l-3-4V3M10 13v4" /></svg>
                  </button>}
                  {(
                    <button type="button" className="list-more" aria-label={`More for ${l.name}`} aria-haspopup="menu" aria-expanded={menu?.name === l.name} title="More" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu((m) => (m?.name === l.name ? null : { name: l.name, x: r.left, y: r.bottom + 4 })); }}>
                      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="10" r="1.2" /><circle cx="10" cy="10" r="1.2" /><circle cx="15" cy="10" r="1.2" /></svg>
                    </button>
                  )}
                  {menu?.name === l.name && (
                    <PointMenu x={menu.x} y={menu.y} label={l.name} onClose={() => setMenu((m) => (m?.name === l.name ? null : m))} entries={[
                      // Pieces (docs/design/pieces.md): the list beside whatever app is open, until it is put away.
                      { label: 'Show beside', run: () => showPiece('tasks.list', l.name) },
                      ...(l.name !== DEFAULT_LIST_NAME ? [
                        { label: 'Rename…', separated: true, run: () => setRenaming(l.name) },
                        { label: 'Delete list…', danger: true, separated: true, run: () => setDeleting(l.name) },
                      ] : []),
                    ]} />
                  )}
                </>
              )}
              {deleting === l.name && deletingInfo && (
                <div className="list-confirm" role="alertdialog" aria-label={`Delete ${l.name}?`}>
                  <p>Delete “{l.name}”{deletingInfo.open + deletingInfo.done > 0 ? ` and its ${deletingInfo.open + deletingInfo.done} ${deletingInfo.open + deletingInfo.done === 1 ? 'task' : 'tasks'}` : ''}?</p>
                  <div className="list-confirm-actions">
                    <button type="button" className="btn" autoFocus onClick={() => setDeleting(null)}>Cancel</button>
                    <button type="button" className="btn danger" onClick={() => { setDeleting(null); void tasks.deleteList(l.name); }}>Delete</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </SidebarSection>
        {tagged.length > 0 && (
          <SidebarSection title="Tags">
            {tagged.map((t) => (
              <SidebarRow key={t.tag} label={`#${t.tag}`} count={t.count} title={t.count === 1 ? '1 open task' : `${t.count} open tasks`}
                current={tagSearched(tasks.query)?.toLowerCase() === t.tag.toLowerCase()} onSelect={() => tasks.setQuery(`#${t.tag}`)} />
            ))}
          </SidebarSection>
        )}
        <FromMobius items={tasks.lists.filter((l) => changed?.has(l.name)).map((l) => ({ key: l.name, name: l.name, current: current('list', l.name) === 'page', onOpen: () => tasks.setView({ kind: 'list', name: l.name }) }))} />
      </nav>
    </AppSidebar>
  );
}

/** When a task is due, as its row says it: "Tomorrow, 09:30" and a repeat mark. `dayShown: false` when a heading names the day. */
function Due({ due, time, repeat, now, dayShown = true, deadline = false }: { due: string; time?: string | null | undefined; repeat?: TaskRepeat | null | undefined; now: Date; dayShown?: boolean; /** In a row, beside the day it is planned for: say that this one is the deadline ("Due tomorrow"). */ deadline?: boolean }) {
  const { text, tone } = dueLabel(due, now);
  // "Due today", "Due Monday", "Due Dec 9": the relative days read as words in a sentence, names keep their capital.
  const day = deadline && dayShown ? `Due ${/^(Today|Tomorrow|Yesterday)$/.test(text) ? text.toLowerCase() : text}` : dayShown ? text : '';
  const words = [day, time ? timeWords(time, now) : ''].filter(Boolean).join(', ');
  if (!words && !repeat) return null;
  return (
    <span className="task-due" data-tone={words ? tone : undefined}>
      {words}
      {repeat && <span className="task-repeat" data-after={words ? true : undefined} role="img" aria-label={`Repeats ${repeatName(repeat).toLowerCase()}`} title={repeatName(repeat)}><RepeatGlyph /></span>}
    </span>
  );
}

const RepeatGlyph = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 9.5a5.5 5.5 0 0 1 9.6-3.7M15.5 10.5a5.5 5.5 0 0 1-9.6 3.7M14.5 3v3.2h-3.2M5.5 17v-3.2h3.2" /></svg>;

const FlagGlyph = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 16.5V4.5c2.6-1.4 4.6 1.1 7.5-.2v6.4c-2.9 1.3-4.9-1.2-7.5.2" /></svg>;

const HOLD_MS = 1000;
/**
 * Completing a task, as Reminders does: the check fills and the row stays a moment, so a second click takes it back,
 * then the row folds away and the task is marked done. Under Reduce Motion the row only fades.
 */
function useCompleting(commit: () => Promise<unknown> | void) {
  const [on, setOn] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const timer = useRef<number | null>(null);
  const done = useRef(commit);
  done.current = commit;
  const pending = useRef(false);
  const finish = () => {
    if (!pending.current) return;
    pending.current = false;
    // If the row is still shown once saved (a view that keeps completed tasks), show it again.
    void Promise.resolve(done.current()).finally(() => {
      const li = row.current;
      if (!li) return;
      li.getAnimations().forEach((a) => { a.onfinish = null; a.oncancel = null; a.cancel(); });
      li.style.overflow = '';
      setOn(false);
    });
  };
  const leave = () => {
    timer.current = null;
    const li = row.current;
    if (!li || typeof li.animate !== 'function') return finish();
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const frames: Keyframe[] = still
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [{ height: `${li.offsetHeight}px`, minHeight: getComputedStyle(li).minHeight, opacity: 1, transform: 'none' }, { height: '0px', minHeight: '0px', opacity: 0, transform: 'translateX(24px)' }];
    li.style.overflow = 'hidden';
    const a = li.animate(frames, { duration: still ? FADE_MS : GROW_MS, easing: still ? 'linear' : 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
    a.onfinish = finish;
    a.oncancel = finish;
  };
  const toggle = () => {
    if (pending.current) {
      pending.current = false;
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      row.current?.getAnimations().forEach((a) => { a.onfinish = null; a.oncancel = null; a.cancel(); });
      if (row.current) row.current.style.overflow = '';
      setOn(false);
      return;
    }
    pending.current = true;
    setOn(true);
    timer.current = window.setTimeout(leave, HOLD_MS);
  };
  // Leaving the view mid-way still completes the task.
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); finish(); }, []);
  return { on, row, toggle };
}

interface RowProps {
  tasks: TasksState; list: string; task: TaskItem; subtasks?: TaskItem[]; showList: boolean; now: Date; proposed?: boolean;
  /** Dragging rows to reorder: only in a list, only top-level tasks. */
  reorder?: boolean;
  /** The heading above already names the day, so the row need not say it again. */
  hideDue?: boolean;
  /** The view already says when it is planned for (Today, Upcoming, Someday), so the row does not. */
  hideWhen?: boolean;
}

/** A task's note on the line under its words: one line, cut short with an ellipsis, the whole of it in the tooltip. */
function TaskNote({ text }: { text: string }) {
  return <span className="task-note" title={text}>{text}</span>;
}

/** Where a task was made, in its row. */
const FROM = { mail: 'from your mail', note: 'from a note', doc: 'from a document', page: 'from a web page', message: 'from a message', board: 'from a whiteboard', event: 'from an event' } as const;
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The task the keyboard just moved (Ctrl+↑/↓): its row takes focus back once it is drawn in its new place. */
let refocus: { list: string; text: string } | null = null;

function TaskRow({ tasks, list, task, subtasks = [], showList, now, proposed = false, reorder = false, hideDue = false, hideWhen = false }: RowProps) {
  const [editing, setEditing] = useState(false);
  const [words, setWords] = useState(task.text);
  const [dating, setDating] = useState(false);
  const [dropBefore, setDropBefore] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const completing = useCompleting(() => stepAway(line.current, () => tasks.complete(list, task)));
  useEffect(() => { if (editing) field.current?.select(); }, [editing]);
  useEffect(() => { if (refocus?.list === list && refocus.text === task.text) { refocus = null; line.current?.focus(); } }, [list, task.text, task.line]);
  // A save elsewhere in the list (a task moved out, say) can draw this row anew, keyed by its line: if it had the
  // keyboard, the new row takes it, rather than it falling to the page and the next arrow key going nowhere.
  useLayoutEffect(() => {
    const el = line.current;
    return () => {
      if (el && el === document.activeElement) {
        refocus = { list, text: task.text };
        window.setTimeout(() => { if (refocus?.list === list && refocus.text === task.text) refocus = null; }, 1000);
      }
    };
  }, [list, task.text, task.line]);
  const finish = (keep: boolean) => {
    setEditing(false);
    const next = words.trim();
    if (keep && next && next !== task.text) void tasks.change(list, task, { text: next });
    else setWords(task.text);
  };
  const isPicked = tasks.picked?.list === list && tasks.picked.task.line === task.line;
  const chosen = tasks.isChosen(list, task);
  const me = { list, line: task.line, text: task.text };
  // Ctrl/⌘-click adds or takes away one task; Shift-click takes every row from the last one chosen (or the picked one)
  // to this one, as in Things and Finder. A plain click does what it always did, and lets the others go.
  const chooseClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    if (!mod && !e.shiftKey) { if (tasks.chosen.length) tasks.setChosen([]); return; }
    if ((e.target as HTMLElement).closest('.task-check, input, textarea')) return;
    e.preventDefault();
    e.stopPropagation();
    window.getSelection()?.removeAllRanges();
    const start = tasks.chosen.length === 0 && tasks.picked ? [{ list: tasks.picked.list, line: tasks.picked.task.line, text: tasks.picked.task.text }] : [];
    if (mod) { tasks.setChosen(chosen ? tasks.chosen.filter((c) => !(c.list === list && c.line === task.line)) : [...start, ...tasks.chosen, me]); return; }
    const anchor = tasks.chosen[tasks.chosen.length - 1] ?? start[0];
    tasks.setChosen([...start, ...tasks.chosen, ...rowsBetween(e.currentTarget, anchor), me]);
  };
  const tick = () => { if (task.done) void tasks.change(list, task, { done: false }); else completing.toggle(); };
  const details = () => tasks.pick(isPicked ? null : { list, text: task.text });
  const setDue = (due: string | null) => void tasks.change(list, task, { due });
  const setWhen = (when: string | null) => void tasks.change(list, task, { when });
  // Deleted, the row folds away as a ticked one does, its subtasks with it.
  const remove = () => void stepAway(line.current, () => foldWhile(line.current?.closest<HTMLElement>('li.task') ?? null, () => tasks.remove(list, task)));
  // Up or down past the task above or below it in its own list, with its subtasks (as dragging does).
  const shift = (by: 1 | -1) => {
    const tops = nest(tasks.all[list] ?? []).map((n) => n.task);
    const at = tops.findIndex((t) => t.line === task.line);
    if (at < 0 || task.parent != null || (by === -1 && at === 0) || (by === 1 && at === tops.length - 1)) return;
    // The row is drawn again in its new place: the keyboard goes with it (see `refocus`), so the key can be pressed again.
    refocus = { list, text: task.text };
    void tasks.move(list, task, list, by === -1 ? tops[at - 1] : tops[at + 2]);
  };
  // The row's own keys, as in Reminders: arrows between tasks, Space ticks, Enter renames, ⌘I details, Delete deletes.
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const mod = e.metaKey || e.ctrlKey;
    // Shift+arrows choose as they go: this task and the next.
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !mod && e.shiftKey) {
      e.preventDefault();
      const next = stepRow(e.currentTarget, e.key === 'ArrowDown' ? 1 : -1);
      const theirs = next ? choiceOf(next) : null;
      tasks.setChosen([...tasks.chosen, me, ...(theirs ? [theirs] : [])]);
    }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !mod) { e.preventDefault(); stepRow(e.currentTarget, e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === ' ') { e.preventDefault(); tick(); }
    else if (e.key === 'Enter') { e.preventDefault(); setWords(task.text); setEditing(true); }
    else if (mod && e.key.toLowerCase() === 'i') { e.preventDefault(); details(); }
    // When and Deadline, as Things has them: ⌘T today, ⌘R anytime (no day), ⌘O Someday, ⌘⇧D the deadline; ⌘↑ and ⌘↓ move it.
    else if (mod && !e.shiftKey && e.key.toLowerCase() === 't') { e.preventDefault(); setWhen(days[0]!.day); }
    else if (mod && !e.shiftKey && e.key.toLowerCase() === 'r') { e.preventDefault(); setWhen(null); }
    else if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); setWhen(SOMEDAY); }
    else if (mod && e.shiftKey && e.key.toLowerCase() === 'd') { e.preventDefault(); setDating(true); }
    else if (mod && reorder && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); shift(e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Delete' || (e.key === 'Backspace' && mod)) { e.preventDefault(); remove(); }
    else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left + 40, y: r.bottom - 4 }); }
  };
  const days = quickDays(now);
  const plan = planDay(task);
  const others = tasks.lists.filter((l) => l.name !== list);
  const menuItems = [
    { label: task.done ? 'Mark not done' : 'Mark done', keys: 'Space', run: tick },
    { label: 'Rename', keys: 'Enter', run: () => { setWords(task.text); setEditing(true); } },
    { label: isPicked ? 'Hide details' : 'Show details', keys: `${MOD}I`, run: details },
    ...days.map((q, i) => ({ label: `Do ${q.label.toLowerCase()}`, separated: i === 0, keys: i === 0 ? `${MOD}T` : undefined, disabled: plan === q.day, run: () => setWhen(q.day) })),
    { label: 'Someday', keys: `${MOD}O`, disabled: task.when === SOMEDAY, run: () => setWhen(SOMEDAY) },
    ...(task.when ? [{ label: 'Anytime', keys: `${MOD}R`, run: () => setWhen(null) }] : []),
    ...days.map((q, i) => ({ label: `Deadline ${q.label.toLowerCase()}`, separated: i === 0, disabled: task.due === q.day, run: () => setDue(q.day) })),
    ...(task.due ? [{ label: 'No deadline', run: () => setDue(null) }] : []),
    ...(task.done || !window.mobius.calendar ? [] : [{ label: 'Set aside time…', separated: true, run: () => tasks.setAside.current?.(list, task) }]),
    { label: task.flagged ? 'Unflag' : 'Flag', separated: true, run: () => void tasks.change(list, task, { flagged: !task.flagged }) },
    // In Details, where the tasks to choose from are.
    ...(!task.done && canWaitFor(task, tasks.all[list] ?? []).length > 0 ? [{ label: 'Wait for another task…', run: () => { tasks.pick({ list, text: task.text }); window.setTimeout(() => document.querySelector<HTMLElement>('.inspector-waits [role="combobox"]')?.focus(), 80); } }] : []),
    ...others.map((l, i) => ({ label: `Move to ${l.name}`, separated: i === 0, run: () => void tasks.move(list, task, l.name) })),
    // Shell: Assign to Mobius (assign.ts) works on it in the background; the result lands in Home's Inbox.
    ...(task.done ? [] : assignEntries(() => taskAssignment(list, task), () => line.current)),
    // Code: the task's words as a new branch's name, offered in Code's Changes to start.
    ...(task.done || !window.mobius.code ? [] : [{ label: 'Start a branch in Code', run: () => startBranch(task.text) }]),
    { label: 'Delete', danger: true, separated: true, keys: 'Delete', run: remove },
  ];
  const waiting = isWaiting(task) ? task.waiting! : null;
  const note = (task.notes ?? '').split('\n')[0] ?? '';
  const subsDone = subtasks.filter((s) => s.done).length;
  // With no side bar a row says where it is from under its words, and only its day, count and flag at the right.
  const noSide = useNoSide();
  const under = noSide ? upperFirst([showList && list, task.from && task.parent == null && FROM[task.from.kind], note].filter(Boolean).join(', ')) : note;
  return (
    <li ref={completing.row} className="task" data-chosen={chosen || undefined} data-done={task.done || completing.on || undefined} data-task={taskKey(list, task.text)} data-proposed={proposed || undefined} data-picked={isPicked || undefined} data-waiting={waiting ? true : undefined}
      data-color={listColor(list)} data-sub={task.parent != null || undefined} data-drop={dropBefore || undefined}
      draggable={reorder && !editing && !dating}
      onDragStart={(e) => { e.dataTransfer.setData(DRAG, JSON.stringify({ list, line: task.line, text: task.text })); e.dataTransfer.effectAllowed = 'move'; }}
      onDragOver={reorder ? (e) => { if (isTaskDrag(e)) { e.preventDefault(); e.stopPropagation(); setDropBefore(true); } } : undefined}
      onDragLeave={() => setDropBefore(false)}
      onDrop={reorder ? (e) => {
        setDropBefore(false);
        const d = dragged(e);
        const moving = d && findTask(tasks, d);
        if (d && moving) { e.preventDefault(); e.stopPropagation(); void tasks.move(d.list, moving, list, task); }
      } : undefined}>
      <div ref={line} className="task-line" tabIndex={-1} aria-label={task.text} aria-selected={chosen || undefined} data-menu={menu ? true : undefined} data-tip-above={proposed || undefined} onKeyDown={onKey}
        data-choose={JSON.stringify({ list, line: task.line, text: task.text })} onClickCapture={chooseClick}
        onMouseDown={(e) => { if (e.target === e.currentTarget) e.currentTarget.focus(); }}
        onContextMenu={(e) => { if ((e.target as HTMLElement).closest('input, textarea')) return; e.preventDefault(); e.currentTarget.focus(); setMenu({ x: e.clientX, y: e.clientY }); }}>
        <button type="button" role="checkbox" aria-checked={task.done || completing.on} aria-label={task.text} className="task-check"
          onClick={tick}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.5 7 11l5-6" /></svg>
        </button>
        <div className="task-body">
          {editing ? (
            <input ref={field} className="task-edit" aria-label={`Edit ${task.text}`} value={words} maxLength={500} onChange={(e) => setWords(e.target.value)} onBlur={() => finish(true)} onKeyDown={(e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); }} />
          ) : (
            <button type="button" className="task-text" title="Click to change" onClick={() => { setWords(task.text); setEditing(true); }}>{withTags(task.text).map((part, i) => (part.tag ? <span key={i} className="task-tag">{part.text}</span> : part.text))}</button>
          )}
          {under && <TaskNote text={under} />}
        </div>
        {/* The trailing edge, as in Linear: the subtask count, the list (in views across lists), the flag, then the
            due date in tabular figures, grey unless overdue. */}
        {((task.due && (!hideDue || task.time || task.repeat)) || task.repeat || (showList && !noSide) || subtasks.length > 0 || task.flagged || waiting || (task.when && !hideWhen)) && (
          <span className="task-meta">
            {waiting && <span className="task-waits" title={`Waits for ${waiting.join(', ')}`}>{waitsWords(waiting)}</span>}
            {subtasks.length > 0 && <span className="task-subcount" title={`${subsDone} of ${subtasks.length} subtasks done`}>{subsDone}/{subtasks.length}</span>}
            {showList && !noSide && <span className="task-list"><span className="list-dot" data-color={listColor(list)} aria-hidden="true" />{list}</span>}
            {task.flagged && <span className="task-flagged" role="img" aria-label="Flagged" title="Flagged"><FlagGlyph /></span>}
            {task.when && !hideWhen && <span className="task-plan" title={task.when === SOMEDAY ? 'Put off to Someday' : `Planned for ${whenLabel(task.when, now)}`}>{whenLabel(task.when, now)}</span>}
            {task.due ? <Due due={task.due} time={task.time} repeat={task.repeat} now={now} dayShown={!hideDue} deadline={!noSide || task.due >= isoDay(now)} /> : task.repeat && <Due due="" repeat={task.repeat} now={now} dayShown={false} />}
          </span>
        )}
        <span className="task-tools">
          {dating ? (
            <input type="date" className="task-date" aria-label={`Deadline for ${task.text}`} autoFocus defaultValue={task.due ?? ''}
              onChange={(e) => { setDating(false); void tasks.change(list, task, { due: e.target.value || null }); }} onBlur={() => setDating(false)} onKeyDown={(e) => { if (e.key === 'Escape') setDating(false); }} />
          ) : (
            <button type="button" className="strip-btn task-tool-date" aria-label={`Set a deadline for ${task.text}`} title={task.due ? `Change the deadline (${DEADLINE_KEYS})` : `Deadline (${DEADLINE_KEYS})`} onClick={() => setDating(true)}>
              {/* Dated, the button is the date itself, where the date was, so the row's edge does not grow on hover. */}
              {task.due && !hideDue ? <Due due={task.due} time={task.time} now={now} /> : <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="4.5" width="13" height="12" rx="1.5" /><path d="M3.5 8h13M7 3v3M13 3v3" /></svg>}
            </button>
          )}
          <button type="button" className="strip-btn" aria-pressed={task.flagged ?? false} aria-label={task.flagged ? `Unflag ${task.text}` : `Flag ${task.text}`} title={task.flagged ? 'Unflag' : 'Flag'} onClick={() => void tasks.change(list, task, { flagged: !task.flagged })}>
            <FlagGlyph />
          </button>
          <button type="button" className="strip-btn task-info" aria-pressed={isPicked} aria-label={`Details for ${task.text}`} title={`Details (${MOD}I)`} onClick={details}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="M10 9v5M10 6.4v.2" /></svg>
          </button>
        </span>
        {menu && <PointMenu x={menu.x} y={menu.y} label={task.text} entries={menuItems} onClose={(elsewhere) => { setMenu(null); if (!elsewhere) line.current?.focus(); }} />}
      </div>
      {subtasks.length > 0 && (
        <ul className="task-items task-subtasks" role="list" aria-label={`Subtasks of ${task.text}`}>
          {subtasks.map((s) => <TaskRow key={`${s.line}:${s.text}`} tasks={tasks} list={list} task={s} showList={false} now={now} />)}
        </ul>
      )}
    </li>
  );
}

/**
 * What Mobius's last turn did to a list, while it waits to be kept: the tasks it added (dashed until kept), and the
 * review bar's answers. Discard puts the list back as it was before that turn.
 */
function useListReview(conversation: string | null, list: string | null) {
  // The tasks the list had before the turn; null until read. A list the turn made had none.
  const [before, setBefore] = useState<ReadonlySet<string> | null>(null);
  const [turn, setTurn] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Read again as the running turn changes the list, so a later turn never reads the earlier one's before.
  const [asked, setAsked] = useState(0);
  useTurnFileChanged(conversation, list ? `tasks/${list}.md` : null, () => setAsked((n) => n + 1));
  useEffect(() => {
    setProblem(null);
    if (!conversation || !list) { setBefore(null); setTurn(null); return undefined; }
    let live = true;
    void (async () => {
      const last = await window.mobius.changes?.lastTurn(conversation).catch(() => null);
      const before = await window.mobius.changes?.before(conversation, `tasks/${list}.md`).catch(() => null);
      if (!live) return;
      setTurn(last && 'checkpoint' in last ? turnId(conversation, last.checkpoint) : null);
      setBefore(before && before.ok ? tasksIn(before.text ?? '') : null);
    })();
    return () => { live = false; };
  }, [conversation, list, asked]);
  return {
    /** A task Mobius added in that turn. */
    isNew: (text: string) => before !== null && !before.has(text),
    problem,
    keep: () => { if (turn) keepTurn(turn, 'tasks'); },
    discard: async () => {
      if (!conversation || !list) return null;
      const result = await window.mobius.changes.undoFile(conversation, `tasks/${list}.md`).catch(() => ({ ok: false as const, error: 'That could not be put back.' }));
      if (!result.ok) { setProblem(result.error); return result.error; }
      if (turn) keepTurn(turn, 'tasks');
      return null;
    },
  };
}

/** A due "YYYY-MM-DD" as a day, and "HH:MM" to and from minutes, for the shared date and time fields. */
const dayOf = (due: string): Date => { const [y, m, d] = due.split('-').map(Number); return new Date(y!, m! - 1, d!); };
const minutesOf = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
const clockOf = (minutes: number): string => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Quick days for a due date: today, tomorrow, the next Monday. */
function quickDays(now: Date): { label: string; day: string }[] {
  const plus = (n: number) => isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
  return [{ label: 'Today', day: plus(0) }, { label: 'Tomorrow', day: plus(1) }, { label: 'Next week', day: plus(((8 - now.getDay()) % 7) || 7) }];
}

/** A task's details beside the list: words, notes, when, the flag, which list, its subtasks, and Mobius's starts. */
function TaskInspector({ tasks, list, task, onAsk, onOpen }: { onOpen?: ((target: HubTarget) => void) | undefined; tasks: TasksState; list: string; task: TaskItem; onAsk?: ((prompt: string) => void) | undefined }) {
  const now = new Date();
  // The one-row bar has the picked task's day, flag, list and Delete, so they are not here a second time. With no side
  // bar they are here, beside the task, and not in the bar.
  const one = useOneBar(), noSide = useNoSide(), inBar = one && !noSide;
  const [title, setTitle] = useState(task.text);
  const [notes, setNotes] = useState(task.notes ?? '');
  const [sub, setSub] = useState('');
  const [customRepeat, setCustomRepeat] = useState(false);
  useEffect(() => { setTitle(task.text); }, [task.text]);
  useEffect(() => { setNotes(task.notes ?? ''); }, [task.notes, task.line]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as HTMLElement).closest('input, textarea, .ui-popover, .ui-menu')) tasks.pick(null); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [tasks]);
  const subtasks = (tasks.all[list] ?? []).filter((t) => t.parent === task.line);
  const parent = task.parent != null ? (tasks.all[list] ?? []).find((t) => t.line === task.parent) : undefined;
  const keepTitle = () => { const next = title.trim(); if (next && next !== task.text) void tasks.change(list, task, { text: next }); else setTitle(task.text); };
  const keepNotes = () => { if (notes !== (task.notes ?? '')) void tasks.change(list, task, { notes }); };
  const addSub = async (e: FormEvent) => {
    e.preventDefault();
    const words = sub.trim();
    if (words && await tasks.add(list, words, null, { under: { line: task.line, expect: task.text } })) setSub('');
  };
  const ask = (prompt: string) => onAsk?.(prompt);
  // The tasks it comes after that are still in the list, done or not, and those it could wait for as well.
  const here = tasks.all[list] ?? [];
  const after = (task.after ?? []).flatMap((words) => here.find((t) => t.text === words && !t.done) ?? here.find((t) => t.text === words) ?? []);
  const could = task.done ? [] : canWaitFor(task, here);
  const setAfter = (next: string[]) => void tasks.change(list, task, { after: next });
  return (
    <aside className="task-inspector" aria-label="Details" data-color={listColor(list)}>
      <header className="task-inspector-head">
        <span className="task-inspector-where">{parent ? `${list} · under “${parent.text}”` : list}</span>
      </header>
      <textarea className="task-inspector-title" aria-label="Task" rows={2} value={title} maxLength={500} onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))} onBlur={keepTitle} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
      <textarea className="task-inspector-notes" aria-label="Notes" placeholder="Add notes" rows={2} value={notes} maxLength={4000} onChange={(e) => setNotes(e.target.value)} onBlur={keepNotes} />
      {task.from && (
        <section className="inspector-from" aria-label="From">
          <FromRow from={task.from} onOpen={onOpen} />
          <button type="button" className="strip-btn" aria-label="Forget where it came from" title="Forget where it came from" onClick={() => void tasks.change(list, task, { from: null })}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg></button>
        </section>
      )}
      <section className="inspector-group" aria-label="When">
        {/* When it is planned for, as Things has it, apart from its deadline: a day, or Someday. */}
        <div className="inspector-row">
          <span className="inspector-label">When</span>
          {task.when === SOMEDAY
            ? <span className="inspector-someday">Someday</span>
            : <span className="inspector-date"><DateField label="When" hideLabel placeholder="Anytime" value={task.when ? dayOf(task.when) : null}
                onChange={(day) => void tasks.change(list, task, { when: day ? isoDay(day) : null })} /></span>}
        </div>
        {!inBar && <div className="inspector-chips" role="group" aria-label="When">
            {quickDays(now).map((q) => <button key={q.label} type="button" className="chip" aria-pressed={task.when === q.day} onClick={() => void tasks.change(list, task, { when: q.day })}>{q.label}</button>)}
            <button type="button" className="chip" aria-pressed={task.when === SOMEDAY} onClick={() => void tasks.change(list, task, { when: SOMEDAY })}>Someday</button>
            <button type="button" className="chip" aria-pressed={!task.when} onClick={() => void tasks.change(list, task, { when: null })}>Anytime</button>
          </div>}
        <div className="inspector-row">
          <span className="inspector-label">Deadline</span>
          {/* The shared date field: words, a month and quick picks; typing "fri 3pm" sets the time too. */}
          <span className="inspector-date" data-tone={task.due ? dueLabel(task.due, now).tone : undefined}>
            <DateField label="Deadline" hideLabel placeholder="None" value={task.due ? dayOf(task.due) : null}
              onChange={(day, time) => void tasks.change(list, task, day ? { due: isoDay(day), ...(time !== null ? { time: clockOf(time) } : {}) } : { due: null, time: null })} />
          </span>
        </div>
        {task.due && (
          <div className="inspector-row">
            <span className="inspector-label">Time</span>
            <span className="inspector-time">
              <TimeField label="Time" hideLabel placeholder="None" value={task.time ? minutesOf(task.time) : null} onChange={(m) => void tasks.change(list, task, { time: m === null ? null : clockOf(m) })} />
              {task.time && <button type="button" className="strip-btn" aria-label="Clear the time" title="Clear the time" onClick={() => void tasks.change(list, task, { time: null })}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg></button>}
            </span>
          </div>
        )}
        <div className="inspector-row">
          <span className="inspector-label"><span className="task-repeat"><RepeatGlyph /></span>Repeat</span>
          <Select label="Repeat" hideLabel value={task.repeat ?? ''} onChange={(v) => { if (v === CUSTOM) setCustomRepeat(true); else void tasks.change(list, task, { repeat: (v || null) as TaskRepeat | null }); }}
            choices={[{ value: '', label: 'Never' }, ...REPEATS.map((r) => ({ value: r.id as string, label: r.name })),
              ...(task.repeat && !REPEATS.some((r) => r.id === task.repeat) ? [{ value: task.repeat, label: repeatName(task.repeat) }] : []),
              { value: CUSTOM, label: 'Custom…' }]} />
        </div>
        {customRepeat && <TaskRepeatDialog open repeat={task.repeat} onClose={() => setCustomRepeat(false)} onSet={(r) => void tasks.change(list, task, { repeat: r })} />}
        {task.repeat && <p className="inspector-hint">{!task.due && planDay(task) ? 'Ticking it off moves When to its next day.' : 'Ticking it off moves it to its next day.'}</p>}
        {!inBar && task.due && <div className="inspector-chips"><button type="button" className="chip" onClick={() => void tasks.change(list, task, { due: null })}>No deadline</button></div>}
      </section>
      {(after.length > 0 || could.length > 0) && (
        <section className="inspector-group inspector-waits" aria-label="Waits for">
          {could.length > 0 ? (
            <div className="inspector-row">
              <span className="inspector-label">Waits for</span>
              <Select label="Waits for" hideLabel value="" onChange={(words) => { if (words) setAfter([...after.map((t) => t.text), words]); }}
                choices={[{ value: '', label: after.length > 0 ? 'Add another' : 'Nothing' }, ...[...new Set(could.map((t) => t.text))].map((words) => ({ value: words, label: words }))]} />
            </div>
          ) : <h3 className="inspector-heading">Waits for</h3>}
          {after.length > 0 && (
            <ul className="inspector-subtasks" role="list" aria-label="Tasks it waits for">
              {after.map((t) => (
                <li key={t.text} data-done={t.done || undefined}>
                  <span className="inspector-wait" title={t.text}>{t.text}</span>
                  {t.done && <span className="inspector-wait-done">Done</span>}
                  <button type="button" className="strip-btn" aria-label={`Don't wait for ${t.text}`} title="Don't wait for it" onClick={() => setAfter(after.filter((o) => o !== t).map((o) => o.text))}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg></button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {!inBar && <section className="inspector-group">
        <div className="inspector-row inspector-switch">
          <span className="inspector-label"><span className="task-flagged"><FlagGlyph /></span>Flagged</span>
          <Switch label="Flagged" hideLabel checked={task.flagged ?? false} onChange={(on) => void tasks.change(list, task, { flagged: on })} />
        </div>
        <div className="inspector-row">
          <span className="inspector-label">List</span>
          <Select label="List" hideLabel value={list} onChange={(to) => void tasks.move(list, task, to)} choices={tasks.lists.map((l) => ({ value: l.name, label: l.name }))} />
        </div>
      </section>}
      {task.parent == null && (
        <section className="inspector-group" aria-label="Subtasks">
          <h3 className="inspector-heading">Subtasks</h3>
          {subtasks.length > 0 && (
            <ul className="inspector-subtasks" role="list">
              {subtasks.map((s) => (
                <li key={s.line} data-done={s.done || undefined}>
                  <button type="button" role="checkbox" aria-checked={s.done} aria-label={s.text} className="task-check" onClick={() => void tasks.change(list, s, { done: !s.done })}>
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.5 7 11l5-6" /></svg>
                  </button>
                  <span>{s.text}</span>
                </li>
              ))}
            </ul>
          )}
          <form className="inspector-add" onSubmit={(e) => void addSub(e)}>
            <svg className="task-plus" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>
            <input aria-label="New subtask" placeholder="Add a subtask" value={sub} maxLength={500} onChange={(e) => setSub(e.target.value)} />
          </form>
        </section>
      )}
      {onAsk && (
        <section className="inspector-group inspector-mobius" aria-label="Start with Mobius">
          <button type="button" className="side-start" onClick={() => ask(`Break “${task.text}” (in my ${list} list) into a few subtasks I can tick off.`)}>Break it into steps</button>
          <button type="button" className="side-start" onClick={() => ask(`Help me get “${task.text}” done${task.due ? ` by ${task.due}` : ''}: what do I need, and what should I do first?`)}>Help me do it</button>
        </section>
      )}
      {!inBar && <footer className="task-inspector-foot">
        {noSide && <button type="button" className="btn" onClick={() => { if (!task.done) tasks.pick(null); void (task.done ? tasks.change(list, task, { done: false }) : tasks.complete(list, task)); }}>{task.done ? 'Mark not done' : 'Mark done'}</button>}
        <button type="button" className="btn danger" onClick={() => void tasks.remove(list, task)}>Delete task</button>
      </footer>}
    </aside>
  );
}

/** The open list or view: a field to add to it at the top, the open tasks, and the completed ones folded away. */
const SORT_KEY = 'mobius.tasks.sort';
const FILTER_KEY = 'mobius.tasks.filter';
const AS_KEY = 'mobius.tasks.as';
function remembered<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try { const v = window.localStorage.getItem(key); if (v && (allowed as readonly string[]).includes(v)) return v as T; } catch { /* Nothing kept. */ }
  return fallback;
}

export function TasksPage({ tasks, focusToken = 0, review = null, working = false, onAsk, onOpen, listPanels = [], goal, milestones }: { /** The milestones of the space a list belongs to, for its timeline. */ milestones?: (list: string) => readonly ProjectMilestone[]; /** Opens what a task was made from. */ onOpen?: (target: HubTarget) => void; /** The goal of the space a list belongs to, shown at the list's head (tasks-goal.tsx); nothing for a list that is no space's. */ goal?: (list: string, done: number, total: number) => ReactNode; tasks: TasksState; focusToken?: number; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[]; /** Mobius's last turn changed the open list, and it waits to be kept. */ review?: { conversation: string } | null; /** Mobius's turn is still running: its changes are marked as they come, and Keep waits for the end. */ working?: boolean; onAsk?: (prompt: string) => void }) {
  const one = useOneBar(), noSide = useNoSide();
  const [showDone, setShowDone] = useState(false);
  const [dropEnd, setDropEnd] = useState(false);
  // The tool row's Sort and Filter, kept on this device.
  const [sort, setSort] = useState<TaskSort>(() => remembered(SORT_KEY, TASK_SORTS.map((x) => x.id), 'manual'));
  const [filter, setFilter] = useState<TaskFilter>(() => remembered(FILTER_KEY, TASK_FILTERS.map((x) => x.id), 'all'));
  const [as, setAs] = useState<ListAs>(() => remembered(AS_KEY, ['list', 'timeline'], 'list'));
  const choose = <T extends string>(key: string, set: (v: T) => void) => (v: T) => { set(v); try { window.localStorage.setItem(key, v); } catch { /* Not kept. */ } };
  // New task (N, or the tool row's +): the add row takes the keys.
  const [newToken, setNewToken] = useState(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // With no side bar Ctrl+N is for a task as well: the field is all there is to press.
      const make = noSide && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'n' && !e.defaultPrevented;
      if (make) { e.preventDefault(); setNewToken((n) => n + 1); return; }
      if (e.key !== 'n' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      setNewToken((n) => n + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [noSide]);
  const view = tasks.view;
  const query = tasks.query.trim();
  // Today with no side bar is the day itself: tasks between the events, what comes next beside them, what is done last.
  const day = noSide && !query && view.kind === 'smart' && view.id === 'today';
  useMinute(day);
  const now = new Date();
  const { events, calendars } = useEventsToday(day, isoDay(now));
  // The timeline has no field to add a task until one is asked for (N, or the bar's +).
  const [quiet, setQuiet] = useState(focusToken);
  const asked = focusToken + newToken;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only on arriving: a later ask is what shows the field.
  useEffect(() => { setQuiet(asked); }, [as, view]);
  const main = useRef<HTMLDivElement>(null);
  useArrivals(main, `${JSON.stringify(view)} ${query}`, tasks.made, 'row', (root, key) => [...root.querySelectorAll<HTMLElement>('.task')].find((el) => el.dataset.task === key) ?? null);
  // Undo, from the menus or Ctrl+Z outside a text field, puts back the task just deleted or ticked off.
  useEffect(() => onCommand('undo', () => void tasks.undoLast()), [tasks]);
  useEffect(() => {
    if (!tasks.deleted && !tasks.finished && !tasks.moved) return undefined;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.defaultPrevented || e.key.toLowerCase() !== 'z') return;
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      void tasks.undoLast();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tasks]);
  useEffect(() => { setShowDone(false); }, [view]);
  // Esc lets the chosen tasks go (outside a field or a menu).
  const anyChosen = tasks.chosen.length > 0;
  const { setChosen } = tasks;
  useEffect(() => {
    if (!anyChosen) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as HTMLElement | null)?.closest('input, textarea, [role="menu"], [role="dialog"]')) setChosen([]); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [anyChosen, setChosen]);
  const ask = onAsk ?? tasks.ask.current ?? undefined;
  // A task typed in Today is due today; anything typed outside a list lands in the Inbox.
  const target = view.kind === 'list' ? view.name : DEFAULT_LIST_NAME;
  // A group's + (a list in Anytime, a day in Upcoming): the box above adds there until the view changes.
  const [addTo, setAddTo] = useState<{ list?: string; when?: string; heading?: TaskAt; label: string; token: number } | null>(null);
  useEffect(() => { setAddTo(null); }, [view]);
  const addHere = (to: { list?: string; when?: string; heading?: TaskAt; label: string }) => setAddTo((cur) => ({ ...to, token: (cur?.token ?? 0) + 1 }));
  // Headings in a list (Things): a new one is named in a field at the end of the list; one is renamed in place.
  const [naming, setNaming] = useState(false);
  const [renamingHeading, setRenamingHeading] = useState<number | null>(null);
  const [headingMenu, setHeadingMenu] = useState<{ line: number; x: number; y: number } | null>(null);
  const [dropOnHeading, setDropOnHeading] = useState<number | null>(null);
  useEffect(() => { setNaming(false); setRenamingHeading(null); }, [view]);
  const groupAdd = (to: { list?: string; when?: string; heading?: TaskAt; label: string }) => (
    <button type="button" className="tasks-group-add" aria-label={`Add a task ${to.label}`} title={`Add a task ${to.label}`} onClick={() => addHere(to)}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg>
    </button>
  );
  const proposal = useListReview(review?.conversation ?? null, review && view.kind === 'list' ? view.name : null);
  const picked = tasks.picked;

  // Today, Upcoming and Someday say when each is planned for, so their rows do not.
  const hideWhen = view.kind === 'smart' && (view.id === 'today' || view.id === 'scheduled' || view.id === 'someday');
  const row = ({ list, task }: Located, opts: { showList: boolean; reorder?: boolean; subtasks?: TaskItem[]; hideDue?: boolean }) => (
    <TaskRow key={`${list}:${task.line}:${task.text}`} tasks={tasks} list={list} task={task} showList={opts.showList} now={now} reorder={opts.reorder ?? false} subtasks={opts.subtasks ?? []} hideDue={opts.hideDue ?? false} hideWhen={hideWhen}
      proposed={review !== null && view.kind === 'list' && proposal.isNew(task.text)} />
  );

  // In a view across lists, a subtask whose task is there too sits under it.
  const withSubtasks = (rows: Located[]) => rows
    .filter((r) => r.task.parent == null || !rows.some((p) => p.list === r.list && p.task.line === r.task.parent))
    .map((at) => ({ at, subtasks: rows.filter((r) => r.list === at.list && r.task.parent === at.task.line).map((r) => r.task) }));

  const timeline = view.kind === 'list' && !query && as === 'timeline';
  let body: ReactNode;
  let changeShown = false;
  /** How many are left today, beside the page's name. */
  let left = 0;
  let empty = '';
  if (query) {
    // A tag (from Tags) lists its open tasks, as its count says; a search in words finds done ones too.
    const found = searchTasks(query, tasks.all).filter((r) => !tagSearched(query) || !r.task.done);
    // In the lists' own order (reads land in any order).
    const order = tasks.lists.map((l) => l.name);
    body = byList(found).sort((a, b) => order.indexOf(a.list) - order.indexOf(b.list)).map((g) => (
      <section key={g.list} className="tasks-group" data-color={listColor(g.list)} aria-label={g.list}>
        <h2 className="tasks-group-head"><span className="list-dot" data-color={listColor(g.list)} aria-hidden="true" />{g.list}<span className="tasks-group-count">{g.rows.length}</span></h2>
        <ul className="task-items" role="list" aria-label="To do">{g.rows.map((r) => row(r, { showList: false }))}</ul>
      </section>
    ));
    if (found.length === 0) empty = `Nothing matches “${query}”.`;
  } else if (view.kind === 'list') {
    const list = tasks.all[view.name] ?? [];
    const split = splitDone(nest(list).map((n) => n.task));
    const open = arrange(split.open.map((task) => ({ task })), sort, filter, now).map((r) => r.task);
    const { done } = split;
    const subsOf = (t: TaskItem) => list.filter((s) => s.parent === t.line && s !== t);
    // The changed tasks keep their dashed edge where they are; the floating bar under the last of them holds the
    // answers, as under a change anywhere in the panel look.
    const changed = review ? open.filter((task) => proposal.isNew(task.text)) : [];
    const lastNew = changed[changed.length - 1];
    changeShown = lastNew !== undefined && !timeline;
    const listName = view.name;
    const heads = tasks.headings[listName] ?? [];
    const rowsOf = (items: TaskItem[]) => items.map((task) => [
      row({ list: listName, task }, { showList: false, reorder: sort === 'manual' && filter === 'all', subtasks: subsOf(task) }),
      task === lastNew && review && !working && (
        <li key="mobius-change" className="task-change">
          <ChangeBar floating who={changed.length > 1 ? `Mobius changed ${changed.length} tasks` : 'Mobius changed this'} why={<WhyThis conversation={review.conversation} />}
            onKeep={proposal.keep} onDiscard={proposal.discard} problem={proposal.problem}
            discardTitle="Put this list back as it was before that turn" keepTitle="Keep what Mobius changed in that turn" />
        </li>
      ),
    ]);
    const dropInto = (h: TaskHeading, at: number) => ({
      onDragOver: (e: DragEvent) => { if (isTaskDrag(e)) { e.preventDefault(); setDropOnHeading(at); } },
      onDragLeave: () => setDropOnHeading((d) => (d === at ? null : d)),
      onDrop: (e: DragEvent) => {
        setDropOnHeading(null);
        const d = dragged(e);
        const t = d && findTask(tasks, d);
        if (d && t && d.list === listName) { e.preventDefault(); void tasks.moveInto(listName, t, h); }
      },
    });
    const nameHeading = naming && (
      <form className="task-heading-name" onSubmit={(e) => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name') ?? '').trim(); setNaming(false); if (name) void tasks.addHeading(listName, name); }}>
        <input autoFocus name="name" data-bare aria-label="Heading name" placeholder="Heading name" maxLength={120}
          onBlur={(e) => e.currentTarget.form?.requestSubmit()} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(false); }} />
      </form>
    );
    // The timeline takes the same tasks, done ones and subtasks too, by the same Show and Sort.
    const tops = timeline ? arrange(nest(list).map((n) => ({ task: n.task })), sort, filter, now).map((r) => r.task) : [];
    body = timeline ? (
      <TasksTimeline tasks={tasks} list={listName} shown={tops.flatMap((t) => [t, ...subsOf(t)])} headings={filter === 'all' ? heads : heads.filter((h) => tops.some((t) => t.heading === h.line))} milestones={milestones?.(listName) ?? []} now={now} naming={nameHeading} />
    ) : (
      <>
        <ul className="task-items" role="list" aria-label="To do">{rowsOf(open.filter((t) => t.heading == null))}</ul>
        {heads.map((h) => {
          const mine = open.filter((t) => t.heading === h.line);
          return (
            <section key={`${h.line}:${h.text}`} className="tasks-group task-section" aria-label={h.text}>
              {renamingHeading === h.line ? (
                <form className="task-heading-name" onSubmit={(e) => { e.preventDefault(); const to = String(new FormData(e.currentTarget).get('name') ?? '').trim(); if (to && to !== h.text) void tasks.renameHeading(listName, h, to); setRenamingHeading(null); }}>
                  <input autoFocus name="name" data-bare aria-label={`New name for ${h.text}`} defaultValue={h.text} maxLength={120} onFocus={(e) => e.currentTarget.select()}
                    onBlur={(e) => e.currentTarget.form?.requestSubmit()} onKeyDown={(e) => { if (e.key === 'Escape') setRenamingHeading(null); }} />
                </form>
              ) : (
                <h2 className="tasks-group-head task-heading" data-drop={dropOnHeading === h.line || undefined} {...dropInto(h, h.line)}
                  onContextMenu={(e) => { e.preventDefault(); setHeadingMenu({ line: h.line, x: e.clientX, y: e.clientY }); }}>
                  <button type="button" className="task-heading-text" title="Double-click to rename" onDoubleClick={() => setRenamingHeading(h.line)}>{h.text}</button>
                  <span className="tasks-group-count">{mine.length || ''}</span>
                  {groupAdd({ list: listName, heading: { line: h.line, expect: h.text }, label: `under ${h.text}` })}
                  <button type="button" className="tasks-group-add" aria-label={`More for ${h.text}`} aria-haspopup="menu" title="More"
                    onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHeadingMenu({ line: h.line, x: r.left, y: r.bottom + 4 }); }}>
                    <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="10" r="1.2" /><circle cx="10" cy="10" r="1.2" /><circle cx="15" cy="10" r="1.2" /></svg>
                  </button>
                  {headingMenu?.line === h.line && (
                    <PointMenu x={headingMenu.x} y={headingMenu.y} label={h.text} onClose={() => setHeadingMenu(null)} entries={[
                      { label: 'Add a task here', run: () => addHere({ list: listName, heading: { line: h.line, expect: h.text }, label: `under ${h.text}` }) },
                      { label: 'Rename heading', run: () => setRenamingHeading(h.line) },
                      { label: 'Remove heading', separated: true, run: () => void tasks.removeHeading(listName, h) },
                    ]} />
                  )}
                </h2>
              )}
              <ul className="task-items" role="list" aria-label={`To do under ${h.text}`}>{rowsOf(mine)}</ul>
            </section>
          );
        })}
        {nameHeading}
        <div className="task-drop-end" data-drop={dropEnd || undefined}
          onDragOver={(e) => { if (isTaskDrag(e)) { e.preventDefault(); setDropEnd(true); } }} onDragLeave={() => setDropEnd(false)}
          onDrop={(e) => { setDropEnd(false); const d = dragged(e); const t = d && findTask(tasks, d); if (d && t) { e.preventDefault(); void tasks.move(d.list, t, view.name); } }} />
        {done.length > 0 && (
          <div className="tasks-done">
            <div className="tasks-done-head">
              <button type="button" className="notebook-toggle" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
                <svg className="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 3 7.5 6 4.5 9" /></svg>
                <span>{noSide ? `Done ${done.length}` : `Completed · ${done.length}`}</span>
              </button>
              <Menu label="Completed" align="end" entries={[{ label: `Clear ${done.length} completed`, run: () => void tasks.clearDone(view.name) }]}
                trigger={<button type="button" className="strip-btn tasks-done-more" aria-label="More for Completed" title="More"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="10" r="1.2" /><circle cx="10" cy="10" r="1.2" /><circle cx="15" cy="10" r="1.2" /></svg></button>} />
            </div>
            {showDone && (
              <ul className="task-items" role="list" aria-label="Completed">
                {done.map((task) => row({ list: view.name, task }, { showList: false, subtasks: subsOf(task) }))}
              </ul>
            )}
          </div>
        )}
      </>
    );
    if (open.length === 0 && split.open.length > 0) empty = 'No tasks match this filter.';
    else if (open.length === 0 && done.length === 0 && heads.length === 0) empty = 'Type above to add a task, or ask Mobius to plan it with you.';
    else if (open.length === 0 && heads.length === 0) empty = 'All done.';
  } else if (day) {
    const rows = smartView('today', tasks.all, now);
    const shown = withSubtasks(arrange(rows, sort, filter, now));
    const done = withSubtasks(doneToday(tasks.all, now));
    const today = isoDay(now);
    left = withSubtasks(rows).length;
    const dayRow = ({ at, subtasks }: (typeof shown)[number]) => row(at, { showList: true, subtasks, hideDue: at.task.due === today });
    body = (
      <>
        <TasksToday rows={shown} events={events} calendars={calendars} now={now} row={dayRow} onEvent={onOpen && ((e) => onOpen({ app: 'calendar', date: e.start.slice(0, 10), event: e.id }))} />
        {rows.length === 0 && <p className="tasks-empty">{done.length > 0 ? 'All done for today.' : 'Nothing planned or due today.'}</p>}
        {rows.length > 0 && shown.length === 0 && <p className="tasks-empty">No tasks match this filter.</p>}
        {done.length > 0 && (
          <section className="day-part day-done" aria-label="Done today">
            <h2 className="day-part-name"><button type="button" title="Everything done" onClick={() => tasks.setView({ kind: 'smart', id: 'completed' })}>Done<span> {done.length}</span></button></h2>
            <ul className="task-items" role="list" aria-label="Done today">{done.map(({ at, subtasks }) => row(at, { showList: false, subtasks, hideDue: true }))}</ul>
          </section>
        )}
      </>
    );
  } else {
    const rows = smartView(view.id, tasks.all, now);
    if (view.id === 'all' || view.id === 'someday') {
      body = byList(rows).map((g) => (
        <section key={g.list} className="tasks-group" data-color={listColor(g.list)} aria-label={g.list}>
          <h2 className="tasks-group-head"><span className="list-dot" data-color={listColor(g.list)} aria-hidden="true" /><button type="button" onClick={() => tasks.setView({ kind: 'list', name: g.list })}>{g.list}</button><span className="tasks-group-count">{g.rows.length}</span>{groupAdd({ list: g.list, label: `to ${g.list}` })}</h2>
          <ul className="task-items" role="list" aria-label="To do">{withSubtasks(g.rows).map(({ at, subtasks }) => row(at, { showList: false, subtasks }))}</ul>
        </section>
      ));
    } else if (view.id === 'completed') {
      // The Logbook: what was done, under the day it was done, the latest first.
      body = byDone(rows, now).map((g) => (
        <section key={g.key} className="tasks-group tasks-day" aria-label={g.label}>
          <h2 className="tasks-group-head">{g.label}<span className="tasks-group-count">{g.rows.length}</span></h2>
          <ul className="task-items" role="list" aria-label="Completed">{g.rows.map((r) => row(r, { showList: true }))}</ul>
        </section>
      ));
    } else if (view.id === 'scheduled') {
      // Upcoming: day by day, each task on the day it is planned for, else on its deadline.
      const today = isoDay(now);
      body = byDay(rows, now, (t) => upcomingDay(t, today)).map((g) => (
        <section key={g.key} className="tasks-group tasks-day" aria-label={g.label}>
          <h2 className="tasks-group-head">{g.label}<span className="tasks-group-count">{g.rows.length}</span>{g.exact && groupAdd({ when: g.key, label: `for ${g.label.toLowerCase().startsWith('to') ? g.label.toLowerCase() : g.label}` })}</h2>
          <ul className="task-items" role="list" aria-label="To do">{g.rows.map((r) => row(r, { showList: true, hideDue: g.exact && r.task.due === g.key }))}</ul>
        </section>
      ));
    } else {
      body = <ul className="task-items" role="list" aria-label="To do">{arrange(rows, sort, filter, now).map((r) => row(r, { showList: true }))}</ul>;
    }
    if (rows.length === 0) empty = { today: 'Nothing planned or due today.', scheduled: 'Nothing is planned or due after today.', all: 'No open tasks.', someday: 'Nothing put off to Someday.', flagged: 'No flagged tasks. Flag one to keep it in sight.', completed: 'Nothing is done yet.' }[view.id];
  }

  // Until the lists are first read: placeholder rows, not "nothing here" and not a spinner.
  if (!tasks.loaded) {
    empty = '';
    body = (
      <ul className="task-items tasks-loading" role="list" aria-label="Loading tasks" aria-busy="true">
        {[64, 48, 72, 40].map((w) => <li key={w} className="task-skeleton"><span className="task-skeleton-check" /><span className="task-skeleton-bar" style={{ width: `${w}%` }} /></li>)}
      </ul>
    );
  }
  const title = view.kind === 'list' ? view.name : smartName(view.id);
  // Details (right dock): there while a task is picked. Hiding it puts the task down, so the next one opens it again.
  // With no side bar they stand beside the task instead (`PanelTab`), and hiding them there puts the task down as well.
  const inspector = useInspector();
  const besideOpen = noSide && inspector.open;
  const wasBeside = useRef(false);
  const { pick } = tasks;
  useEffect(() => { if (wasBeside.current && !besideOpen && noSide) pick(null); wasBeside.current = besideOpen; }, [besideOpen, noSide, pick]);
  const panels: readonly PanelSpec[] = picked && !noSide ? [...listPanels, { id: 'details', name: 'Details', dock: 'right', shown: true, onHide: () => tasks.pick(null), render: () => (
    <TaskInspector key={`${picked.list}:${picked.task.text}`} tasks={tasks} list={picked.list} task={picked.task} onAsk={ask} onOpen={onOpen} />
  ) }] : listPanels;
  const adding = {
    tasks, target: addTo?.list ?? target, heading: addTo?.heading, focusToken: focusToken + newToken + (addTo?.token ?? 0),
    defaultWhen: addTo?.when ?? (view.kind === 'smart' ? (view.id === 'today' ? isoDay(now) : view.id === 'someday' ? SOMEDAY : null) : null),
    placeholder: addTo ? `Add a task ${addTo.label}` : noSide ? 'Call the bank tomorrow at 9' : view.kind === 'list' ? `Add to ${view.name}` : view.id === 'today' ? 'Add something for today' : view.id === 'someday' ? 'Add something for someday' : `Add to ${DEFAULT_LIST_NAME}`,
  };
  const filters: MenuEntry[] = TASK_FILTERS.map((f) => ({ label: f.name, checked: filter === f.id, run: () => choose<TaskFilter>(FILTER_KEY, setFilter)(f.id) }));
  const sorts: MenuEntry[] = TASK_SORTS.map((o) => ({ label: o.name, checked: sort === o.id, run: () => choose<TaskSort>(SORT_KEY, setSort)(o.id) }));
  const many = tasks.chosen.length > 0;
  const look: TasksLook = {
    onHeading: view.kind === 'list' && !query ? () => setNaming(true) : null,
    filter: filters, filtered: filter === 'all' ? null : TASK_FILTERS.find((f) => f.id === filter)?.name ?? null,
    as: view.kind === 'list' && !query ? { now: as, set: choose<ListAs>(AS_KEY, setAs) } : null,
    sort: sorts, sorted: sort === 'manual' ? null : TASK_SORTS.find((o) => o.id === sort)?.name ?? null,
  };
  const bar = one ? (
    <TasksBar onAdd={() => setNewToken((n) => n + 1)} look={look} looks={!query && (view.kind === 'list' || view.id === 'today')}
      days={[...quickDays(now), { label: 'Someday', day: SOMEDAY }, { label: 'Anytime', day: null }]}
      lists={tasks.lists.map((l) => l.name).filter((l) => many || l !== picked?.list)}
      picked={many ? {
        count: tasks.chosen.length, many: true, done: false, flagged: false, when: null,
        onDone: () => void tasks.bulk({ change: { done: true } }), onWhen: (when) => void tasks.bulk({ change: { when } }), onFlag: () => void tasks.bulk({ change: { flagged: true } }),
        onMove: (move) => void tasks.bulk({ move }), onDelete: () => void tasks.bulk({ remove: true }), onClear: () => tasks.setChosen([]),
      } : picked ? {
        count: 1, many: false, done: picked.task.done, flagged: picked.task.flagged ?? false, when: picked.task.when ?? null,
        onDone: () => void tasks.change(picked.list, picked.task, { done: !picked.task.done }), onWhen: (when) => void tasks.change(picked.list, picked.task, { when }),
        onFlag: () => void tasks.change(picked.list, picked.task, { flagged: !picked.task.flagged }), onMove: (to) => void tasks.move(picked.list, picked.task, to),
        onDelete: () => void tasks.remove(picked.list, picked.task), onClear: () => tasks.pick(null),
      } : null} />
  ) : (
    <>
      <ToolbarControls label="Tasks">
        <div className="tasks-tools">
          <button type="button" className="strip-btn bar-tool-btn" aria-label="New task" title="New task (N)" onClick={() => setNewToken((n) => n + 1)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 5v10M5 10h10" /></svg><span>Task</span>
          </button>
          {view.kind === 'list' && !query && (
            <button type="button" className="strip-btn bar-tool-btn" aria-label="New heading" title="New heading: a section in this list" onClick={() => setNaming(true)}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 5v10M12 5v10M4 10h8M15 9.5h2.5M16.2 8.3v2.4" /></svg><span>Heading</span>
            </button>
          )}
          <Menu label="Filter" entries={filters}
            trigger={<button type="button" className="strip-btn bar-tool-btn" aria-label="Filter" title={filter === 'all' ? 'Filter' : `Filter: ${TASK_FILTERS.find((f) => f.id === filter)?.name ?? ''}`} aria-pressed={filter !== 'all'}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M6.5 10h7M9 14h2" /></svg><span>{filter === 'all' ? 'Filter' : TASK_FILTERS.find((f) => f.id === filter)?.name ?? 'Filter'}</span></button>} />
          <Menu label="Sort" entries={sorts}
            trigger={<button type="button" className="strip-btn bar-tool-btn" aria-label="Sort" title={sort === 'manual' ? 'Sort' : `Sorted by ${TASK_SORTS.find((o) => o.id === sort)?.name.toLowerCase() ?? ''}`} aria-pressed={sort !== 'manual'}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4v12M4.5 13.5 7 16l2.5-2.5M13 16V4M10.5 6.5 13 4l2.5 2.5" /></svg><span>Sort</span></button>} />
        </div>
      </ToolbarControls>
      <TasksTabs />
      {/* The picked task: when it is due, its flag, done or gone, without going to Details. */}
      {/* Many chosen (Ctrl/⌘- or Shift-click): one thing to all of them. */}
      {tasks.chosen.length > 0 ? (
        <ToolbarControls label="Selection">
          <span className="tasks-chosen-count" role="status">{tasks.chosen.length} chosen</span>
          {barText('Done', 'Tick them all off', () => void tasks.bulk({ change: { done: true } }))}
          {barText('Today', 'Do them today', () => void tasks.bulk({ change: { when: isoDay(new Date()) } }))}
          {barText('Someday', 'Put them off to someday', () => void tasks.bulk({ change: { when: SOMEDAY } }))}
          {barText('Flag', 'Flag them all', () => void tasks.bulk({ change: { flagged: true } }))}
          <Menu label="Move to" entries={tasks.lists.map((l) => ({ label: l.name, run: () => void tasks.bulk({ move: l.name }) }))}
            trigger={<button type="button" className="strip-btn bar-text-btn" title="Move them to another list">Move to…</button>} />
          {barText('Delete', 'Delete them all', () => void tasks.bulk({ remove: true }))}
          <button type="button" className="strip-btn" aria-label="Clear the selection" title="Clear the selection (Esc)" onClick={() => tasks.setChosen([])}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>
          </button>
        </ToolbarControls>
      ) : picked && (
        <ToolbarControls label="Task">
          {quickDays(new Date()).slice(0, 2).map((q) => <Fragment key={q.label}>{barText(q.label, `Do it ${q.label.toLowerCase()}`, () => void tasks.change(picked.list, picked.task, { when: q.day }), picked.task.when === q.day)}</Fragment>)}
          {barText('Someday', 'Put it off to someday', () => void tasks.change(picked.list, picked.task, { when: SOMEDAY }), picked.task.when === SOMEDAY)}
          {barText('Flag', 'Flag the task', () => void tasks.change(picked.list, picked.task, { flagged: !picked.task.flagged }), picked.task.flagged ?? false)}
          {barText('Delete', 'Delete the task', () => void tasks.remove(picked.list, picked.task))}
        </ToolbarControls>
      )}
    </>
  );
  const work = (
    <>
      {/* The list's name leads the page, as in Things, with how many are left beside it (subtasks not counted on their own, as in the top bar). */}
      {(() => {
        const name = !query && (
        <h1 className="tasks-title" data-view={view.kind === 'smart' ? view.id : undefined}>{view.kind === 'list' ? <ListRing done={(tasks.all[view.name] ?? []).filter((t) => t.done).length} total={(tasks.all[view.name] ?? []).length} /> : <SmartIcon id={view.id} />}<span>{title}</span>{view.kind === 'list' && (() => { const left = nest(tasks.all[view.name] ?? []).filter((n) => !n.task.done).length; return <span className="tasks-title-count">{left === 0 ? 'All done' : `${left} to do`}</span>; })()}{day && left > 0 && <span className="tasks-title-count">{left} left</span>}</h1>
        );
        // With no side bar Show and Sort are under the page's name, and stand here only while they are on.
        const over = !noSide || look.filtered !== null || look.sorted !== null;
        if (one && over) return <div className="tasks-head">{name}<TasksOver {...look} onHeading={noSide ? null : look.onHeading} /></div>;
        return one || look.as ? <div className="tasks-head">{name}{look.as && <TasksAs as={look.as} />}</div> : name;
      })()}
      {!query && view.kind === 'list' && goal?.(view.name, (tasks.all[view.name] ?? []).filter((t) => t.done).length, (tasks.all[view.name] ?? []).length)}
      {review && !working && view.kind === 'list' && !changeShown && (
        <div className="note-review" role="status">
          <span className="review-dot" aria-hidden="true" />
          <span className="note-review-text">Mobius changed this list in its last turn.<WhyThis conversation={review.conversation} /></span>
          <ReviewActions onKeep={proposal.keep} onDiscard={proposal.discard} discardTitle="Put this list back as it was before that turn" keepTitle="Keep what Mobius changed in that turn" />
          {proposal.problem && <span className="review-problem" role="alert">{proposal.problem}</span>}
        </div>
      )}
      {query && <p className="tasks-searching">{tagSearched(query) ? `Tagged #${tagSearched(query)}` : `Results for “${query}”`} <button type="button" className="btn" onClick={() => tasks.setQuery('')}>Clear</button></p>}
      {!noSide && !query && !(view.kind === 'smart' && view.id === 'completed') && !(timeline && asked === quiet) && <NewTask {...adding} />}
      {tasks.message && <p className="tasks-message" role="alert">{tasks.message}</p>}
      {body}
      {empty && <p className="tasks-empty">{empty}</p>}
      {/* Nothing in any list yet: a list to start from. */}
      {!query && tasks.loaded && tasks.canStart && Object.values(tasks.all).every((l) => l.length === 0) && (
        <Starts label="Start a list from" starts={TASK_STARTS.map((s) => ({ id: s.id, name: s.name, preview: <PagePreview title={s.name} markdown={s.text} />, run: () => void tasks.startList(s) }))} />
      )}
    </>
  );
  return (
    <PanelLayout app="tasks" panels={panels}>
      {bar}
      <ToolbarUndoFrom canUndo={!!(tasks.deleted || tasks.finished || tasks.moved)} canRedo={false} />
      <section className="tasks-page" aria-label={query ? 'Search results' : title} data-inspecting={picked ? true : undefined} data-desk={noSide || undefined} data-day={day || undefined} data-as={timeline ? 'timeline' : undefined}>
        <div ref={main} className="tasks-main" data-color={view.kind === 'list' && !query ? listColor(view.name) : undefined}>
          {day ? <div className="tasks-day-page"><div className="tasks-day-work">{work}</div><TasksNext tasks={tasks} now={now} /></div> : work}
        </div>
        {noSide && <NewTaskFoot {...adding} onEscape={() => setAddTo(null)} />}
        {noSide && <PanelTab id="details" name="Details" shown beside={picked?.task.text ?? null}>{picked
          ? <TaskInspector key={`${picked.list}:${picked.task.text}`} tasks={tasks} list={picked.list} task={picked.task} onAsk={ask} onOpen={onOpen} />
          : <p className="tasks-empty">Choose a task to see its details.</p>}</PanelTab>}
        {tasks.finished && !tasks.deleted && (
          <UndoToast text={`Completed “${tasks.finished.text}”.${tasks.finished.freed.length === 1 ? ` “${tasks.finished.freed[0]}” can start` : tasks.finished.freed.length > 1 ? ` ${tasks.finished.freed.length} tasks can start` : ''}`.replace(/\.$/, '')} onUndo={() => void tasks.undoComplete()} onDismiss={tasks.dismissFinished} />
        )}
        {tasks.moved && !tasks.deleted && !tasks.finished && (() => {
          const to = tasks.moved.to && daysOf(tasks.moved.to);
          return <UndoToast text={tasks.moved.back.length === 1 ? `Moved “${tasks.moved.back[0]!.text}”${to ? ` to ${to.tooLate ? spanWords(to.planned!, to.planned!) : spanWords(to.start, to.end)}` : ''}` : `Moved ${tasks.moved.back.length} tasks`} onUndo={() => void tasks.undoMoved()} onDismiss={tasks.dismissMoved} />;
        })()}
        {tasks.deleted && (
          <UndoToast text={tasks.deleted.kind === 'tasks' ? `Deleted ${tasks.deleted.count} ${tasks.deleted.count === 1 ? 'task' : 'tasks'}` : `${tasks.deleted.kind === 'list' ? 'Deleted the list' : 'Deleted'} “${tasks.deleted.kind === 'list' ? tasks.deleted.list : tasks.deleted.text}”`} onUndo={() => void tasks.undoDelete()} onDismiss={tasks.dismissDeleted} />
        )}
      </section>
    </PanelLayout>
  );
}

/**
 * The Tasks list piece (docs/design/pieces.md): one list beside any app, with ticking and adding, drawn from the same
 * rows and field as the app. The shell draws its header (the list's name, Open in Tasks, Put away).
 */
export function TasksListPiece({ tasks, list }: { tasks: TasksState; list: string }) {
  const now = new Date();
  const all = tasks.all[list];
  if (!tasks.loaded) return <ul className="notes-loading" aria-hidden="true"><li /><li /></ul>;
  if (all === undefined) return <p className="tasks-empty tasks-piece-gone">There is no list called “{list}” any more.</p>;
  const open = splitDone(nest(all).map((n) => n.task)).open;
  const subsOf = (t: TaskItem) => all.filter((s) => s.parent === t.line && s !== t);
  return (
    <div className="tasks-main tasks-piece">
      <NewTask tasks={tasks} target={list} focusToken={0} defaultWhen={null} placeholder={`Add to ${list}`} />
      {open.length === 0 ? <p className="tasks-empty">All done.</p> : (
        <ul className="task-items" role="list" aria-label={`To do in ${list}`}>
          {open.filter((t) => t.parent == null).map((task) => (
            <TaskRow key={`${list}:${task.line}:${task.text}`} tasks={tasks} list={list} task={task} subtasks={subsOf(task)} showList={false} now={now} />
          ))}
        </ul>
      )}
    </div>
  );
}
