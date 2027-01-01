/** What every page of the phone uses: the link, the copy of what was seen, going between pages, and the shared parts. */
import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { PhoneApp } from '@mobius/shared';
import { Icon, Mark, Tile, type IconName } from './icons';
import { dropSeen, seen, setSeen, type Doing, type Then, type Waiting } from './keep';
import { Away, Removed, Said, type Link } from './link';

export type View =
  | { at: 'home' } | { at: 'space'; id: string; name: string } | { at: 'chats' }
  | { at: 'voice'; then?: Then }
  | { at: 'ready'; key: string; name: string }
  | { at: 'chat'; conversation: string; name?: string }
  | { at: 'photo'; photo: Blob; url: string }
  | { at: 'mail'; label?: 'transactions' | 'updates' } | { at: 'email'; id: string; name: string } | { at: 'write' }
  | { at: 'calendar'; day?: string } | { at: 'tasks'; view?: string }
  | { at: 'notes' } | { at: 'note'; path: string; name: string }
  | { at: 'find'; app: PhoneApp };
export interface Did { said: string; held?: true; event?: { calendar: string; id: string; day: string } }
export interface About { app: PhoneApp; id?: string }
export interface Here {
  link: Link;
  away: boolean;
  held: Waiting[];
  /** Goes up when what is shown may have changed, so pages ask again. */
  pulse: number;
  /** The name of the page before this one, for the way back. */
  before: string;
  lately: View[];
  spaces: { id: string; name: string }[];
  open: (v: View) => void;
  /** From the list of what is open: the Desk is then the page before it. */
  jump: (v: View) => void;
  back: () => void;
  say: (words: string, undo?: () => void) => void;
  /** Has the computer do something, or holds it here until it is back (`held`, with no words). Null when it was refused,
   *  which is said. */
  act: (doing: Doing, app: string, title: string) => Promise<Did | null>;
  takeBack: (id: string) => Promise<void>;
  ask: (text: string, about?: About) => Promise<void>;
  photo: (file: File, into?: 'notes') => void;
  gone: () => void;
}
export const HereContext = createContext<Here | null>(null);
export const useHere = (): Here => useContext(HereContext)!;

export const once = () => crypto.randomUUID();
export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
export const wordsOf = (e: unknown) => (e instanceof Said ? e.message : e instanceof Removed ? 'This phone isn’t connected any more.' : e instanceof Away ? 'Your computer can’t be reached.' : 'That didn’t work.');

export const NAMES: Record<PhoneApp, string> = { mail: 'Mail', calendar: 'Calendar', tasks: 'Tasks', notes: 'Notes' };
export const nameOf = (v: View): string => {
  switch (v.at) {
    case 'space': case 'email': case 'note': case 'ready': return v.name;
    case 'mail': return v.label === 'transactions' ? 'Transactions' : v.label === 'updates' ? 'Updates' : 'Inbox';
    case 'calendar': case 'tasks': case 'notes': return NAMES[v.at];
    case 'chats': return 'Threads';
    case 'chat': return v.name ?? 'Thread';
    case 'find': return `Find in ${NAMES[v.app]}`;
    case 'write': return 'New email';
    default: return 'Desk';
  }
};

// ---- When

/** `2026-12-31` or `2026-12-31T13:00`, as the computer writes a time: its own, with no zone. */
export const local = (text: string): Date => { const [y, m, d, h, min] = text.split(/[-T:]/).map(Number); return new Date(y!, m! - 1, d!, h ?? 0, min ?? 0); };
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const plusDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const time = (at: number | Date) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
/** "8:46 PM" today, "Tue" within the week, else "Dec 3". */
export function whenOf(at: number, now = new Date()): string {
  const d = new Date(at), days = Math.round((local(isoDay(now)).getTime() - local(isoDay(d)).getTime()) / 86_400_000);
  if (days <= 0) return days === 0 ? time(d) : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return days < 7 ? d.toLocaleDateString(undefined, { weekday: 'short' }) : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}

// ---- What was seen

const keyOf = (ask: object) => JSON.stringify(ask);
/** Asks and keeps the answer, for when the computer is off. */
export async function lookAt<T>(link: Link, ask: object): Promise<T> {
  const value = await link.ask<T>(ask);
  void setSeen(keyOf(ask), value).catch(() => undefined);
  return value;
}
/** Has it been kept already, and since when. */
export const keptOf = (ask: object) => seen(keyOf(ask)).catch(() => undefined);

