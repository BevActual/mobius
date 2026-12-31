import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isNotesFailure, type CalendarEvent, type MailContent } from '@mobius/shared';
import { arrive } from '../../common/basics/arrive';
import { assignToMobius, takeCareAssignment } from '../../common/people/assign';
import { calendarColor, clock, eventsOn, isoDay, localDate } from '../../common/time/calendar-view';
import { formatWith } from '../../common/time/dates';
import { jobFor, madeIn, setJob, targetOf, TAKEN_EVENT, taskId, type Made } from '../../common/between/goes-with';
import { taskLine, useTaskNow, WithRow } from '../../common/between/GoesWith';
import { DaySlice } from '../../common/time/DaySlice';
import { MobiusMark } from '../../common/basics/MobiusMark';
import type { HubTarget } from '../../common/work/search-hub';
import { progressText, STARTING, useTaskProgress } from '../tasks/task-progress';
import { Button } from '../../ui';
import '../../common/between/goes-with.css';

const ORDER = { event: 0, task: 1, doc: 2, note: 3 } as const;
type Open = (target: HubTarget) => void;
type MadeEvent = Extract<Made, { kind: 'event' }>;

/** Which chat is at work on this email, or was last. */
function useJob(item: string): string | null {
  const [job, setJobNow] = useState(() => jobFor(item));
  useEffect(() => {
    const read = () => setJobNow(jobFor(item));
    read();
    window.addEventListener(TAKEN_EVENT, read);
    return () => window.removeEventListener(TAKEN_EVENT, read);
  }, [item]);
  return job;
}

function EventCard({ made, arriving, onOpen }: { made: MadeEvent; /** It is being made now, not read back later. */ arriving: boolean; onOpen: Open }) {
  const day = made.start.slice(0, 10);
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  const [calendars, setCalendars] = useState<string[]>([]);
  useEffect(() => {
    const api = window.mobius.calendar;
    if (!api) return undefined;
    let live = true;
    const read = () => void Promise.all([api.events(day, day), api.sources()]).then(([list, from]) => {
      if (!live) return;
      setEvents(isNotesFailure(list) ? [] : eventsOn(list, localDate(day)));
      if (!isNotesFailure(from)) setCalendars(from.map((c) => c.name));
    }).catch(() => undefined);
    read();
    const off = api.onChanged(read);
    return () => { live = false; off(); };
  }, [day]);
  // Its id comes with the finished answer; until then it is the one with its name at its time.
  const now = events?.find((e) => (made.id ? e.id === made.id : e.title === made.title && e.start === made.start));
  // Taken out or moved to another day since: nothing to show here. (Just made, the day may be read before it is in it.)
  if (events && !now && !made.suggested && !arriving) return null;
  const shown = now ?? { id: made.id || 'new', calendar: made.calendar, title: made.title, start: made.start, end: made.start, allDay: !made.start.includes('T'), location: '', notes: '', repeats: false };
  const date = formatWith(localDate(day), { weekday: 'long', month: 'short', day: 'numeric' });
  const when = shown.allDay ? date : `${date}, ${clock(shown.start)}${shown.end > shown.start ? ` to ${clock(shown.end)}` : ''}`;
  return (
    <div className="taken-care-card" data-event>
      <WithRow app="calendar" title={shown.title} line={made.suggested ? `Suggested: ${when}` : when} onOpen={() => onOpen({ app: 'calendar', date: day, ...(now ? { event: now.id } : {}) })} />
      {now && !now.allDay && <DaySlice day={localDate(isoDay(localDate(day)))} others={events!.filter((e) => e.id !== now.id)} mine={now} color={(e) => calendarColor(calendars, e.calendar)} arriving={arriving} />}
    </div>
  );
}

function TaskCard({ made, arriving, onOpen }: { made: Extract<Made, { kind: 'task' }>; /** It is being made now, not read back later. */ arriving: boolean; onOpen: Open }) {
  const id = taskId(made.list, made.text);
  const read = useTaskNow(id);
  // Gone since: nothing to show here. (Just made, its list may be read before it is in it.)
  if (read === null && !arriving) return null;
  const task = read ?? undefined;
  return <div className="taken-care-card"><WithRow app="tasks" title={made.text} line={taskLine(id, task)} done={task?.done === true} onOpen={() => onOpen(targetOf({ kind: 'task', id, title: made.text })!)} /></div>;
}

/**
 * Take care of this, under an email: Mobius makes the event, the tasks and the document it asks for, in the background,
 * and each stands here as it is made. Nothing is sent, and Undo takes all of it back.
 */
