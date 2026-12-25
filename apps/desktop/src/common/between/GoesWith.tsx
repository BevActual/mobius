import { useEffect, useState, type ReactNode } from 'react';
import { isNotesFailure, type CalendarWith, type TaskFrom, type TaskItem } from '@mobius/shared';
import { APP_ICONS } from '../basics/Rail';
import { targetOf, taskNow, taskOf } from './goes-with';
import type { HubTarget } from '../work/search-hub';
import { dueLabel } from '../time/tasks-view';
import './goes-with.css';

const APP = { mail: 'mail', task: 'tasks', doc: 'docs', note: 'notes', page: 'browser', message: 'messages', board: 'board', event: 'calendar' } as const;
const WHAT = { mail: 'Email', task: 'Task', doc: 'Document', note: 'Note', page: 'Web page', message: 'Message', board: 'Whiteboard', event: 'Event' } as const;

/** One thing that goes with another: its app's tile, its name and a few words, opening it. */
export function WithRow({ app, title, line, done, onOpen, children }: { app: string; title: string; line: string; done?: boolean; onOpen?: (() => void) | undefined; children?: ReactNode }) {
  return (
    <button type="button" className="with-row" data-done={done || undefined} disabled={!onOpen} onClick={onOpen}>
      <span className="hub-icon with-tile" data-app={app} aria-hidden="true"><svg viewBox="0 0 20 20">{APP_ICONS[app as keyof typeof APP_ICONS]}</svg></span>
      <span className="with-words"><b>{title}</b><span>{line}</span></span>
      {onOpen && <svg className="with-go" viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg>}
      {children}
    </button>
  );
}

/** A task as it stands, kept up as Tasks changes: undefined until read, null once it has gone. */
export function useTaskNow(id: string | null): TaskItem | null | undefined {
  const [task, setTask] = useState<TaskItem | null | undefined>(undefined);
  useEffect(() => {
    const api = window.mobius.tasks;
    if (!api || id === null) return undefined;
    let live = true;
    const { list, text } = taskOf(id);
    const read = () => void api.read(list).then((got) => { if (live) setTask(isNotesFailure(got) ? null : taskNow(got.tasks, text)); }).catch(() => undefined);
    read();
    const off = api.onChanged(read);
    return () => { live = false; off(); };
  }, [id]);
  return task;
}

/** "Done", or when it is due and its list. */
export function taskLine(id: string, task: TaskItem | null | undefined): string {
  const { list } = taskOf(id);
  if (task === undefined) return list;
  if (task === null) return `No longer in ${list}`;
  return task.done ? 'Done' : task.due ? `Due ${dueLabel(task.due, new Date()).text.replace(/^(Today|Tomorrow|Yesterday)$/, (w) => w.toLowerCase())} · ${list}` : list;
}

function TaskRow({ w, onOpen }: { w: CalendarWith; onOpen?: (() => void) | undefined }) {
  const task = useTaskNow(w.id);
  return <WithRow app="tasks" title={w.title || taskOf(w.id).text} line={taskLine(w.id, task)} done={task?.done === true} onOpen={task === null ? undefined : onOpen} />;
}

/** What a task was made from, opening it there. */
export function FromRow({ from, onOpen }: { from: TaskFrom; onOpen?: ((target: HubTarget) => void) | undefined }) {
  const target = targetOf(from);
  return <WithRow app={APP[from.kind]} title={from.title || WHAT[from.kind]} line={WHAT[from.kind]} onOpen={target && onOpen ? () => onOpen(target) : undefined} />;
}

/** What an event goes with (goes-with.ts), each opening where it lives. */
export function GoesWith({ list, onOpen }: { list: readonly CalendarWith[]; onOpen?: ((target: HubTarget) => void) | undefined }) {
  if (list.length === 0) return null;
  return (
    <section className="goes-with" aria-label="Goes with this">
      <h3>Goes with this</h3>
      {list.map((w) => {
        const target = targetOf(w);
        const open = target && onOpen ? () => onOpen(target) : undefined;
        return w.kind === 'task' ? <TaskRow key={`task ${w.id}`} w={w} onOpen={open} />
          : <WithRow key={`${w.kind} ${w.id}`} app={APP[w.kind]} title={w.title || WHAT[w.kind]} line={WHAT[w.kind]} onOpen={open} />;
      })}
    </section>
  );
}
