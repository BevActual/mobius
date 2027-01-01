/**
 * A person's card with the Desk on (docs/design/contacts-app.md, The card): their face and name, the ways to reach them
 * with the first one in the app's colour, what there is between you, then their details.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CalendarEvent, Contact } from '@mobius/shared';
import { daysToBirthday, timeThere } from '../../common/people/contacts-logic';
import { BAR_ICONS, Menu, type MenuEntry } from '../../ui';
import { OPEN_SOURCE_EVENT } from '../../mobius/second-look';
import type { HubTarget } from '../../common/work/search-hub';
import { FIRST, onBetweenChanged, readBetween, readChats, whomOf, type BetweenRow, type DirectChat } from './between';
import { Avatar, Details, ICON, svg } from './card-parts';
import { noteUsed } from './lately';

const KIND: Record<BetweenRow['kind'], ReactNode> = {
  mail: svg(ICON.mail),
  event: svg(<><rect x="3.5" y="4.5" width="13" height="12" rx="2" /><path d="M3.500 8.500h13M7 3v3M13 3v3" /></>),
  task: svg(<path d="m4.500 10.500 3.500 3.500 7.500-8" />),
  doc: svg(<><path d="M5.500 3h6l3 3v11h-9z" /><path d="M8 9.500h4M8 12.500h4" /></>),
};
const open = (target: HubTarget) => window.dispatchEvent(new CustomEvent<HubTarget>(OPEN_SOURCE_EVENT, { detail: target }));

/** The chats there are with people, once they are known. */
export function useChats(on: boolean): readonly DirectChat[] {
  const [chats, setChats] = useState<readonly DirectChat[]>([]);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    void readChats().then((c) => { if (live) setChats(c); });
    return () => { live = false; };
  }, [on]);
  return chats;
}

/** What is between you, or null until it is known. The one before is let go at once, so nobody is shown another's. */
function useBetween(p: Contact, people: readonly Contact[], chats: readonly DirectChat[]): BetweenRow[] | null {
  const whom = useMemo(() => whomOf(p, people, chats), [p, people, chats]);
  const key = JSON.stringify(whom);
  const [found, setFound] = useState<{ key: string; rows: BetweenRow[] } | null>(null);
  const [again, setAgain] = useState(0);
  const last = useRef(0);
  useEffect(() => onBetweenChanged(() => setAgain((n) => n + 1)), []);
  const wanted = useRef(key);
  wanted.current = key;
  useEffect(() => {
    // Going down the list with a key held asks only about the one it stops at.
    const soon = Date.now() - last.current < 250;
    last.current = Date.now();
    const t = window.setTimeout(() => void readBetween(whom, new Date()).then((rows) => { if (wanted.current === key) setFound({ key, rows }); }), soon ? 150 : 0);
    return () => window.clearTimeout(t);
  }, [key, again]); // eslint-disable-line react-hooks/exhaustive-deps
  return found?.key === key ? found.rows : null;
}

