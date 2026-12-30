import { useRef, type ReactNode } from 'react';
import type { MadeButton, MadeCard, MadeRow, TaskItem } from '@mobius/shared';
import type { AppId } from '../../apps';
import { appName } from '../../apps';
import { APP_ICONS } from '../basics/Rail';
import { clock } from '../time/calendar-view';
import { dayOfEvent, useDay, useMadeWorld, usePlace } from './made-data';
import { dueWords, openOf, soonest, taskCalled, taskNamed, untilWords, type MadeOpen } from './made-format';
import { ChoicesPart } from './MadeChoices';
import { WhatIfPart } from './MadeWhatIf';
import './made.css';

/**
 * The pieces of a card Mobius made (docs/design/made-for-you.md). Mobius says which of them a card has and what is in
 * them; how they look, what a press does and what stays current is the same for every card, and is all here.
 */

export const Icon = ({ app }: { app: AppId }) => <svg viewBox="0 0 20 20" role="img" aria-label={appName(app)} className="made-icon" data-app={app}>{APP_ICONS[app]}</svg>;

function Tick({ name, done, onTick }: { name: string; done: boolean; onTick: (done: boolean) => void }) {
  return (
    <button type="button" className="made-tick" role="checkbox" aria-checked={done} aria-label={name} title={done ? 'Take the tick back' : 'Tick it off'} onClick={() => onTick(!done)}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.500 10.500 3 3 6-7" /></svg>
    </button>
  );
}

/** Opens what a row or a button leads to, looking a task or an event up as it is now. */
export function useOpen(): (to: MadeOpen) => void {
  const { open, tasks } = useMadeWorld();
  return (to) => {
    if ('target' in to) open(to.target);
    else if ('task' in to) { const task = taskNamed(tasks[to.task.list] ?? [], to.task.words); open({ app: 'tasks', list: to.task.list, ...(task ? { task: task.text } : {}) }); }
    else void dayOfEvent(to.event).then((date) => open(date ? { app: 'calendar', date, event: to.event } : { app: 'calendar' }));
  };
}

/** What a row or a button names, as it is now, and opening it: one whose file is gone says so and opens nothing. */
export function useLead(place: string | undefined): { to: MadeOpen | null; gone: boolean; go: () => void } {
  const openIt = useOpen(), { at, gone, look } = usePlace(place);
  const go = () => void look().then((now) => { const to = now && openOf(now); if (to) openIt(to); });
  return { to: at ? openOf(at) : null, gone, go };
}
export const GONE = 'No longer there';

/** One row: what it is, what matters about it, and the real thing a press away. */
function Row({ row, onTick }: { row: MadeRow; /** Keeps the tick of a row that is no task; without it only tasks are ticked. */ onTick?: ((done: boolean) => void) | undefined }) {
  const world = useMadeWorld();
  const { to, gone, go } = useLead(row.open ?? taskCalled(world.tasks, row.text) ?? undefined);
  const task = to && 'task' in to ? taskNamed(world.tasks[to.task.list] ?? [], to.task.words) : undefined;
  const tick = task && to && 'task' in to ? { done: task.done, set: (done: boolean) => void world.tick(to.task.list, task, done) } : onTick && row.done !== undefined ? { done: row.done, set: onTick } : null;
  const words = <><b>{row.text}</b>{(gone || row.note) && <span className="made-note">{gone ? GONE : row.note}</span>}</>;
  return (
    <li data-done={tick?.done || undefined} data-gone={gone || undefined}>
      {tick ? <Tick name={row.text} done={tick.done} onTick={tick.set} /> : to && <Icon app={to.app} />}
      {to && !gone ? <button type="button" className="made-row" title={`Open in ${appName(to.app)}`} onClick={go}>{words}</button> : <span className="made-row">{words}</span>}
      {tick && to && <Icon app={to.app} />}
    </li>
  );
}

/** How many of a list's tasks a card shows before it leads to the list. */
const SHOWN = 5;

