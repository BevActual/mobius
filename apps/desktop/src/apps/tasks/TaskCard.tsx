import { useEffect, useState, type FormEvent } from 'react';
import type { TaskItem, TaskRepeat } from '@mobius/shared';
import { canWaitFor, dueLabel, isoDay, listColor, planDay, REPEATS, repeatName, SOMEDAY } from '../../common/time/tasks-view';
import { weekdayLabel } from '../../common/time/dates';
import { FromRow } from '../../common/between/GoesWith';
import { MobiusMark } from '../../common/basics/MobiusMark';
import type { HubTarget } from '../../common/work/search-hub';
import { DateField, Select, Switch, TimeField } from '../../ui';
import type { TasksState } from './useTasks';
import { TaskRepeatDialog } from './TaskRepeatDialog';

/** The Repeat menu's last choice: opens the custom repeat sheet. */
const CUSTOM = '__custom';
const CROSS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>;
export const TICK = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.5 7 11l5-6" /></svg>;

/** A due "YYYY-MM-DD" as a day, and "HH:MM" to and from minutes, for the shared date and time fields. */
export const dayOf = (due: string): Date => { const [y, m, d] = due.split('-').map(Number); return new Date(y!, m! - 1, d!); };
export const minutesOf = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
export const clockOf = (minutes: number): string => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The six days from today, to press: the week as it is lived, whatever day it is. */
export function daysFrom(now: Date): { iso: string; name: string; short: string; date: number }[] {
  return Array.from({ length: 6 }, (_, n) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n), short = weekdayLabel(day);
    return { iso: isoDay(day), name: n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : day.toLocaleDateString('en-US', { weekday: 'long' }), short, date: day.getDate() };
  });
}
const nextMonday = (now: Date) => isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + (((8 - now.getDay()) % 7) || 7)));