export function PersonCard({ p, now, people, chats, onPick, onEmail, onCall, onMeet, onOpenMail, onOpenEvent, onGroup, more, back }: {
  p: Contact; now: Date; people: readonly Contact[]; chats: readonly DirectChat[];
  onPick: (p: Contact) => void; onEmail: (a: string) => void; onCall: (phone: string) => void; onMeet: ((invite: string) => void) | undefined;
  onOpenMail: (id: string, subject: string) => void; onOpenEvent: (e: CalendarEvent) => void; onGroup: (g: string) => void;
  /** Move, export and delete: what is done to the card now and then. */ more: MenuEntry[];
  /** Back to the list, where a small window shows the card alone. */ back: ReactNode;
}) {
  const rows = useBetween(p, people, chats);
  const [all, setAll] = useState(false);
  // Held a moment so the details don't jump down when what is between you arrives, and never longer.
  const [waited, setWaited] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setWaited(true), 300); return () => window.clearTimeout(t); }, []);
  const email = p.emails[0]?.value ?? '', phone = p.phones[0]?.value ?? '';
  const chat = useMemo(() => whomOf(p, people, chats).chats[0], [p, people, chats]);
  const used = (run: () => void) => () => { noteUsed(p); run(); };
  const ways: { label: string; name: string; title?: string; icon: ReactNode; run: () => void }[] = [
    ...(chat ? [{ label: 'Message', name: `Message ${p.name}`, title: 'Open your chat in Messages', icon: BAR_ICONS.chat, run: () => open({ app: 'messages', account: chat.account, channel: chat.channel, title: chat.name }) }] : []),
    ...(phone ? [{ label: 'Call', name: `Call ${p.name}`, title: phone, icon: svg(ICON.phone), run: () => onCall(phone) }] : []),
    ...(email ? [{ label: 'Email', name: `Email ${p.name}`, title: email, icon: svg(ICON.mail), run: () => onEmail(email) }] : []),
    ...(email && onMeet ? [{ label: 'Meet', name: `Meet with ${p.name}`, title: 'A new event with them invited', icon: svg(ICON.meet), run: () => onMeet(`${p.name} <${email}>`) }] : []),
  ];
  // With no chat, writing to them is the main thing, wherever it stands in the row.
  const main = ways.some((w) => w.label === 'Message') ? 'Message' : email ? 'Email' : ways[0]?.label;
  if (main) ways.sort((a, b) => Number(b.label === main) - Number(a.label === main));
  const there = timeThere(p.phones, now);
  const work = [p.title, p.org].filter(Boolean).join(', ');
  const about = [work, there ? `${there} for them` : '', daysToBirthday(p.birthday, now) === 0 ? 'Birthday today' : ''].filter(Boolean).join('. ');
  const shown = rows && (all ? rows : rows.slice(0, FIRST));
  return (
    <article className="ct-person" aria-label={p.name}>
      {back}
      <header className="ct-person-head">
        <Avatar c={p} size={104} />
        <div className="ct-person-name">
          <h2>{p.name}</h2>
          {p.nickname && <p>“{p.nickname}”</p>}
          {about && <p {...(there ? { title: 'The time is from the country of their phone number' } : {})}>{about}</p>}
        </div>
        <Menu label="More for this contact" align="end" entries={more} trigger={<button type="button" className="ct-person-more" aria-label="More for this contact" title="Move, export or delete"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="4.5" cy="10" r="1.5" /><circle cx="10" cy="10" r="1.5" /><circle cx="15.5" cy="10" r="1.5" /></svg></button>} />
      </header>
      {ways.length > 0 && (
        <div className="ct-ways" role="group" aria-label="Reach them">
          {ways.map((w) => <button key={w.label} type="button" className="ct-way" data-main={w.label === main || undefined} aria-label={w.name} title={w.title} onClick={used(w.run)}>{w.icon}{w.label}</button>)}
        </div>
      )}
      {shown && shown.length > 0 && (
        <section className="ct-between" aria-labelledby="ct-between-h">
          <h3 id="ct-between-h">Between you</h3>
          <ul>
            {shown.map((r) => (
              <li key={r.key}>
                <button type="button" className="ct-between-row" data-app={r.event ? 'calendar' : r.target.app} onClick={() => (r.event ? onOpenEvent(r.event) : r.target.app === 'mail' ? onOpenMail(r.target.id, r.title) : open(r.target))}>
                  {KIND[r.kind]}
                  <span className="ct-between-words"><span>{r.title}</span><span>{r.sub}</span></span>
                  {r.when && <span className="ct-between-when">{r.when}</span>}
                </button>
              </li>
            ))}
          </ul>
          {rows && rows.length > FIRST && <button type="button" className="ct-between-more" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show ${rows.length - FIRST} more`}</button>}
        </section>
      )}
      {(rows || waited) && (
        <section className="ct-details" aria-labelledby="ct-details-h">
          <h3 id="ct-details-h">Details</h3>
          <Details p={p} now={now} people={people} onPick={onPick} onEmail={onEmail} onCall={(t) => { noteUsed(p); onCall(t); }}>
            {p.note && <div {...(p.note.length > 60 || p.note.includes('\n') ? { 'data-wide': '' } : {})}><dt>Note</dt><dd className="ct-address">{p.note}</dd></div>}
            {p.groups.length > 0 && <div><dt>Groups</dt><dd className="ct-chips" aria-label="Groups">{p.groups.map((g) => <button key={g} type="button" className="ct-chip" onClick={() => onGroup(g)}>{g}</button>)}</dd></div>}
          </Details>
        </section>
      )}
    </article>
  );
}