/** A task list, live: how far along it is, and what is next, to tick off here. */
function ListPart({ of }: { of: string }) {
  const world = useMadeWorld();
  const list = Object.keys(world.tasks).find((n) => n.toLowerCase() === of.toLowerCase()) ?? of;
  const tasks = (world.tasks[list] ?? []).filter((t) => t.parent == null);
  // One ticked here stays in sight, so the tick can be taken back.
  const seen = useRef(new Set<string>());
  const open = tasks.filter((t) => !t.done || seen.current.has(t.text));
  const shown = soonest(open).slice(0, SHOWN);
  const done = tasks.filter((t) => t.done).length;
  const tick = (t: TaskItem) => (to: boolean) => { seen.current.add(t.text); void world.tick(list, t, to); };
  if (!world.tasks[list]) return <p className="made-line">The list {of} is not there any more.</p>;
  return (
    <>
      {tasks.length > 0 && <div className="made-progress"><span>{done} of {tasks.length} done</span><span className="made-bar" aria-hidden="true"><span style={{ width: `${(100 * done) / tasks.length}%` }} /></span></div>}
      <ul className="made-rows">
        {shown.map((t) => (
          <li key={`${t.line}:${t.text}`} data-done={t.done || undefined}>
            <Tick name={t.text} done={t.done} onTick={tick(t)} />
            <button type="button" className="made-row" title="Open in Tasks" onClick={() => world.open({ app: 'tasks', list, task: t.text })}><b>{t.text}</b>{t.due && <span className="made-due" title={untilWords(t.due, new Date())}>{dueWords(t.due, new Date())}</span>}</button>
          </li>
        ))}
      </ul>
      {open.length === 0 && <p className="made-line">Everything on it is done.</p>}
      {open.length > SHOWN && <button type="button" className="made-more" onClick={() => world.open({ app: 'tasks', list })}>{open.length - SHOWN} more in {list}</button>}
    </>
  );
}

/** A day of the calendar, live. */
function DayPart({ of }: { of: string }) {
  const { open } = useMadeWorld();
  const events = useDay(of);
  if (!events) return null;
  if (events.length === 0) return <p className="made-line">Nothing is planned.</p>;
  return (
    <ul className="made-rows">
      {events.slice(0, SHOWN).map((e) => (
        <li key={`${e.id}:${e.start}`}><span className="made-time">{e.allDay ? 'All day' : clock(e.start)}</span><button type="button" className="made-row" title="Open in Calendar" onClick={() => open({ app: 'calendar', date: e.start.slice(0, 10), event: e.id })}><b>{e.title || 'Event'}</b>{e.location && <span className="made-note">{e.location}</span>}</button></li>
      ))}
    </ul>
  );
}

/** What each live part on an app's card is drawn with (`shows` in packages/shared/apps/). */
export const PARTS: Readonly<Record<string, (props: { of: string }) => ReactNode>> = { 'tasks/list': ListPart, 'calendar/day': DayPart };

/** How long there is, the number large: "9 days left". */
function Until({ day }: { day: string }) {
  const said = untilWords(day, new Date()), number = /^\d+/.exec(said)?.[0] ?? said;
  return <p className="made-until"><b>{number}</b>{said.slice(number.length)}</p>;
}

/** A button says its own words, or opens something. */
function Button({ b, first, onSay }: { b: MadeButton; first: boolean; onSay: () => void }) {
  const { to, gone, go } = useLead(b.open);
  return <button type="button" className="made-button" data-first={first || undefined} disabled={gone} title={gone ? GONE : to ? `Open in ${appName(to.app)}` : 'Say this to Mobius'} onClick={to ? go : onSay}>{b.label}</button>;
}

/** Everything on a card under its title, always in the same order. */
export function MadeBody({ card, onSay, onTick }: { card: MadeCard; /** Says a button's own words to Mobius here, in place of a new thread. */ onSay?: ((words: string, card: MadeCard) => void) | undefined; onTick?: ((row: number, done: boolean) => void) | undefined }) {
  const world = useMadeWorld();
  const Part = card.shows && PARTS[card.shows.from];
  return (
    <div className="made">
      {card.until && <Until day={card.until} />}
      {card.what_if && <WhatIfPart ask={card.what_if} />}
      {card.choices && <ChoicesPart card={card} onSay={(words) => (onSay ?? world.say)(words, card)} />}
      {Part && <Part of={card.shows!.of} />}
      {card.rows && <ul className="made-rows">{card.rows.map((r, i) => <Row key={i} row={r} onTick={onTick && ((done) => onTick(i, done))} />)}</ul>}
      {card.note && <p className="made-line">{card.note}</p>}
      {card.buttons && (
        <div className="made-buttons">
          {card.buttons.map((b, i) => <Button key={i} b={b} first={i === 0} onSay={() => (onSay ?? world.say)(b.label, card)} />)}
        </div>
      )}
    </div>
  );
}

/** A card with nothing around it but its title: as an answer in a thread has it. */
export function MadeAnswer({ card, onSay }: { card: MadeCard; onSay: (words: string) => void }) {
  return <section className="made-answer" aria-label={card.title}><h3>{card.title}</h3><MadeBody card={card} onSay={onSay} /></section>;
}
