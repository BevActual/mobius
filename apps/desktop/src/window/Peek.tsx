/**
 * Press and hold a name, anywhere in Mobius, to see who it is: their card grows out of the name and is gone when you let
 * go. Slide onto Email, Call or Meet before letting go to do it. A quick press does what it always did, and moving
 * first is a selection or a drag, as before. Everyone here is also a search away with Ctrl+K.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { isNotesFailure, type Contact, type MailMessage } from '@mobius/shared';
import { clock, localDate, sameDay } from '../common/time/calendar-view';
import { useMeetingsWith } from '../common/people/ContactPanel';
import { callThem, timeThere } from '../common/people/contacts-logic';
import { formatWith } from '../common/time/dates';
import { Face, hueOf } from '../common/people/Face';
import { nameAt } from './peek-name';
import './who-peek.css';

/** How long a press is held before the card comes, in ms: longer than a click, as long as a phone's. */
const HOLD = 450;
/** A press on a button let go within this still presses it, so a slow click is never lost. */
const SLOW_CLICK = 1000;
/** How far the pointer may drift and still be holding, in px. */
const STILL = 6;

type Seen = { person: Contact; at: DOMRect };
type Act = 'email' | 'call' | 'meet';

/** The address book, read on the first press and again after it changes. */
let book: Promise<Contact[]> | null = null;
function everyone(): Promise<Contact[]> {
  book ??= Promise.resolve(window.mobius.contacts?.list() ?? []).then((l) => (Array.isArray(l) ? l : [])).catch(() => { book = null; return []; });
  return book;
}

/** The person named at a point: a face, or the words under it. */
function personAt(x: number, y: number, target: Element, people: readonly Contact[]): Seen | null {
  const face = target.closest('[data-person]');
  if (face) {
    const name = face.getAttribute('data-person')!.trim().toLowerCase();
    const person = people.find((p) => p.name.trim().toLowerCase() === name);
    return person ? { person, at: face.getBoundingClientRect() } : null;
  }
  const spot = document.caretPositionFromPoint?.(x, y) ?? null;
  const node = spot?.offsetNode;
  if (!spot || !(node instanceof Text)) return null;
  const hit = nameAt(node.data, spot.offset, people);
  if (!hit) return null;
  const range = document.createRange();
  range.setStart(node, hit.from);
  range.setEnd(node, hit.to);
  // The nearest words answer for empty space too: the press has to be on the name itself.
  const at = [...range.getClientRects()].find((r) => x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2);
  return at ? { person: hit.person, at } : null;
}

const ICON: Record<Act, ReactNode> = {
  email: <><rect x="3" y="5" width="14" height="10.5" rx="2" /><path d="m3.5 6.5 6.5 5 6.5-5" /></>,
  call: <path d="M5 3.5h2.5l1.2 3.3-1.7 1.2a9 9 0 0 0 5 5l1.2-1.7 3.3 1.2V15a1.8 1.8 0 0 1-1.8 1.8A12 12 0 0 1 3.2 5.3 1.8 1.8 0 0 1 5 3.5z" />,
  meet: <><rect x="3.5" y="4.5" width="13" height="12" rx="2" /><path d="M3.5 8.5h13M7 3v3M13 3v3M10 10.5v4M8 12.5h4" /></>,
};

function Card({ seen: { person: p, at }, over }: { seen: Seen; over: Act | null }) {
  const card = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
  const email = p.emails[0]?.value ?? '', phone = p.phones[0]?.value ?? '';
  const meeting = useMeetingsWith(email)[0];
  const [mail, setMail] = useState<MailMessage | null>(null);
  useEffect(() => {
    let live = true;
    if (email) void window.mobius.mail?.list('all', 'all', `from:${email}`).then((got) => { if (live && !isNotesFailure(got as never)) setMail([...(got as MailMessage[])].sort((a, b) => b.dateMs - a.dateMs)[0] ?? null); }).catch(() => undefined);
    return () => { live = false; };
  }, [email]);
  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = card.current!;
    const left = Math.max(12, Math.min(window.innerWidth - w - 12, at.left + at.width / 2 - w / 2));
    // Over the name, clear of the hand and pointer; under it where there is no room.
    const above = at.top - h - 12 >= 12;
    const top = above ? at.top - h - 12 : Math.min(window.innerHeight - h - 12, at.bottom + 12);
    setPlace({ left, top, transformOrigin: `${at.left + at.width / 2 - left}px ${above ? '100%' : '0'}` });
  }, [at, meeting, mail]);
  const day = (d: Date) => (sameDay(d, new Date()) ? 'Today' : formatWith(d, { weekday: 'short', month: 'short', day: 'numeric' }));
  const there = timeThere(p.phones, new Date());
  const act = (id: Act, words: string) => <span className="who-peek-act" data-act={id} data-on={over === id || undefined}><i><svg viewBox="0 0 20 20" aria-hidden="true">{ICON[id]}</svg></i>{words}</span>;
  return (
    <>
      <span className="who-peek-name" style={{ left: at.left - 3, top: at.top - 1, width: at.width + 6, height: at.height + 2 }} aria-hidden="true" />
      <div ref={card} className="who-peek" role="dialog" aria-label={p.name} style={{ ...place, ['--hue' as string]: hueOf(p.name) }}>
        <div className="who-peek-head">
          {p.photo && <img className="who-peek-photo" src={p.photo} alt="" onError={(e) => { e.currentTarget.hidden = true; }} />}
          <Face name={p.name} photo={p.photo} size={76} />
          <b>{p.name}</b>
          {(p.title || p.org) && <span>{[p.title, p.org].filter(Boolean).join(', ')}</span>}
          {there && <span>{there} for them</span>}
          {(email || phone) && <div className="who-peek-acts">{email && act('email', 'Email')}{phone && act('call', 'Call')}{email && act('meet', 'Meet')}</div>}
        </div>
        {(meeting || mail) && (
          <dl>
            {meeting && <div><dt>{meeting.title || 'Meeting'}</dt><dd>{day(localDate(meeting.start))}{!meeting.allDay && `, ${clock(meeting.start)}`}</dd></div>}
            {mail && <div><dt>{mail.subject || 'Mail'}</dt><dd>Mail, {day(new Date(mail.dateMs)).replace('Today', 'today')}</dd></div>}
          </dl>
        )}
      </div>
    </>
  );
}

