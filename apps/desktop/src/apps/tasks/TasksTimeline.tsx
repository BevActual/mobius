import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { ProjectMilestone, TaskHeading, TaskItem } from '@mobius/shared';
import { daysApart, daysOf, dayPlus, movedBy, pushedBy } from '../../common/time/task-days';
import { DAYS_SEEN, mondayOf, ROW_H, spanWords, timelineRows, timelineSpan, TOP_H, waitLine } from './tasks-timeline';
import { isoDay, isWaiting, waitsWords } from '../../common/time/tasks-view';
import { Button } from '../../ui';
import type { TasksState } from './useTasks';
import './tasks-timeline.css';

type Days = Pick<TaskItem, 'when' | 'due'>;
/** Which part of a bar is held: all of it, its first day or its last. */
type Part = 'move' | 'start' | 'end';
interface Held { line: number; text: string; to: Days; keys: boolean }
interface Asking { list: string; moved: TaskItem; to: Days; pushed: { task: TaskItem; by: number }[] }

/** A task's days after `n` days of dragging one part of it. A side never passes the other. */
export function dragged(task: TaskItem, part: Part, n: number): Days {
  const d = daysOf(task);
  if (!d || n === 0) return { when: task.when ?? null, due: task.due };
  if (part === 'move' || d.tooLate) return { when: task.when ?? null, due: task.due, ...movedBy(task, n) };
  if (part === 'start') { const to = dayPlus(d.start, n); return { when: to > d.end ? d.end : to, due: d.due ?? d.end }; }
  const to = dayPlus(d.end, n);
  return { when: d.planned ?? d.start, due: to < d.start ? d.start : to };
}
const same = (a: Days, b: Days) => (a.when ?? null) === (b.when ?? null) && (a.due ?? null) === (b.due ?? null);

/**
 * A list as a timeline: each task a bar from When to Deadline, whose solid end is the deadline, with a line to what
 * waits for it. A bar is dragged to other days, or by an end to be longer or shorter; when tasks that wait would then
 * start too early, their new days show dashed and a bar at the foot asks whether to move them too.
 */