export function TakenCare({ content, onOpen }: { content: MailContent; onOpen: Open }) {
  const item = `mail:${content.id}`;
  const job = useJob(item);
  const progress = useTaskProgress(job ? [job] : [])[job ?? ''];
  /** Null until it has been read. */
  const [busy, setBusy] = useState<boolean | null>(null);
  // A job started while this email is open: at work from the tap, before the core lists its chat.
  const first = useRef(job);
  const started = job !== first.current;
  const [failed, setFailed] = useState(false);
  const [made, setMade] = useState<Made[]>([]);
  const [undoing, setUndoing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const read = useCallback(async () => {
    if (!job) { setMade([]); setBusy(null); setFailed(false); return; }
    const [list, history] = await Promise.all([window.mobius.agent.conversations().catch(() => []), window.mobius.agent.history(job).catch(() => [])]);
    const chat = list.find((c) => c.id === job);
    if (jobFor(item) !== job) return;
    setBusy(chat?.activity === 'working' || chat?.activity === 'needs_you' || (started && chat?.activity !== 'failed' && !history.some((m) => m.role === 'assistant')));
    setFailed(chat?.activity === 'failed');
    // The event leads, then what is to do for it, then what to read.
    setMade(madeIn(history).sort((a, b) => ORDER[a.kind] - ORDER[b.kind]));
  }, [item, job, started]);
  useEffect(() => { setProblem(null); void read(); }, [read]);
  // Each step as it lands, so the cards come one by one.
  useEffect(() => {
    if (!job) return undefined;
    return window.mobius.agent.onNotification((n) => {
      if (n.method === 'agent.event' && n.params.conversation === job && ['tool_result', 'done', 'failed', 'cancelled'].includes(n.params.event.kind)) void read();
    });
  }, [job, read]);
  // Each card is seen arriving as it is made; those of a job from before are simply there.
  const cards = useRef<HTMLDivElement>(null);
  const stood = useRef<ReadonlySet<Element> | null>(null);
  useLayoutEffect(() => {
    if (!job || (busy === null && !started)) { stood.current = null; return; }
    const now = [...(cards.current?.children ?? [])];
    const before = stood.current;
    stood.current = new Set(now);
    if (before || started) arrive(now.filter((el) => !before?.has(el)), 'card');
  });
  if (!job) {
    return content.id.split('/')[1] === 'sent' ? null : (
      <div className="taken-care"><div className="taken-care-foot"><Button icon={<MobiusMark size={14} />} title="Mobius adds what this email asks for to your calendar, tasks and docs. Nothing is sent." onClick={() => assignToMobius(takeCareAssignment(content))}>Take care of this</Button></div></div>
    );
  }
  if (busy === null && !started) return null;
  const working = busy !== false;
  const undo = async () => {
    setUndoing(true);
    setProblem(null);
    const got = await window.mobius.changes.undo(job).catch(() => ({ ok: false as const, error: 'That could not be put back.' }));
    setUndoing(false);
    if (!got.ok) setProblem(got.error); else if (got.said) setProblem(got.said); else setJob(item, null);
  };
  const said = working ? progressText(progress ?? { ...STARTING, label: 'Working on it' }) : failed ? 'This did not finish.' : made.length === 0 ? 'Nothing to add from this email.' : 'Done from this email. Nothing was sent.';
  return (
    <section className="taken-care" aria-label="What Mobius made from this email">
      {made.length > 0 && (
        <div ref={cards} className="taken-care-cards">
          {made.map((m) => m.kind === 'event' ? <EventCard key={`event ${m.title} ${m.start}`} made={m} arriving={working || started} onOpen={onOpen} />
            : m.kind === 'task' ? <TaskCard key={`task ${m.list}/${m.text}`} made={m} arriving={working || started} onOpen={onOpen} />
              : <div key={m.path} className="taken-care-card"><WithRow app={m.kind === 'doc' ? 'docs' : 'notes'} title={m.title} line={m.kind === 'doc' ? 'Document' : 'Note'} onOpen={() => onOpen(targetOf({ kind: m.kind, id: m.path, title: m.title })!)} /></div>)}
        </div>
      )}
      <div className="taken-care-foot">
        {working && <MobiusMark size={14} turning />}
        {problem ? <span role="alert">{problem}</span> : <span role="status">{said}</span>}
        {(working || failed || made.length === 0) && <Button onClick={() => onOpen({ app: 'agent', conversation: job })}>Open the thread</Button>}
        {!working && made.length > 0 && <Button disabled={undoing} onClick={() => void undo()}>{made.length > 1 ? 'Undo all' : 'Undo'}</Button>}
        {!working && failed && <Button onClick={() => assignToMobius(takeCareAssignment(content))}>Try again</Button>}
      </div>
    </section>
  );
}
