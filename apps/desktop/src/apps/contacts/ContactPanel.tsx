import { useCallback, useEffect, useState } from 'react';
import { isNotesFailure, type CalendarEvent, type Contact, type ContactValue, type MailMessage, type MailPerson } from '@mobius/shared';
import { addPerson, findPerson, type Known, type PersonMet } from '../../add-person';
import { Face } from '../../Face';
import { isoDay, localDate } from '../calendar/calendar-view';
import { Button, TextField } from '../../ui';

/** The last few messages from someone, newest first: what a person card shows under their details. */
export function recentFrom(messages: readonly MailMessage[], email: string, limit = 5): MailMessage[] {
  const who = email.trim().toLowerCase();
  if (!who) return [];
  return messages.filter((m) => m.from.email.toLowerCase() === who).sort((a, b) => b.dateMs - a.dateMs).slice(0, limit);
}

/** Events with someone (invited or inviting) from now on, soonest first: what a person card shows as Meetings. */
export function meetingsWith(events: readonly CalendarEvent[], email: string, now: Date, limit = 5): CalendarEvent[] {
  const who = email.trim().toLowerCase();
  if (!who) return [];
  const has = (e: CalendarEvent) => (e.attendees ?? []).some((p) => p.email.toLowerCase() === who) || e.organizer?.email.toLowerCase() === who;
  return events.filter((e) => has(e) && localDate(e.end).getTime() >= now.getTime()).sort((a, b) => localDate(a.start).getTime() - localDate(b.start).getTime()).slice(0, limit);
}

