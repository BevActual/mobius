/** What a person's card is made of, whichever way it is drawn: the marks, the face and the details. */
import type { ReactNode } from 'react';
import type { Contact } from '@mobius/shared';
import { birthdayWords, daysToBirthday, turning, yearsOn } from '../../common/people/contacts-logic';
import { Face } from '../../common/people/Face';

export const ICON = {
  person: <><circle cx="10" cy="7" r="3" /><path d="M4 16.5c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5" /><path d="M15.5 3.5v4M13.5 5.5h4" /></>,
  bringIn: <><path d="M10 3v9M6.5 8.5 10 12l3.5-3.5" /><path d="M4 13.5V16h12v-2.5" /></>,
  exportCards: <><path d="M10 12V3M6.5 6.5 10 3l3.5 3.5" /><path d="M4 13.5V16h12v-2.5" /></>,
  plus: <path d="M10 5v10M5 10h10" />,
  mail: <><rect x="3" y="5" width="14" height="10.5" rx="2" /><path d="m3.5 6.5 6.5 5 6.5-5" /></>,
  phone: <path d="M5 3.5h2.5l1.2 3.3-1.7 1.2a9 9 0 0 0 5 5l1.2-1.7 3.3 1.2V15a1.8 1.8 0 0 1-1.8 1.8A12 12 0 0 1 3.2 5.3 1.8 1.8 0 0 1 5 3.5z" />,
  meet: <><rect x="3.5" y="4.5" width="13" height="12" rx="2" /><path d="M3.5 8.5h13M7 3v3M13 3v3M10 10.5v4M8 12.5h4" /></>,
  web: <><circle cx="10" cy="10" r="6.5" /><path d="M3.5 10h13M10 3.5c4 4 4 9 0 13M10 3.5c-4 4-4 9 0 13" /></>,
  gift: <><path d="M4 9.5h12V16H4zM3.5 6.5h13v3h-13zM10 6.5V16" /><path d="M10 6.5C8 6.5 6.5 5.5 6.5 4.3S9 2.8 10 6.5c1-3.7 3.5-3.4 3.5-2.2S12 6.5 10 6.5z" /></>,
};
export const svg = (d: ReactNode) => <svg viewBox="0 0 20 20" aria-hidden="true">{d}</svg>;

export const labelWords = (label: string, fallback: string) => (label ? label.charAt(0).toUpperCase() + label.slice(1) : fallback);

/** A round mark: the card's photo, else the name's initials on a colour of its own. */
export const Avatar = ({ c, size }: { c: Pick<Contact, 'name' | 'photo'>; size?: number }) => <Face name={c.name} photo={c.photo} size={size} className="ct-avatar" />;

/** Every way to reach them and every day to remember, each address and number to press. */
export function Details({ p, now, people, onPick, onEmail, onCall, children }: {
  p: Contact; now: Date; people: readonly Contact[]; onPick: (p: Contact) => void; onEmail: (a: string) => void; onCall: (phone: string) => void;
  /** More of them, before the address book. */ children?: ReactNode;
}) {
  const days = daysToBirthday(p.birthday, now);
  const age = turning(p.birthday, now);
  return (
    <dl className="ct-fields">
      {p.emails.map((e) => <div key={`e:${e.value}`}><dt>{labelWords(e.label, 'Email')}</dt><dd><button type="button" className="ct-link" onClick={() => onEmail(e.value)}>{e.value}</button></dd></div>)}
      {p.phones.map((t) => <div key={`p:${t.value}`}><dt>{labelWords(t.label, 'Phone')}</dt><dd><button type="button" className="ct-link" title="Call" onClick={() => onCall(t.value)}>{t.value}</button></dd></div>)}
      {p.addresses.map((a) => <div key={`a:${a.value}`}><dt>{labelWords(a.label, 'Address')}</dt><dd className="ct-address">{a.value}</dd></div>)}
      {p.urls.map((u) => <div key={`u:${u.value}`}><dt>{labelWords(u.label, 'Website')}</dt><dd><a className="ct-link" href={u.value} target="_blank" rel="noreferrer noopener">{u.value.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></dd></div>)}
      {p.birthday && <div><dt>Birthday</dt><dd>{birthdayWords(p.birthday)}{days !== null && days <= 30 && <span className="ct-soon">{days === 0 ? ' · today' : ` · in ${days} day${days === 1 ? '' : 's'}`}{age ? `, turning ${age}` : ''}</span>}</dd></div>}
      {p.anniversary && <div><dt>Anniversary</dt><dd>{birthdayWords(p.anniversary)}{(() => { const d = daysToBirthday(p.anniversary, now); const y = yearsOn(p.anniversary, now); return d !== null && d <= 30 ? <span className="ct-soon">{d === 0 ? ' · today' : ` · in ${d} day${d === 1 ? '' : 's'}`}{y ? `, ${y} year${y === 1 ? '' : 's'}` : ''}</span> : null; })()}</dd></div>}
      {(p.related ?? []).map((r) => {
        const them = people.find((o) => o !== p && o.name.trim().toLowerCase() === r.value.trim().toLowerCase());
        return <div key={`r:${r.label}:${r.value}`}><dt>{labelWords(r.label, 'Related')}</dt><dd>{them ? <button type="button" className="ct-link" onClick={() => onPick(them)}>{r.value}</button> : r.value}</dd></div>;
      })}
      {children}
      <div><dt>Address book</dt><dd>{p.book}</dd></div>
    </dl>
  );
}
