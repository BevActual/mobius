import { useState } from 'react';
import { isNotesFailure, type ChatMessage } from '@mobius/shared';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { makeTasks } from '../../common/time/make-tasks';
import { Button } from '../../ui';
import { hiddenCalendars } from '../../common/time/calendar-view';
import { callOffer, lasted } from './phone-call';
import './phone-call.css';

/** What was just added from a call, and how to take it out again. */
export interface CallDone { text: string; undo: () => Promise<boolean> }

const CALENDAR = <><rect x="3.500" y="4.500" width="13" height="12" rx="2.500" /><path d="M3.500 8.500h13M7 2.800v3M13 2.800v3" /></>;
const TICK = <><rect x="3.500" y="3.500" width="13" height="13" rx="3.500" /><path d="m7 10.200 2.200 2.200L13.200 8" /></>;
const Icon = ({ children }: { children: React.ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;

/** A call Mobius answered, in the conversation with whoever called: what they wanted, what can be added from it, and what was said. */
export function PhoneCallCard({ m, open, onDone }: { m: ChatMessage; /** What was said shows at once: the newest call's. */ open: boolean; onDone: (done: CallDone | string) => void }) {
  const call = m.call!, { event, task } = callOffer(m);
  const [added, setAdded] = useState<{ event?: boolean; task?: boolean }>({});
  const [busy, setBusy] = useState(false);
  const during = async (run: () => Promise<void>) => { if (busy) return; setBusy(true); try { await run(); } catch { onDone('It could not be added.'); } finally { setBusy(false); } };
  const addEvent = () => during(async () => {
    const { calendar } = window.mobius;
    if (!calendar || !event) return;
    const sources = await calendar.sources();
    const own = isNotesFailure(sources) ? [] : sources.filter((s) => !s.readOnly).map((s) => s.name), hidden = hiddenCalendars();
    const made = await calendar.add(own.find((c) => !hidden.has(c)) ?? own[0] ?? 'Calendar', event.draft);
    if (isNotesFailure(made)) { onDone(made.message); return; }
    setAdded((a) => ({ ...a, event: true }));
    onDone({ text: `Added to ${made.calendar}`, undo: async () => { const gone = !isNotesFailure(await calendar.remove(made.calendar, made.id)); if (gone) setAdded((a) => ({ ...a, event: false })); return gone; } });
  });
  const addTask = () => during(async () => {
    if (!task) return;
    const made = await makeTasks([{ text: task.text, due: task.due, ...(task.time ? { time: task.time } : {}) }]);
    if (made.added.length === 0) { onDone(made.words); return; }
    setAdded((a) => ({ ...a, task: true }));
    onDone({ text: made.words, undo: async () => { const gone = await made.undo(); if (gone) setAdded((a) => ({ ...a, task: false })); return gone; } });
  });
  const offers = [
    event && window.mobius.calendar && !added.event && <Button key="event" kind="primary" icon={<Icon>{CALENDAR}</Icon>} disabled={busy} title="Puts it in your calendar" onClick={() => void addEvent()}>{event.label}</Button>,
    task && window.mobius.tasks && !added.task && <Button key="task" icon={<Icon>{TICK}</Icon>} disabled={busy} title={task.text} onClick={() => void addTask()}>{task.label}</Button>,
  ].filter(Boolean);
  return (
    <section className="messages-call" aria-label={`Call from ${m.author.name}`} data-kind={call.kind}>
      <p className="messages-call-by"><MobiusMark size={14} />{call.kind === 'spam' ? 'Spam' : 'Answered for you'}, {lasted(call.seconds)}</p>
      <h3>{call.title}</h3>
      {call.line && <p className="messages-call-line">{call.line}</p>}
      {offers.length > 0 && <div className="messages-call-acts">{offers}</div>}
      {call.said.length > 1 && (
        <details open={open}>
          <summary>What was said</summary>
          <dl>{call.said.map((l, i) => <div key={i} data-theirs={!l.mobius || undefined}><dt>{l.mobius ? 'Mobius' : m.author.name}</dt><dd>{l.text}</dd></div>)}</dl>
        </details>
      )}
    </section>
  );
}