export interface See<T> { value: T | null; /** When the computer said it, if not just now. */ from: number | null; problem: string; set: (value: T) => void }
/** What the computer shows for an ask: what was kept at once, then what it says now. */
export function useSee<T>(ask: object | null): See<T> {
  const { link, pulse, away, gone } = useHere();
  const key = ask ? keyOf(ask) : '';
  const [state, setState] = useState<{ key: string; value: T | null; from: number | null; problem: string }>({ key: '', value: null, from: null, problem: '' });
  const now = state.key === key ? state : { key, value: null, from: null, problem: '' };
  const lost = useRef(gone);
  lost.current = gone;
  useEffect(() => {
    if (!key) return undefined;
    let live = true, fresh = false;
    const put = (next: Partial<typeof state>) => { if (live) setState((was) => ({ ...(was.key === key ? was : { key, value: null, from: null, problem: '' }), ...next })); };
    const kept = seen(key).catch(() => undefined);
    // Known to be out of reach: the page that looks again and again says when it is back, and this asks then.
    if (away) { void kept.then((s) => put(s ? { value: s.value as T, from: s.at, problem: '' } : { value: null, from: null, problem: 'This opens when your computer is on.' })); return () => { live = false; }; }
    void kept.then((s) => { if (s && !fresh && live) setState((was) => (was.key === key && was.value !== null ? was : { key, value: s.value as T, from: s.at, problem: '' })); });
    lookAt<T>(link, JSON.parse(key) as object).then((value) => { fresh = true; put({ value, from: null, problem: '' }); }, (e: unknown) => {
      if (e instanceof Away || e instanceof Removed) lost.current(); else put({ problem: wordsOf(e) });
    });
    return () => { live = false; };
  }, [key, link, pulse, away]);
  return { value: now.value, from: now.from, problem: now.problem, set: (value) => { setState({ key, value, from: now.from, problem: '' }); void setSeen(key, value).catch(() => undefined); } };
}

/** Words being written, kept on the phone so leaving the page loses nothing. */
export function useWriting<T>(name: string, first: T): [T, (v: T) => void, () => void] {
  const [value, setValue] = useState(first), key = `writing:${name}`, touched = useRef(false);
  useEffect(() => { void seen(key).then((s) => { if (s && !touched.current) setValue(s.value as T); }, () => undefined); }, [key]);
  return [value, (v) => { touched.current = true; setValue(v); void setSeen(key, v).catch(() => undefined); }, () => { touched.current = true; void dropSeen(key).catch(() => undefined); }];
}

// ---- Parts

export const Round = ({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) => <button type="button" className="tap" aria-label={label} onClick={onClick}><Icon name={icon} size={icon === 'back' || icon === 'close' ? 24 : 22} /></button>;
export const Top = ({ title = '', left, right }: { title?: string; left: ReactNode; right?: ReactNode }) => <header className="top">{left}<b>{title}</b>{right ?? <span className="tap" />}</header>;

/** The one field: a photo, words, or the voice. */
export function Field({ hint, onText, onPhoto, onVoice, soft, lead, onChange, clears = true }: { hint: string; onText: (text: string) => void; onPhoto?: ((file: File) => void) | undefined; onVoice?: (() => void) | undefined; soft?: boolean; lead?: ReactNode; onChange?: (text: string) => void; /** Empties once sent. */ clears?: boolean }) {
  const [text, setText] = useState('');
  const put = (t: string) => { setText(t); onChange?.(t); };
  const send = (e: FormEvent) => { e.preventDefault(); const t = text.trim(); if (t) { if (clears) put(''); onText(t); } };
  return (
    <form className="field" data-soft={soft || undefined} onSubmit={send}>
      {lead}
      <input type="text" aria-label={hint} placeholder={hint} value={text} enterKeyHint="send" autoComplete="off" onChange={(e) => put(e.target.value)} />
      {onPhoto && !text && <label className="tap" aria-label="Take a photo"><Icon name="camera" /><input type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPhoto(f); }} /></label>}
      {text.trim() || !onVoice ? <button type="submit" className="tap send" aria-label="Send" disabled={!text.trim()}><Icon name="arrowUp" size={20} /></button> : <button type="button" className="tap mic" aria-label="Say something" onClick={onVoice}><Icon name="mic" size={20} /></button>}
    </form>
  );
}
export const Lead = ({ icon }: { icon?: IconName }) => <span className="lead">{icon ? <Icon name={icon} size={21} /> : <Mark size={20} />}</span>;

export const Row = ({ tile, title, text, onClick, end }: { tile: ReactNode; title: string; text: string; onClick?: (() => void) | undefined; end?: ReactNode }) => (
  <li className="row">{onClick ? <button type="button" className="row-open" onClick={onClick}>{tile}<span className="two"><b>{title}</b>{text && <span>{text}</span>}</span></button> : <span className="row-open">{tile}<span className="two"><b>{title}</b>{text && <span>{text}</span>}</span></span>}{end}</li>
);

/** Two letters on a soft disc, in a color of the person's own. */
export function Face({ name, size = 46 }: { name: string; size?: number }) {
  const words = name.replace(/[^\p{L}\p{N} ]+/gu, ' ').trim().split(/\s+/), two = `${words[0]?.[0] ?? '?'}${words.length > 1 ? words.at(-1)![0] : ''}`.toUpperCase();
  let n = 0;
  for (const c of name) n = (n * 31 + c.charCodeAt(0)) % 360;
  return <span className="face" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.36, ['--hue' as string]: n }}>{two}</span>;
}