/** The next 60 days' events with someone, read from the calendars; empty where there are none. */
export function useMeetingsWith(email: string): CalendarEvent[] {
  const [found, setFound] = useState<CalendarEvent[]>([]);
  useEffect(() => {
    const cal = window.mobius.calendar;
    if (!cal || !email) { setFound([]); return undefined; }
    let live = true;
    const now = new Date();
    void cal.events(isoDay(now), isoDay(new Date(now.getTime() + 60 * 86_400_000))).then((events) => {
      if (live && !isNotesFailure(events)) setFound(meetingsWith(events, email, now));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [email]);
  return found;
}

/** Whether Contacts has someone, kept current when an address book changes. */
export function useKnownPerson(met: PersonMet | null): [Known, () => void] {
  const [known, setKnown] = useState<Known>({ state: 'loading' });
  const [again, setAgain] = useState(0);
  const name = met?.name ?? '';
  const email = met?.email ?? '';
  useEffect(() => { setKnown({ state: 'loading' }); }, [name, email]);
  useEffect(() => {
    if (!name && !email) { setKnown({ state: 'unavailable' }); return undefined; }
    let live = true;
    const read = () => void findPerson({ name, email }).then((k) => { if (live) setKnown(k); });
    read();
    const off = window.mobius.contacts?.onChanged(read);
    return () => { live = false; off?.(); };
  }, [name, email, again]);
  return [known, useCallback(() => setAgain((n) => n + 1), [])];
}

/**
 * Add to contacts, for someone met in another app. A card with their name but another address may be theirs, so that
 * is asked rather than guessed. With no address, as from a chat, there is room to type one or a phone number.
 */
export function AddPerson({ met, known, onAdded }: { met: PersonMet; known: Known; onAdded?: (contact: Contact) => void }) {
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => { setEmail(''); setPhone(''); setProblem(''); }, [met.name, met.email]);
  if (known.state !== 'unknown' && known.state !== 'namesake') return null;
  const add = async (onto?: Contact) => {
    setBusy(true);
    setProblem('');
    const done = await addPerson({ name: met.name, email: met.email || email.trim(), phone: met.phone ?? (phone.trim() ? { value: phone.trim(), label: '' } : null) }, onto);
    setBusy(false);
    if (typeof done === 'string') setProblem(done); else onAdded?.(done.contact);
  };
  return (
    <form className="contact-adding" aria-label="Add to contacts" onSubmit={(e) => { e.preventDefault(); void add(known.state === 'namesake' ? known.contact : undefined); }}>
      {known.state === 'namesake' && <p className="contact-note">{known.contact.name} is in your contacts{known.contact.emails[0] ? ` with ${known.contact.emails[0].value}` : ' without an email address'}. Is this the same person?</p>}
      {!met.email && (
        <>
          <TextField label="Email" type="email" value={email} onChange={setEmail} />
          <TextField label="Phone" type="tel" value={phone} onChange={setPhone} />
        </>
      )}
      <div className="contact-adding-row">
        <Button kind="primary" type="submit" disabled={busy}>{known.state === 'namesake' ? 'Add to their card' : 'Add to contacts'}</Button>
        {known.state === 'namesake' && <Button disabled={busy} onClick={() => void add()}>Someone new</Button>}
      </div>
      {problem && <p className="contact-problem" role="alert">{problem}</p>}
    </form>
  );
}

/**
 * The person card: someone as Contacts has them, or Add to contacts, then their coming meetings and recent mail. Mail
 * shows it from a sender's name, Calendar from a guest's and Messages from a writer's. The Contacts app shows the whole
 * book; this card shows a person where you meet them.
 */
export function ContactPanel({ person, phone = null, on, messages = [], onOpen, onOpenEvent, onOpenCard, empty = 'Open a message to see who it is from.' }: {
  /** With no email they are looked for by their exact name. */
  person: MailPerson | null;
  /** A number they gave, added with them (the one in an email's signature). */
  phone?: ContactValue | null;
  /** Where they are met when there is no address to show: "On Slack". */
  on?: string;
  messages?: readonly MailMessage[]; onOpen?: (id: string) => void;
  /** Opens one of their meetings; without it, the meetings are listed but not links. */
  onOpenEvent?: (event: CalendarEvent) => void;
  /** Opens their card in Contacts. */
  onOpenCard?: (contact: Contact) => void;
  /** What shows with nobody picked. */
  empty?: string;
}) {
  const [known, look] = useKnownPerson(person);
  const c = known.state === 'known' ? known.contact : null;
  const email = person?.email || c?.emails[0]?.value || '';
  const meetings = useMeetingsWith(email);
  if (!person) return <p className="contact-empty">{empty}</p>;
  const recent = recentFrom(messages, email);
  const name = c?.name || person.name || email;
  const phones = c ? c.phones : phone ? [phone] : [];
  return (
    <div className="contact-card" aria-label="Contact">
      <div className="contact-head">
        <Face name={name} photo={c?.photo ?? ''} size={40} />
        <div className="contact-who">
          <strong className="contact-name">{name}</strong>
          {c && (c.title || c.org) ? <span className="contact-org">{[c.title, c.org].filter(Boolean).join(', ')}</span> : on && <span className="contact-org">{on}</span>}
        </div>
      </div>
      <dl className="contact-fields">
        {(c ? c.emails : email ? [{ value: email, label: '' }] : []).map((e) => (
          <div key={`e:${e.value}`}><dt>{e.label || 'Email'}</dt><dd>{e.value}</dd></div>
        ))}
        {phones.map((p) => <div key={`p:${p.value}`}><dt>{p.label || 'Phone'}</dt><dd>{p.value}</dd></div>)}
        {c?.birthday && <div><dt>Birthday</dt><dd>{c.birthday}</dd></div>}
      </dl>
      {c?.note && <p className="contact-note">{c.note}</p>}
      {known.state === 'unknown' && <p className="contact-note">Not in your contacts.</p>}
      <AddPerson met={{ ...person, phone }} known={known} onAdded={look} />
      {c && onOpenCard && <Button className="contact-add" onClick={() => onOpenCard(c)}>Open card</Button>}
      {meetings.length > 0 && (
        <section className="contact-recent" aria-label={`Meetings with ${name}`}>
          <h3 className="contact-recent-title">Meetings</h3>
          {meetings.map((e) => {
            const when = localDate(e.start).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
            const inner = <><span className="contact-recent-subject">{e.title || '(no title)'}</span><span className="contact-recent-when">{when}</span></>;
            return onOpenEvent
              ? <button key={`${e.calendar}/${e.id}/${e.start}`} type="button" className="contact-recent-row" onClick={() => onOpenEvent(e)}>{inner}</button>
              : <div key={`${e.calendar}/${e.id}/${e.start}`} className="contact-recent-row">{inner}</div>;
          })}
        </section>
      )}
      {recent.length > 0 && (
        <section className="contact-recent" aria-label={`Recent mail from ${name}`}>
          <h3 className="contact-recent-title">Recent mail</h3>
          {recent.map((m) => (
            <button key={m.id} type="button" className="contact-recent-row" onClick={() => onOpen?.(m.id)}>
              <span className="contact-recent-subject">{m.subject || '(no subject)'}</span>
              <span className="contact-recent-when">{new Date(m.dateMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
            </button>
          ))}
        </section>
      )}
    </div>
  );
}

/** The address being typed: what follows the last comma in an address field, and what comes before it. */
export function lastAddress(value: string): { before: string; typing: string } {
  const cut = value.lastIndexOf(',');
  return cut < 0 ? { before: '', typing: value.trim() } : { before: `${value.slice(0, cut + 1)} `.replace(/\s+$/, ' '), typing: value.slice(cut + 1).trim() };
}

/** How a contact is written into an address field: `Name <email>`, or the address alone. */
export const addressOf = (name: string, email: string) => (name && name !== email ? `${name} <${email}>` : email);

type Written = { email: string; name: string };
/** The people you have written to, from Mail: asked for once, and again after Mail changes. */
let written: Promise<Written[]> | null = null;
function peopleWritten(): Promise<Written[]> {
  written ??= (window.mobius.mail?.correspondents?.() ?? Promise.resolve([])).then((got) => (Array.isArray(got) ? got : []), () => []);
  return written;
}

/** Who fits the words typed, each as `Name <email>`: people in Contacts first, then others you have written to. */
export function addressesFor(typing: string, people: readonly Contact[], wrote: readonly Written[], limit = 8): string[] {
  const words = typing.toLowerCase().split(/\s+/).filter(Boolean);
  const theirs = people.flatMap((p) => p.emails.map((e) => ({ name: p.name, email: e.value })));
  const has = new Set(theirs.map((p) => p.email.toLowerCase()));
  const others = wrote.filter((p) => !has.has(p.email.toLowerCase()) && words.every((w) => `${p.name} ${p.email}`.toLowerCase().includes(w)));
  return [...theirs, ...others.slice(0, limit)].map((p) => addressOf(p.name, p.email));
}

/**
 * Names as an address is typed (docs/design/contacts-app.md), from Contacts and the people you have written to: the
 * whole field as it would read with each match in place of the address being typed, for a native `<datalist>`.
 */
export function useAddressSuggestions(value: string): string[] {
  const [found, setFound] = useState<string[]>([]);
  const { before, typing } = lastAddress(value);
  useEffect(() => { written = null; return window.mobius.mail?.onChanged(() => { written = null; }); }, []);
  useEffect(() => {
    const book = window.mobius.contacts;
    if (typing.length < 2 || (typing.includes('@') && typing.includes('>'))) { setFound([]); return undefined; }
    let live = true;
    const t = window.setTimeout(() => void Promise.all([book ? book.search(typing, 8).catch(() => []) : [], peopleWritten()]).then(([people, wrote]) => {
      if (live) setFound(addressesFor(typing, isNotesFailure(people) ? [] : people, wrote).map((a) => before + a));
    }), 120);
    return () => { live = false; window.clearTimeout(t); };
  }, [before, typing]);
  return found;
}