export function Peek({ onEmail, onMeet, onNote }: { onEmail: (email: string) => void; onMeet: (who: string) => void; /** Says what went wrong. */ onNote: (text: string) => void }) {
  const [seen, setSeen] = useState<Seen | null>(null);
  const [over, setOver] = useState<Act | null>(null);
  const does = useRef({ onEmail, onMeet, onNote });
  does.current = { onEmail, onMeet, onNote };
  useEffect(() => window.mobius.contacts?.onChanged(() => { book = null; }), []);
  useEffect(() => {
    let press: { x: number; y: number; since: number; timer: number } | null = null;
    let open: Seen | null = null;
    let on: Act | null = null;
    const stop = () => { if (press) window.clearTimeout(press.timer); press = null; };
    const close = () => { stop(); if (open) { open = null; on = null; setSeen(null); setOver(null); delete document.documentElement.dataset.peeking; } };
    const down = (e: PointerEvent) => {
      close();
      const target = e.target;
      if (e.button !== 0 || !e.isPrimary || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !(target instanceof Element) || target.closest('input, textarea, select, canvas, [data-no-peek]')) return;
      const { clientX: x, clientY: y } = e;
      const people = everyone();
      const mine = { x, y, since: e.timeStamp, timer: window.setTimeout(() => void people.then((all) => {
        if (press !== mine) return;
        open = personAt(x, y, target, all);
        if (!open) return;
        document.documentElement.dataset.peeking = '';
        setSeen(open);
      }), HOLD) };
      press = mine;
    };
    const move = (e: PointerEvent) => {
      if (!press) return;
      if (!open) { if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > STILL) stop(); return; }
      // The press is the card's now: nothing under it starts a drag.
      e.stopPropagation();
      const next = (document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest<HTMLElement>('.who-peek-act')).find(Boolean)?.dataset.act ?? null) as Act | null;
      if (next !== on) { on = next; setOver(on); }
    };
    const up = (e: PointerEvent) => {
      if (!open || !press) { stop(); return; }
      const { person } = open, act = on;
      // What was held is not also pressed, unless it was only a slow click.
      if (act || e.timeStamp - press.since > SLOW_CLICK) {
        const eat = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
        window.addEventListener('click', eat, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener('click', eat, true), 50);
      }
      close();
      const email = person.emails[0]?.value ?? '';
      if (act === 'email') does.current.onEmail(email);
      else if (act === 'meet') does.current.onMeet(`${person.name} <${email}>`);
      else if (act === 'call') void callThem(person.phones[0]?.value ?? '').then((said) => { if (said) does.current.onNote(said); });
    };
    // The window losing the keys, not something in it.
    const away = (e: Event) => { if (e.target === window) close(); };
    const hold = (e: Event) => { if (open) e.preventDefault(); };
    const key = (e: KeyboardEvent) => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    const all: [string, (e: never) => void][] = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', close], ['scroll', close], ['blur', away], ['dragstart', hold], ['selectstart', hold], ['contextmenu', hold], ['keydown', key]];
    for (const [name, f] of all) window.addEventListener(name, f as EventListener, true);
    return () => { close(); for (const [name, f] of all) window.removeEventListener(name, f as EventListener, true); };
  }, []);
  return seen ? createPortal(<Card seen={seen} over={over} />, document.body) : null;
}