/** Something over the page: a press beside it, or Escape, closes it. */
export function Over({ label, className, onClose, children }: { label: string; className: string; onClose: () => void; children: ReactNode }) {
  const self = useRef<HTMLDivElement>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null, key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    self.current?.focus();
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); was?.focus?.({ preventScroll: true }); };
  }, []);
  return <><div className="shade" onClick={onClose} /><div ref={self} className={className} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>{children}</div></>;
}

const appOf = (v: View): string => (v.at === 'email' || v.at === 'write' || v.at === 'ready' ? 'mail' : v.at === 'note' ? 'notes' : v.at === 'chat' || v.at === 'chats' ? 'agent' : v.at === 'find' ? v.app : v.at);
const whereOf = (v: View): string => { const a = appOf(v); return a === 'agent' ? 'Thread' : NAMES[a as PhoneApp] ?? ''; };

/** What is open, and the spaces: under the arrow beside the way back, and beside the Desk's name. */
export function Between({ onClose, here }: { onClose: () => void; here: string }) {
  const { lately, spaces, jump } = useHere();
  const go = (v: View) => { onClose(); jump(v); };
  const spot = (icon: ReactNode, name: string, text: string, v: View, on: boolean) => <li key={`${v.at}${name}`}><button type="button" aria-current={on || undefined} onClick={() => go(v)}>{icon}<span className="two"><b>{name}</b>{text && text !== name && <span>{text}</span>}</span></button></li>;
  return (
    <Over label="Open, and your spaces" className="between" onClose={onClose}>
      <ul>{spot(<span className="soft-tile"><Mark size={18} /></span>, 'Desk', '', { at: 'home' }, here === 'Desk')}</ul>
      {lately.length > 0 && <><h2>Open</h2><ul>{lately.map((v) => spot(<Tile app={appOf(v)} />, nameOf(v), whereOf(v), v, nameOf(v) === here))}</ul></>}
      {spaces.length > 0 && <><h2>Spaces</h2><ul>{spaces.map((s) => spot(<span className="soft-tile"><Icon name="layers" size={18} /></span>, s.name, '', { at: 'space', id: s.id, name: s.name }, s.name === here))}</ul></>}
    </Over>
  );
}

/** The top of an app: the way back and what is open, its name, and its own action beside Mobius. */
export function Bar({ name, onName, action, about }: { name: string; /** Its name opens a choice. */ onName?: () => void; action?: { icon: IconName; label: string; run: () => void } | undefined; about?: About }) {
  const { before, back, ask } = useHere();
  const [between, setBetween] = useState(false), [asking, setAsking] = useState(false);
  return (
    <header className="bar">
      <div className="glass"><button type="button" className="way" aria-label={`Back to ${before}`} onClick={back}><Icon name="back" size={20} /><span>{before}</span></button><button type="button" className="way more" aria-label="What is open" onClick={() => setBetween(true)}><Icon name="down" size={15} /></button></div>
      {onName ? <button type="button" className="name" onClick={onName}><span>{name}</span><Icon name="down" size={15} /></button> : <b className="name"><span>{name}</span></b>}
      <div className="glass">{action && <button type="button" className="tap" aria-label={action.label} onClick={action.run}><Icon name={action.icon} size={21} /></button>}{about && <button type="button" className="tap" aria-label="Ask Mobius" onClick={() => setAsking(true)}><Mark size={20} /></button>}</div>
      {between && <Between here={name} onClose={() => setBetween(false)} />}
      {asking && about && <Over label="Ask Mobius" className="low" onClose={() => setAsking(false)}><Field soft lead={<Lead />} hint={about.id && about.app !== 'calendar' ? 'Ask about this, or change it' : `Ask about your ${{ mail: 'mail', calendar: 'days', tasks: 'tasks', notes: 'notes' }[about.app]}`} onText={(t) => { setAsking(false); void ask(t, about); }} /></Over>}
    </header>
  );
}

/** Says that what is shown was kept, and from when. */
export function From({ see }: { see: Pick<See<unknown>, 'from' | 'problem'> }) {
  const { away } = useHere();
  if (see.problem) return <p className="from" role="status">{see.problem}</p>;
  return away && see.from ? <p className="from" role="status"><Icon name="off" size={17} /><span>Your computer can’t be reached. This is from {new Date(see.from).toDateString() === new Date().toDateString() ? '' : `${whenOf(see.from)}, `}{time(see.from)}.</span></p> : null;
}

/** What one of the apps' pages still has waiting on this phone. */
export const heldFor = (held: readonly Waiting[], is: (d: Doing) => boolean) => held.filter((w): w is Waiting & { kind: 'do' } => w.kind === 'do' && is(w.doing));
