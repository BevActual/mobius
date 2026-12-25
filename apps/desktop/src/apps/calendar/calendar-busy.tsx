import { useEffect, useMemo, useState } from 'react';
import { isNotesFailure, type ServerTeamPerson, type TeamBusy } from '@mobius/shared';
import { addDays, clock, hourLabel, isoDay, isoTime, localDate } from '../../common/time/calendar-view';
import { formatWith } from '../../common/time/dates';
import { Button, Dialog } from '../../ui';

/**
 * Free/busy for team calendars (docs/design/mobius-team-calendars.md, K2): when people in the team are busy, never
 * what they are doing. A new or changed event says who is busy at its time, and Find a time shows the day for everyone
 * invited, with the times all of them are free to pick.
 */

/** Everyone in the team, and which of them is this person; null where this computer is not in a team. */
export function useTeamPeople(): { people: ServerTeamPerson[]; me: string } | null {
  const [got, setGot] = useState<{ people: ServerTeamPerson[]; me: string } | null>(null);
  useEffect(() => {
    const sync = window.mobius?.serverSync;
    if (!sync?.teamPeople || !sync.team || !window.mobius?.calendar?.freeBusy) return undefined;
    let live = true;
    void Promise.all([sync.team().catch(() => null), sync.teamPeople().catch(() => null)]).then(([team, people]) => {
      if (!live || !team || !('team' in team) || !team.team || !people || !('people' in people)) return;
      setGot({ people: people.people, me: team.team.you.id });
    });
    return () => { live = false; };
  }, []);
  return got;
}

/** The team people an event is for: this person, then those invited by an address the team knows, in that order. */
export function teamInvited(team: { people: readonly ServerTeamPerson[]; me: string }, emails: readonly string[]): ServerTeamPerson[] {
  const me = team.people.find((p) => p.id === team.me);
  const wanted = new Set(emails.map((e) => e.trim().toLowerCase()));
  const others = team.people.filter((p) => p.id !== team.me && wanted.has(p.email.trim().toLowerCase()));
  return me ? [me, ...others] : others;
}

/** Whether someone is busy at any moment between two times (ms). Touching ends are not a clash. */
export const busyBetween = (busy: TeamBusy['busy'], start: number, end: number) => busy.some((b) => b.start < end && b.end > start);

/**
 * The starts (ms) between `from` and `to`, every `step`, at which an event `length` long fits with everyone free.
 */
export function freeStarts(all: readonly TeamBusy[], from: number, to: number, length: number, step = 30 * 60_000): number[] {
  const out: number[] = [];
  for (let at = from; at + length <= to; at += step) {
    if (!all.some((p) => busyBetween(p.busy, at, at + length))) out.push(at);
  }
  return out;
}

/** Who of `people` is busy between two times, by name, for one line under Invite. */
export function busyNames(people: readonly ServerTeamPerson[], all: readonly TeamBusy[], start: number, end: number, me: string): string[] {
  return people.filter((p) => busyBetween(all.find((b) => b.account === p.id)?.busy ?? [], start, end)).map((p) => (p.id === me ? 'You' : p.name));
}

