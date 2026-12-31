import { useEffect, useState } from 'react';
import { isNotesFailure, type MailContent, type MailInvite, type MailInviteAnswer } from '@mobius/shared';
import { localDate } from '../../common/time/calendar-view';
import { formatWith } from '../../common/time/dates';
import type { MailState } from './useMail';

/** When an invitation is, in words: "Thu 12 Nov, 14:00 to 15:00", or the day (or days) for a whole-day one. */
export function inviteWhen(start: string, end: string): string {
  const a = localDate(start);
  const day = (d: Date) => formatWith(d.getTime(), { weekday: 'short', day: 'numeric', month: 'short' });
  if (!start.includes('T')) {
    const last = new Date(localDate(end).getTime() - 86_400_000);
    return last.getTime() > a.getTime() ? `${day(a)} to ${day(last)}` : day(a);
  }
  const b = localDate(end);
  const time = (d: Date) => formatWith(d.getTime(), { hour: 'numeric', minute: '2-digit' });
  return a.toDateString() === b.toDateString() ? `${day(a)}, ${time(a)} to ${time(b)}` : `${day(a)}, ${time(a)} to ${day(b)}, ${time(b)}`;
}

const ANSWERS: { id: MailInviteAnswer; label: string; said: string }[] = [
  { id: 'accepted', label: 'Accept', said: 'You accepted. It’s in your Calendar.' },
  { id: 'tentative', label: 'Maybe', said: 'You said maybe. It’s in your Calendar.' },
  { id: 'declined', label: 'Decline', said: 'You declined.' },
];

/**
 * A calendar invitation in the message, as Gmail and Superhuman show one: what, when, where and who, with Accept,
 * Maybe and Decline. An answer tells the organizer and puts it in the Calendar (or takes it out); it can be changed.
 */
export function Invite({ mail, content, invite }: { mail: MailState; content: MailContent; invite: MailInvite }) {
  const [answer, setAnswer] = useState<MailInviteAnswer | null>(invite.answer);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { setAnswer(invite.answer); setProblem(null); }, [content.id, invite.answer]);
  const api = window.mobius.mail;
  const go = async (a: MailInviteAnswer) => {
    if (!api?.answerInvite || busy) return;
    setBusy(true);
    const got = await api.answerInvite(content.id, a);
    setBusy(false);
    if (isNotesFailure(got)) { setProblem(got.message); return; }
    setProblem(null);
    setAnswer(a);
    void mail.refresh();
  };
  const cancelled = invite.method === 'cancel';
  const who = invite.organizer ? invite.organizer.name || invite.organizer.email : null;
  return (
    <section className="mail-invite" aria-label={`Invitation: ${invite.title}`} data-cancelled={cancelled || undefined}>
      <svg className="mail-invite-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10v9H3zM3 7h10M6 3v3M10 3v3" /></svg>
      <div className="mail-invite-what">
        <b>{invite.title || '(no title)'}</b>
        <span>{inviteWhen(invite.start, invite.end)}{invite.location ? ` · ${invite.location}` : ''}</span>
        {who && <span className="mail-invite-who">From {who}{invite.others > 0 ? `, with ${invite.others} other${invite.others === 1 ? '' : 's'}` : ''}</span>}
        {cancelled ? <span className="mail-invite-said" role="status">This was called off.</span>
          : answer && <span className="mail-invite-said" role="status">{ANSWERS.find((x) => x.id === answer)!.said}</span>}
        {problem && <span className="mail-invite-problem" role="alert">{problem}</span>}
      </div>
      {!cancelled && api?.answerInvite && (
        <div className="mail-invite-answers" role="group" aria-label="Your answer" title={who ? `${who} is told your answer` : undefined}>
          {ANSWERS.map((x) => <button key={x.id} type="button" className="btn" aria-pressed={answer === x.id} disabled={busy} onClick={() => void go(x.id)}>{x.label}</button>)}
        </div>
      )}
    </section>
  );
}