export function TasksTimeline({ tasks, list, shown, headings, milestones, now, naming }: { tasks: TasksState; list: string; /** The list's tasks as its Show and Sort leave them, subtasks and done ones too. */ shown: readonly TaskItem[]; headings: readonly TaskHeading[]; milestones: readonly ProjectMilestone[]; now: Date; /** The field for a new heading, while one is being named. */ naming?: ReactNode }) {
  const today = isoDay(now);
  const monday = mondayOf(today);
  const scroll = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1050);
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return undefined;
    const read = () => { if (el.clientWidth > 0) setWidth(el.clientWidth); };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const nameW = Math.min(250, Math.round(width * 0.42));
  const dayW = Math.max(34, (width - nameW) / DAYS_SEEN);

  const [held, setHeld] = useState<Held | null>(null);
  const [asked, setAsking] = useState<Asking | null>(null);
  const press = useRef<{ task: TaskItem; part: Part; x: number; scrolled: number; moved: boolean; pointer: number } | null>(null);
  const all = tasks.all[list] ?? [];
  // The question goes when the task it is about has moved again since (undone, or changed by something else).
  const about = asked && all.find((t) => t.line === asked.moved.line && t.text === asked.moved.text);
  const asking = asked && about && same(about, asked.to) ? asked : null;

  // While a bar is held, or the question stands, the tasks it was asked about are drawn as they were and as they would be.
  const holding = held ? all.find((t) => t.line === held.line && t.text === held.text) ?? null : null;
  const pushed = holding && held ? pushedBy(all, holding, held.to) : asking?.pushed ?? [];
  const was = new Map<number, TaskItem>();
  const will = new Map<number, { to: Days; held: boolean }>();
  if (holding && held) { was.set(holding.line, holding); will.set(holding.line, { to: held.to, held: true }); }
  else if (asking) { was.set(asking.moved.line, asking.moved); will.set(asking.moved.line, { to: asking.to, held: true }); }
  for (const p of pushed) { was.set(p.task.line, p.task); will.set(p.task.line, { to: { when: p.task.when ?? null, due: p.task.due, ...movedBy(p.task, p.by) }, held: false }); }

  const { rows, height } = timelineRows(shown, headings, milestones, today);
  // The days drawn don't change under a bar that is held.
  const spanNow = timelineSpan(rows.flatMap((r) => (r.kind === 'task' ? [r.task] : [])), milestones, today);
  const spanHeld = useRef(spanNow);
  if (!held) spanHeld.current = spanNow;
  const { from, count } = spanHeld.current;
  const x = (day: string) => nameW + daysApart(from, day) * dayW;
  const inSpan = (day: string) => { const n = daysApart(from, day); return n >= 0 && n < count; };
  const wide = nameW + count * dayW;

  // It opens at this week; what came before is a scroll to the left.
  const opened = useRef('');
  useLayoutEffect(() => {
    const at = `${list} ${from} ${dayW}`;
    if (opened.current === at || !scroll.current) return;
    opened.current = at;
    scroll.current.scrollLeft = daysApart(from, monday) * dayW;
  }, [list, from, dayW, monday]);
  useEffect(() => { setHeld(null); setAsking(null); press.current = null; }, [list]);

  const drop = (task: TaskItem, to: Days, keys: boolean) => {
    setHeld(null);
    if (same(task, to)) return;
    const then = pushedBy(tasks.all[list] ?? [], task, to);
    void tasks.setDays(list, [{ task, to }]);
    setAsking(then.length > 0 ? { list, moved: task, to, pushed: then } : null);
    if (then.length > 0 && keys) window.setTimeout(() => scroll.current?.parentElement?.querySelector<HTMLElement>('.tl-ask button:last-child')?.focus(), 0);
  };
  const answer = (too: boolean) => {
    if (!asking) return;
    setAsking(null);
    if (too) void tasks.setDays(list, asking.pushed.map((p) => ({ task: p.task, to: { when: p.task.when ?? null, due: p.task.due, ...movedBy(p.task, p.by) } })), asking.moved);
  };
  // The question is answered by its buttons; Escape leaves the others where they are.
  useEffect(() => {
    if (!asking && !held) return undefined;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target as HTMLElement | null)?.closest('input, textarea, [role="menu"], [role="dialog"]')) return;
      e.preventDefault();
      if (held) { press.current = null; setHeld(null); } else answer(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const down = (task: TaskItem) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || task.done) return;
    const part = (e.target as HTMLElement).dataset.part as Part | undefined;
    press.current = { task, part: part ?? 'move', x: e.clientX, scrolled: scroll.current?.scrollLeft ?? 0, moved: false, pointer: e.pointerId };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const drag = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    const el = scroll.current;
    if (!p || !el || p.pointer !== e.pointerId) return;
    if (!p.moved && Math.abs(e.clientX - p.x) < 4) return;
    p.moved = true;
    // Held near an edge, the days come along.
    const box = el.getBoundingClientRect();
    if (e.clientX > box.right - 24) el.scrollLeft += 12;
    else if (e.clientX < box.left + nameW + 24) el.scrollLeft -= 12;
    const n = Math.round((e.clientX - p.x + el.scrollLeft - p.scrolled) / dayW);
    setAsking(null);
    setHeld({ line: p.task.line, text: p.task.text, to: dragged(p.task, p.part, n), keys: false });
  };
  // A press that didn't move a bar opens the task, by the click that follows it.
  const skipClick = useRef(false);
  const up = (e: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    press.current = null;
    skipClick.current = p?.moved ?? false;
    if (p?.moved && held && e.type === 'pointerup') drop(p.task, held.to, false);
    else if (held && !held.keys) setHeld(null);
  };
  const open = (task: TaskItem) => tasks.pick(tasks.picked?.list === list && tasks.picked.task.line === task.line ? null : { list, text: task.text });

  // The same with the keyboard: left and right move the bar, with Shift its last day and with Alt its first; Enter keeps
  // the days, Escape puts them back. Up and down go from bar to bar.
  const keys = (task: TaskItem) => (e: KeyboardEvent<HTMLButtonElement>) => {
    const mine = held?.line === task.line ? held : null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const bars = [...(scroll.current?.querySelectorAll<HTMLElement>('.tl-bar') ?? [])];
      bars[bars.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.ctrlKey && !e.metaKey && !task.done) {
      e.preventDefault();
      setAsking(null);
      const part: Part = e.shiftKey ? 'end' : e.altKey ? 'start' : 'move';
      setHeld({ line: task.line, text: task.text, to: dragged({ ...task, ...(mine?.to ?? {}) }, part, e.key === 'ArrowRight' ? 1 : -1), keys: true });
    } else if (e.key === 'Enter' && mine) { e.preventDefault(); drop(task, mine.to, true); }
    else if (e.key === ' ') { e.preventDefault(); void (task.done ? tasks.change(list, task, { done: false }) : tasks.complete(list, task)); }
  };

  const bar = (task: TaskItem) => {
    const next = will.get(task.line);
    const before = was.get(task.line);
    const days: Days = next ? next.to : task;
    const d = daysOf(days);
    if (!d) return null;
    const place = (start: string, end: string) => ({ left: x(start) + 4, width: (daysApart(start, end) + 1) * dayW - 8 });
    const old = before && !same(before, days) ? daysOf(before) : null;
    const words = `${d.planned ? `planned ${spanWords(d.planned, d.planned)}` : ''}${d.planned && d.due ? ', ' : ''}${d.due ? `deadline ${spanWords(d.due, d.due)}` : ''}${d.tooLate ? ', planned for after its deadline' : ''}`;
    const { start, end } = d.tooLate ? { start: d.planned!, end: d.planned! } : d;
    const hides = !inSpan(start) && !inSpan(end) && !(daysApart(from, start) < 0 && daysApart(from, end) >= count);
    return (
      <>
        {old && <span className="tl-old" data-due={old.due ? true : undefined} style={place(old.start, old.end)} aria-hidden="true" />}
        {!hides && <button type="button" className="tl-bar" style={place(start, end)} aria-label={`${task.text}, ${words}`} title={`${task.text}\n${d.tooLate ? `Planned for ${spanWords(d.planned!, d.planned!)}, after its deadline on ${spanWords(d.due!, d.due!)}` : spanWords(d.start, d.end)}`}
          data-due={d.due && !d.tooLate ? true : undefined} data-done={task.done || undefined} data-held={next?.held || undefined} data-new={(next && !next.held) || undefined} data-toolate={d.tooLate || undefined}
          onPointerDown={down(task)} onPointerMove={drag} onPointerUp={up} onPointerCancel={up} onKeyDown={keys(task)} onBlur={() => { if (held?.keys && held.line === task.line) drop(task, held.to, false); }}
          onClick={() => { if (skipClick.current) { skipClick.current = false; return; } open(task); }}>
          {!task.done && !d.tooLate && <><span className="tl-grip" data-part="start" /><span className="tl-grip" data-part="end" /></>}
        </button>}
        {d.tooLate && inSpan(d.due!) && <span className="tl-due" style={{ left: x(d.due!) + dayW / 2 - 9 }} title={`Deadline ${spanWords(d.due!, d.due!)}`} aria-hidden="true" />}
        {next?.held && held && <span className="tl-says" style={{ left: x(end) + dayW + 4 }}>{spanWords(d.start, d.end)}</span>}
      </>
    );
  };

  // What waits for what, for the open tasks that both have a bar.
  const rowOf = new Map(rows.flatMap((r) => (r.kind === 'task' ? [[r.task, r.y] as const] : [])));
  const at = (t: TaskItem) => daysOf(will.get(t.line)?.to ?? t);
  const lines = [...rowOf].flatMap(([t, y2]) => (t.done ? [] : (t.waiting ?? []).flatMap((name) => {
    const first = [...rowOf].find(([o]) => !o.done && o.text === name);
    const a = first && at(first[0]);
    const b = at(t);
    return first && a && b && inSpan(a.end) && inSpan(b.start) ? [{ key: `${first[0].line} ${t.line}`, d: waitLine(x(a.end) + dayW - 4, first[1], x(b.start) + 13, y2) }] : [];
  })));

  const months: { key: string; label: string; from: number; days: number }[] = [];
  const cells = Array.from({ length: count }, (_, i) => dayPlus(from, i));
  cells.forEach((day, i) => {
    const key = day.slice(0, 7);
    const last = months.at(-1);
    if (last?.key === key) last.days += 1;
    else months.push({ key, from: i, days: 1, label: new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: 'long', ...(Math.abs(daysApart(today, day)) > 180 ? { year: 'numeric' } : {}) }) });
  });
  const marks = milestones.filter((m): m is ProjectMilestone & { target: string } => !!m.target && inSpan(m.target)).sort((a, b) => a.target.localeCompare(b.target));
  const [ghost, setGhost] = useState<{ line: number; day: string } | null>(null);
  const dayAt = (e: { clientX: number; currentTarget: HTMLElement }) => dayPlus(from, Math.min(count - 1, Math.max(0, Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left) / dayW))));

  return (
    <div className="tl">
      <div ref={scroll} className="tl-scroll" role="region" aria-label={`Timeline of ${list}`}>
        <div className="tl-in" style={{ width: wide, height, '--tl-name': `${nameW}px`, '--tl-day': `${dayW}px` } as CSSProperties}>
          <div className="tl-top" aria-hidden="true">
            {months.map((m) => <span key={m.key} className="tl-month" style={{ left: nameW + m.from * dayW, width: m.days * dayW }}><b>{m.label}</b></span>)}
            {cells.map((day, i) => <span key={day} className="tl-day" data-today={day === today || undefined} style={{ left: nameW + i * dayW }}><b>{Number(day.slice(8))}</b></span>)}
          </div>
          {Array.from({ length: count / 7 }, (_, w) => <span key={w} className="tl-weekend" style={{ left: nameW + (w * 7 + 5) * dayW }} />)}
          <span className="tl-today" style={{ left: x(today) + dayW / 2 }} />
          <div style={{ height: TOP_H }} />
          {rows.map((r) => (r.kind === 'milestones' ? (
            <div key="milestones" className="tl-row tl-head">
              <h2 className="tl-name">Milestones</h2>
              {marks.map((m, i) => {
                const room = marks[i + 1] ? (daysApart(m.target, marks[i + 1]!.target) - 0.5) * dayW : undefined;
                return <span key={m.id} className="tl-milestone" data-done={m.done || undefined} title={`${m.name}, ${spanWords(m.target, m.target)}${m.done ? ', reached' : ''}`} style={{ left: x(m.target) + dayW / 2 - 6, maxWidth: room }}><i aria-hidden="true" /><span>{m.name}</span></span>;
              })}
            </div>
          ) : r.kind === 'heading' ? <div key={`h ${r.text} ${r.y}`} className="tl-row tl-head"><h2 className="tl-name">{r.text}</h2></div> : (
            <Fragment key={`${r.task.line} ${r.task.text}`}>
              <div className="tl-row" style={{ height: ROW_H }} data-done={r.task.done || undefined} data-waiting={isWaiting(r.task) || undefined} data-picked={(tasks.picked?.list === list && tasks.picked.task.line === r.task.line) || undefined}>
                <div className="tl-name" data-sub={r.sub || undefined}>
                  <button type="button" role="checkbox" aria-checked={r.task.done} aria-label={r.task.text} className="task-check" onClick={() => void (r.task.done ? tasks.change(list, r.task, { done: false }) : tasks.complete(list, r.task))}>
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.5 7 11l5-6" /></svg>
                  </button>
                  <button type="button" className="tl-text" aria-label={`Details of ${r.task.text}`} title={isWaiting(r.task) ? `${r.task.text}\n${waitsWords(r.task.waiting!)}` : r.task.text} onClick={() => open(r.task)}>{r.task.text}</button>
                </div>
                {daysOf(r.task) || will.has(r.task.line) ? bar(r.task) : (
                  // No day yet: a press on a day plans it for then.
                  <div className="tl-empty" title="Plan it for this day" onPointerMove={(e) => setGhost({ line: r.task.line, day: dayAt(e) })} onPointerLeave={() => setGhost(null)}
                    onClick={(e) => { setGhost(null); void tasks.setDays(list, [{ task: r.task, to: { when: dayAt(e), due: null } }]); }}>
                    {ghost?.line === r.task.line && <span className="tl-ghost" style={{ left: daysApart(from, ghost.day) * dayW + 4 }} />}
                  </div>
                )}
              </div>
            </Fragment>
          )))}
          <svg className="tl-lines" style={{ width: wide, height }} aria-hidden="true">{lines.map((l) => <path key={l.key} d={l.d} />)}</svg>
        </div>
      </div>
      {naming}
      <p className="sr-only" role="status">{held?.keys && holding ? `${holding.text}: ${(() => { const d = daysOf(held.to)!; return spanWords(d.start, d.end); })()}. Enter keeps it, Escape puts it back.` : ''}</p>
      {asking && !held && (
        <div className="tl-ask" role="group" aria-label="Tasks that wait for this">
          <span role="status">{asking.pushed.length === 1 ? '1 task waits for this and would start too early' : `${asking.pushed.length} tasks wait for this and would start too early`}</span>
          <Button kind="quiet" onClick={() => answer(false)}>{asking.pushed.length === 1 ? 'Leave it' : 'Leave them'}</Button>
          <Button kind="primary" onClick={() => answer(true)}>{asking.pushed.length === 1 ? 'Move it too' : 'Move them too'}</Button>
        </div>
      )}
    </div>
  );
}