/** Busy times for these accounts on one day, read again when the people or the day change. */
export function useBusy(accounts: readonly string[], day: string): TeamBusy[] | null {
  const [got, setGot] = useState<TeamBusy[] | null>(null);
  const key = `${accounts.join(',')}|${day}`;
  useEffect(() => {
    const ask = window.mobius?.calendar?.freeBusy;
    if (!ask || accounts.length === 0 || !day) { setGot(null); return undefined; }
    let live = true;
    const from = localDate(day).getTime();
    void ask([...accounts], from, addDays(localDate(day), 1).getTime()).then((r) => { if (live) setGot(isNotesFailure(r) ? null : r); }, () => { if (live) setGot(null); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return got;
}

const FIRST_HOUR = 7;
const LAST_HOUR = 21;

/** The day for everyone invited: each person's busy times on a line, and the times all of them are free, to pick. */
export function FindTime({ people, me, day: startDay, minutes, onPick, onClose }: {
  people: readonly ServerTeamPerson[];
  me: string;
  day: string;
  /** How long the event is. */
  minutes: number;
  /** A free start chosen: the event moves there, keeping its length. */
  onPick: (start: string) => void;
  onClose: () => void;
}) {
  const [day, setDay] = useState(startDay);
  const all = useBusy(people.map((p) => p.id), day);
  const from = localDate(`${day}T${String(FIRST_HOUR).padStart(2, '0')}:00`).getTime();
  const to = localDate(`${day}T${LAST_HOUR}:00`).getTime();
  const span = to - from;
  const length = Math.max(15, minutes) * 60_000;
  // Never a time already gone: today's starts begin at the next half hour.
  const half = 30 * 60_000;
  const soonest = Math.max(from, Math.ceil(Date.now() / half) * half);
  const free = useMemo(() => (all && soonest < to ? freeStarts(all, soonest, to, length) : []), [all, soonest, to, length]);
  const bar = (start: number, end: number) => ({ left: `${(Math.max(start, from) - from) / span * 100}%`, width: `${(Math.min(end, to) - Math.max(start, from)) / span * 100}%` });
  // Every other hour is named, so the names never run into each other.
  const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => FIRST_HOUR + i).filter((h) => (h - FIRST_HOUR) % 2 === 0);
  const step = (by: number) => setDay(isoDay(addDays(localDate(day), by)));
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Find a time" wide className="cal-find"
      description={`When ${people.length === 1 ? 'you are' : 'everyone invited is'} free for ${minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`}. Only busy times are shared, never what they are.`}
      actions={<Button onClick={onClose}>Cancel</Button>}>
      <div className="cal-find-day">
        <button type="button" className="strip-btn" aria-label="Day before" onClick={() => step(-1)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5" /></svg></button>
        <span className="cal-find-date">{formatWith(localDate(day), { weekday: 'long', month: 'long', day: 'numeric' })}</span>
        <button type="button" className="strip-btn" aria-label="Day after" onClick={() => step(1)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5" /></svg></button>
      </div>
      <div className="cal-find-grid">
        <div className="cal-find-row cal-find-hours" aria-hidden="true">
          <span />
          <span className="cal-find-track">{hours.map((h) => <span key={h} className="cal-find-hour" style={{ left: `${(h - FIRST_HOUR) / (LAST_HOUR - FIRST_HOUR) * 100}%` }}>{hourLabel(h)}</span>)}</span>
        </div>
        {people.map((p) => {
          const busy = all?.find((b) => b.account === p.id)?.busy.filter((b) => b.end > from && b.start < to) ?? [];
          return (
            <div key={p.id} className="cal-find-row" role="group" aria-label={`${p.id === me ? 'You' : p.name}: ${all === null ? 'reading' : busy.length === 0 ? 'free all day' : `busy ${busy.map((b) => `${clock(isoTime(new Date(b.start)))}–${clock(isoTime(new Date(b.end)))}`).join(', ')}`}`}>
              <span className="cal-find-name">{p.id === me ? 'You' : p.name}</span>
              <span className="cal-find-track">{busy.map((b) => <span key={`${b.start}-${b.end}`} className="cal-find-busy" style={bar(b.start, b.end)} />)}</span>
            </div>
          );
        })}
      </div>
      <div className="cal-find-free" role="group" aria-label="Free for everyone">
        {all === null ? <p className="cal-find-note">Reading busy times…</p>
          : free.length === 0 ? <p className="cal-find-note">{soonest >= to ? 'That day is over. Try another day.' : 'No time that day suits everyone. Try another day.'}</p>
          : free.map((at) => {
            const words = `${clock(isoTime(new Date(at)))}–${clock(isoTime(new Date(at + length)))}`;
            return <button key={at} type="button" className="cal-find-slot" aria-label={words} onClick={() => onPick(isoTime(new Date(at)))}>{clock(isoTime(new Date(at)))}</button>;
          })}
      </div>
    </Dialog>
  );
}
