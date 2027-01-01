import type { CalendarEvent } from '@mobius/shared';
import { APP_ICONS } from '../../common/basics/Rail';
import { eventWhen, whenLabel } from '../../common/time/home-view';
import { useFollowUps, waitingOn } from './mail-follow-ups';
import type { MailState } from './useMail';

/**
 * Mail with nothing open, on the one-row bar (docs/design/guide.md, Empty pages): what the day holds, so the page is
 * worth looking at. The email that asks for an answer, what is still on today, and who has not answered. Each row goes
 * there.
 */
const MOST = 3;
const nameOf = (p: { name: string; email: string }) => p.name || p.email;

export function MailDay({ mail, today, onEvent }: { mail: MailState; today: readonly CalendarEvent[]; onEvent: (e: CalendarEvent) => void }) {
  const follow = useFollowUps();
  const now = new Date();
  const drafted = new Set(mail.drafts.filter((d) => d.by === 'mobius' && d.replyTo).map((d) => d.replyTo));
  // In the one list they stand first already.
  const asks = mail.asks > 0 ? [] : mail.rows.map((t) => t.latest).filter((m) => m.box === 'inbox' && !m.archived && (m.needsReply || drafted.has(m.id))).slice(0, MOST);
  const waiting = follow.list.filter((f) => f.status !== 'replied').slice(0, MOST);
  const events = today.slice(0, MOST);
  const icon = (app: 'mail' | 'calendar') => <svg viewBox="0 0 20 20" aria-hidden="true" className="desk-glyph" data-app={app}>{APP_ICONS[app]}</svg>;
  if (asks.length + waiting.length + events.length === 0) return <p className="mail-reading-idle">Choose a message to read it here</p>;
  return (
    <section className="mail-day" aria-label="Your day">
      <h2>Your day</h2>
      {asks.length > 0 && <Group label="Answer">{asks.map((m) => (
        <Line key={m.id} icon={icon('mail')} name={m.subject || '(no subject)'} text={`${nameOf(m.from)}${drafted.has(m.id) ? ' · Mobius drafted a reply' : ''}`} run={() => void mail.read(m.id)} />
      ))}</Group>}
      {events.length > 0 && <Group label="Still today">{events.map((e) => (
        <Line key={`${e.id}${e.start}`} icon={icon('calendar')} name={e.title || 'Event'} text={e.location ?? ''} when={eventWhen(e, now)} run={() => onEvent(e)} />
      ))}</Group>}
      {waiting.length > 0 && <Group label="Waiting for a reply">{waiting.map((f) => (
        <Line key={f.messageId} icon={icon('mail')} name={f.subject || '(no subject)'} text={waitingOn(f.to)} when={whenLabel(new Date(f.sentMs), now)} disabled={!f.sentId} run={() => { if (f.sentId) void mail.read(f.sentId); }} />
      ))}</Group>}
    </section>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return <div role="group" aria-label={label}><h3>{label}</h3><ul>{children}</ul></div>;
}

function Line({ icon, name, text, when, disabled = false, run }: { icon: React.ReactNode; name: string; text: string; when?: string; disabled?: boolean; run: () => void }) {
  return (
    <li><button type="button" disabled={disabled} onClick={run}>
      {icon}<span className="mail-day-what"><span className="mail-day-name">{name}</span>{text && <span className="mail-day-text">{text}</span>}</span>
      {when && <span className="mail-day-when">{when}</span>}
    </button></li>
  );
}