/** A field for words that is as tall as they are. */
function Words({ label, value, placeholder, onChange, onDone, line = false }: { label: string; value: string; placeholder?: string; onChange: (v: string) => void; onDone: () => void; /** Enter ends it, and it has no line breaks. */ line?: boolean }) {
  return <textarea className="bare" aria-label={label} placeholder={placeholder} rows={1} value={value} maxLength={line ? 500 : 4000} onBlur={onDone} data-line={line || undefined}
    onChange={(e) => onChange(line ? e.target.value.replace(/\n/g, ' ') : e.target.value)} onKeyDown={(e) => { if (line && e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />;
}

/**
 * The chosen task beside the page (docs/design/tasks.md, With the Desk on): its words and note, the days to put it on,
 * its steps, and a row for each other thing it can have. Asking Mobius about it is the card's last row (PanelTab's onSay).
 */
export function TaskCard({ tasks, list, task, onAsk, onOpen }: { tasks: TasksState; list: string; task: TaskItem; onAsk?: ((prompt: string) => void) | undefined; onOpen?: ((target: HubTarget) => void) | undefined }) {
  const now = new Date();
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
  const here = tasks.all[list] ?? [];
  const steps = here.filter((t) => t.parent === task.line);
  const parent = task.parent != null ? here.find((t) => t.line === task.parent) : undefined;
  const change = (to: Parameters<TasksState['change']>[2]) => void tasks.change(list, task, to);
  const keepTitle = () => { const next = title.trim(); if (next && next !== task.text) change({ text: next }); else setTitle(task.text); };
  const addStep = async (e: FormEvent) => {
    e.preventDefault();
    const words = sub.trim();
    if (words && await tasks.add(list, words, null, { under: { line: task.line, expect: task.text } })) setSub('');
  };
  // The tasks it comes after that are still in the list, done or not, and those it could wait for as well.
  const after = (task.after ?? []).flatMap((words) => here.find((t) => t.text === words && !t.done) ?? here.find((t) => t.text === words) ?? []);
  const could = task.done ? [] : canWaitFor(task, here);
  const days = daysFrom(now), later = nextMonday(now);
  const when = !task.when ? 'No date yet' : task.when === SOMEDAY ? 'Someday' : days.find((d) => d.iso === task.when)?.name ?? dayOf(task.when).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  return (
    <aside className="task-card" aria-label="Details" data-color={listColor(list)}>
      <header className="task-card-head">
        <button type="button" className="task-check" aria-label={task.done ? 'Mark not done' : 'Mark done'} title={task.done ? 'Mark not done' : 'Mark done'} data-done={task.done || undefined}
          onClick={() => { if (!task.done) tasks.pick(null); void (task.done ? tasks.change(list, task, { done: false }) : tasks.complete(list, task)); }}>{TICK}</button>
        <div>
          <Words label="Task" line value={title} onChange={setTitle} onDone={keepTitle} />
          {parent && <p>Under “{parent.text}”</p>}
          <Words label="Notes" placeholder="Add a note" value={notes} onChange={setNotes} onDone={() => { if (notes !== (task.notes ?? '')) change({ notes }); }} />
        </div>
      </header>
      {task.from && (
        <section className="inspector-from" aria-label="From">
          <FromRow from={task.from} onOpen={onOpen} />
          <button type="button" className="strip-btn" aria-label="Forget where it came from" title="Forget where it came from" onClick={() => change({ from: null })}>{CROSS}</button>
        </section>
      )}
      <section className="task-card-when" role="group" aria-label="When">
        <h3>When<span>{when}</span></h3>
        <div className="task-card-days">
          {days.map((d) => <button key={d.iso} type="button" aria-label={d.name} title={d.name} aria-pressed={task.when === d.iso} onClick={() => change({ when: d.iso })}><span>{d.short}</span><b>{d.date}</b></button>)}
          <DateField label="When" hideLabel placeholder="Another day" value={task.when && task.when !== SOMEDAY ? dayOf(task.when) : null} onChange={(day) => change({ when: day ? isoDay(day) : null })} />
        </div>
        <div className="task-card-chips">
          <button type="button" aria-pressed={task.when === later && !days.some((d) => d.iso === later)} onClick={() => change({ when: later })}>Next week</button>
          <button type="button" aria-pressed={task.when === SOMEDAY} onClick={() => change({ when: SOMEDAY })}>Someday</button>
          <button type="button" aria-pressed={!task.when} onClick={() => change({ when: null })}>Anytime</button>
        </div>
      </section>
      {task.parent == null && (
        <section className="task-card-steps" aria-label="Subtasks">
          <h3>Steps{steps.length > 0 && <span>{steps.filter((s) => s.done).length} of {steps.length}</span>}</h3>
          {steps.length > 0 && <ul role="list">
            {steps.map((s) => (
              <li key={s.line} data-done={s.done || undefined}>
                <button type="button" role="checkbox" aria-checked={s.done} aria-label={s.text} className="task-check" data-done={s.done || undefined} onClick={() => void tasks.change(list, s, { done: !s.done })}>{TICK}</button>
                <span>{s.text}</span>
              </li>
            ))}
          </ul>}
          <form onSubmit={(e) => void addStep(e)}>
            <span className="task-check" aria-hidden="true" />
            <input type="text" className="bare" aria-label="New subtask" placeholder="Add a step" value={sub} maxLength={500} onChange={(e) => setSub(e.target.value)} />
            {onAsk && steps.length === 0 && !sub && <button type="button" title="Mobius writes the steps" onClick={() => onAsk(`Break “${task.text}” (in my ${list} list) into a few subtasks I can tick off.`)}><MobiusMark size={14} />Break it into steps</button>}
          </form>
        </section>
      )}
      <section className="task-card-rows">
        <div className="task-card-list"><span>List</span><i aria-hidden="true" /><Select label="List" hideLabel value={list} onChange={(to) => void tasks.move(list, task, to)} choices={tasks.lists.map((l) => ({ value: l.name, label: l.name }))} /></div>
        <div data-tone={task.due ? dueLabel(task.due, now).tone : undefined}><span>Deadline</span>
          {/* The shared date field: words, a month and quick picks; typing "fri 3pm" sets the time too. */}
          <DateField label="Deadline" hideLabel placeholder="None" value={task.due ? dayOf(task.due) : null}
            onChange={(day, time) => change(day ? { due: isoDay(day), ...(time !== null ? { time: clockOf(time) } : {}) } : { due: null, time: null })} />
        </div>
        {task.due && <div><span>Time</span>
          <span className="inspector-time">
            <TimeField label="Time" hideLabel placeholder="None" value={task.time ? minutesOf(task.time) : null} onChange={(m) => change({ time: m === null ? null : clockOf(m) })} />
            {task.time && <button type="button" className="strip-btn" aria-label="Clear the time" title="Clear the time" onClick={() => change({ time: null })}>{CROSS}</button>}
          </span>
        </div>}
        <div><span>Repeat</span>
          <Select label="Repeat" hideLabel value={task.repeat ?? ''} onChange={(v) => { if (v === CUSTOM) setCustomRepeat(true); else change({ repeat: (v || null) as TaskRepeat | null }); }}
            choices={[{ value: '', label: 'Never' }, ...REPEATS.map((r) => ({ value: r.id as string, label: r.name })),
              ...(task.repeat && !REPEATS.some((r) => r.id === task.repeat) ? [{ value: task.repeat, label: repeatName(task.repeat) }] : []), { value: CUSTOM, label: 'Custom…' }]} />
        </div>
        {task.repeat && <p>{!task.due && planDay(task) ? 'Ticking it off moves When to its next day.' : 'Ticking it off moves it to its next day.'}</p>}
        {could.length > 0 && <div><span>Waits for</span>
          <Select label="Waits for" hideLabel value="" onChange={(words) => { if (words) change({ after: [...after.map((t) => t.text), words] }); }}
            choices={[{ value: '', label: after.length > 0 ? 'Add another' : 'Nothing' }, ...[...new Set(could.map((t) => t.text))].map((words) => ({ value: words, label: words }))]} />
        </div>}
        {after.length > 0 && <ul className="inspector-subtasks" role="list" aria-label="Tasks it waits for">
          {after.map((t) => (
            <li key={t.text} data-done={t.done || undefined}>
              <span className="inspector-wait" title={t.text}>{could.length === 0 ? `Waits for ${t.text}` : t.text}</span>{t.done && <span className="inspector-wait-done">Done</span>}
              <button type="button" className="strip-btn" aria-label={`Don't wait for ${t.text}`} title="Don't wait for it" onClick={() => change({ after: after.filter((o) => o !== t).map((o) => o.text) })}>{CROSS}</button>
            </li>
          ))}
        </ul>}
        <div><span>Flagged</span><Switch label="Flagged" hideLabel checked={task.flagged ?? false} onChange={(on) => change({ flagged: on })} /></div>
      </section>
      <p className="beside-foot"><button type="button" onClick={() => void tasks.remove(list, task)}>Delete task</button></p>
      {customRepeat && <TaskRepeatDialog open repeat={task.repeat} onClose={() => setCustomRepeat(false)} onSet={(r) => change({ repeat: r })} />}
    </aside>
  );
}
