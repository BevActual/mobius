/**
 * Mobius Foresight (docs/design/foresight.md): Mobius spots something worth doing, gets it ready, and shows it on the Desk
 * to edit, keep or discard. This file is what it holds: the things that are ready, what it has learned, and when it
 * last looked. foresight-find.ts finds what may be worth it, foresight-work.ts gets it ready, ForesightHome.tsx shows it.
 *
 * All of it is kept on this computer. Nothing here sends, pays or deletes, and nothing ready is anywhere else in
 * Mobius until the person keeps it.
 */
import { useSyncExternalStore } from 'react';
import { dayOf } from './brief';

/** What it is called, on the Desk and in Settings; its full name where it stands alone. */
export const FORESIGHT = 'Foresight';
export const FORESIGHT_NAME = `Mobius ${FORESIGHT}`;

export type ForesightKind = 'promise' | 'question' | 'message' | 'brief' | 'rose' | 'twice' | 'bigger';
export type ForesightApp = 'mail' | 'messages' | 'calendar' | 'money';
export const KIND_APP: Record<ForesightKind, ForesightApp> = { promise: 'mail', question: 'mail', message: 'messages', brief: 'calendar', rose: 'money', twice: 'money', bigger: 'money' };
/** A kind in the words of "Less of this?" and of what it has learned to leave out. */
export const KIND_WORDS: Record<ForesightKind, string> = { promise: 'Promises in email', question: 'Questions in email', message: 'Questions in messages', brief: 'Meeting briefs', rose: 'Price rises', twice: 'Double charges', bigger: 'Unusually large charges' };
export const APP_WORDS: Record<ForesightApp, string> = { mail: 'Mail', messages: 'Messages', calendar: 'Calendar', money: 'Finance' };

/** Something that may be worth doing, before anything is made for it. */
export interface Found {
  /** Stays the same while the thing does, so it is looked at once. */
  key: string;
  kind: ForesightKind;
  /** Who or what it is about, for learning: an address, an event's title, a payee. */
  about: string;
  aboutLabel: string;
  /** The row's title and its reason, in plain words. */
  title: string;
  why: string;
  /** Higher is sooner. */
  score: number;
  /** Not worth showing after this, in ms. */
  until: number;
  /** The email, event, charge or message it comes from. */
  ref: { mail?: string; /** The reply's subject. */ subject?: string; event?: { id: string; calendar: string; start: string }; chat?: { account: string; channel: string; name: string } };
  /** What the writer is given: the thing itself, and words to look for in the person's own pages. */
  material: string;
  search: string[];
  /** Named in "From …" on the open row. */
  source: string;
}

/** What was made, and where Keep puts it. */
export type Work =
  | { type: 'mail'; to: string; cc: string; subject: string; replyTo: string | null; body: string }
  | { type: 'doc'; title: string; body: string }
  | { type: 'message'; account: string; channel: string; name: string; body: string };

export interface Ready extends Omit<Found, 'material' | 'search' | 'score'> {
  id: string;
  /** What it was made from, in words ("Sam’s email on Monday and your note “P2 loads”"). */
  from: string;
  work: Work;
  /** The words as Mobius wrote them, to see what the person changed. */
  written: string;
  at: number;
}

/** Something it leaves out from now on. */
export interface Leave { by: 'kind' | 'about' | 'app'; kind?: ForesightKind; about?: string; app?: ForesightApp; label: string; why: string; at: number }
/** The last look: what it read and what came of it. */
export interface LastLook { at: number; emails: number; events: number; payments: number; messages: number; ready: number; usd: number | null; problem?: string }
/** What the person changed in something before keeping it, for how they like things written. */
export interface Rewrite { was: string; now: string; at: number }

export interface ForesightState {
  ready: Ready[];
  /** Worth doing, waiting for room on another day. */
  waiting: Found[];
  made: { day: string; count: number };
  looked: string[];
  leaves: Leave[];
  /** The latest discards since something of the same kind was kept. */
  discards: { kind: ForesightKind; about: string; at: number }[];
  rewrites: Rewrite[];
  last: LastLook | null;
}

export const EMPTY: ForesightState = { ready: [], waiting: [], made: { day: '', count: 0 }, looked: [], leaves: [], discards: [], rewrites: [], last: null };
const MOST_LOOKED = 2000, MOST_WAITING = 10, MOST_REWRITES = 3, MOST_LEAVES = 50;
/** Discarding this many of a kind in a row leaves it out. */
export const IN_A_ROW = 3;

const list = <T,>(v: unknown, ok: (x: Record<string, unknown>) => boolean): T[] => (Array.isArray(v) ? v.filter((x): x is T => typeof x === 'object' && x !== null && ok(x as Record<string, unknown>)) : []);
const isKind = (v: unknown): v is ForesightKind => typeof v === 'string' && Object.hasOwn(KIND_APP, v);
const isFound = (x: Record<string, unknown>) => ['key', 'about', 'aboutLabel', 'title', 'why', 'source'].every((k) => typeof x[k] === 'string') && isKind(x.kind) && typeof x.until === 'number' && typeof x.ref === 'object' && x.ref !== null;
const isWork = (v: unknown) => typeof v === 'object' && v !== null && ['mail', 'doc', 'message'].includes((v as Work).type) && typeof (v as Work).body === 'string';

/** What was kept, with anything that does not read as it should left out. */
export function readState(text: string | null): ForesightState {
  let v: Record<string, unknown>;
  try { v = JSON.parse(text ?? '{}') as Record<string, unknown>; } catch { return EMPTY; }
  if (typeof v !== 'object' || v === null) return EMPTY;
  const made = v.made as ForesightState['made'] | undefined;
  return {
    ready: list<Ready>(v.ready, (x) => isFound(x) && isWork(x.work) && typeof x.id === 'string' && typeof x.from === 'string' && typeof x.written === 'string'),
    waiting: list<Found>(v.waiting, (x) => isFound(x) && typeof x.material === 'string' && Array.isArray(x.search) && typeof x.score === 'number'),
    made: made && typeof made.day === 'string' && typeof made.count === 'number' ? made : EMPTY.made,
    looked: Array.isArray(v.looked) ? v.looked.filter((k): k is string => typeof k === 'string') : [],
    leaves: list<Leave>(v.leaves, (x) => ['kind', 'about', 'app'].includes(x.by as string) && typeof x.label === 'string' && typeof x.why === 'string' && typeof x.at === 'number'),
    discards: list(v.discards, (x) => isKind(x.kind) && typeof x.about === 'string' && typeof x.at === 'number'),
    rewrites: list<Rewrite>(v.rewrites, (x) => typeof x.was === 'string' && typeof x.now === 'string'),
    last: typeof v.last === 'object' && v.last !== null && typeof (v.last as LastLook).at === 'number' ? (v.last as LastLook) : null,
  };
}

/** Whether something is left out by what it has learned. */
export function leftOut(leaves: readonly Leave[], f: Pick<Found, 'kind' | 'about'>): boolean {
  return leaves.some((l) => (l.by === 'app' ? l.app === KIND_APP[f.kind] : l.kind === f.kind && (l.by === 'kind' || l.about === f.about)));
}

/** How many more may be got ready now: within the day's number, and never more than that number on the Desk at once. */
export function room(s: ForesightState, most: number, now: Date): number {
  const made = s.made.day === dayOf(now) ? s.made.count : 0;
  return Math.max(0, most - Math.max(made, s.ready.length));
}

/** Without what has passed. */
export function current(s: ForesightState, now: number): ForesightState {
  const ready = s.ready.filter((r) => r.until > now), waiting = s.waiting.filter((f) => f.until > now);
  return ready.length === s.ready.length && waiting.length === s.waiting.length ? s : { ...s, ready, waiting };
}

const sameLeave = (a: Leave, b: Leave) => a.by === b.by && a.kind === b.kind && a.about === b.about && a.app === b.app;
/** Leaves it out from now on, and takes away what is already waiting of it. */
export function leave(s: ForesightState, l: Leave): ForesightState {
  const leaves = [...s.leaves.filter((x) => !sameLeave(x, l)), l].slice(-MOST_LEAVES);
  return { ...s, leaves, ready: s.ready.filter((r) => !leftOut([l], r)), waiting: s.waiting.filter((f) => !leftOut([l], f)) };
}
export const unleave = (s: ForesightState, l: Leave): ForesightState => ({ ...s, leaves: s.leaves.filter((x) => !sameLeave(x, l)), discards: s.discards.filter((d) => !leftOut([l], d)) });

/** What "Less of this?" offers for a discarded thing: that kind, or anything from its app. */
export function reasons(r: Pick<Ready, 'kind'>, at: number): Leave[] {
  const app = KIND_APP[r.kind], why = 'You discarded one';
  return [{ by: 'kind', kind: r.kind, label: KIND_WORDS[r.kind], why, at }, { by: 'app', app, label: `Anything from ${APP_WORDS[app]}`, why, at }];
}

/** Discarded: gone from Home. Three of a kind in a row, with none kept between, and that kind is left out; the same
 * three about one thing (one meeting, one person) leave out only that. */
export function discard(s: ForesightState, id: string, now: number): { state: ForesightState; learned: Leave | null } {
  const r = s.ready.find((x) => x.id === id);
  if (!r) return { state: s, learned: null };
  const discards = [...s.discards, { kind: r.kind, about: r.about, at: now }].slice(-30);
  const next = { ...s, ready: s.ready.filter((x) => x.id !== id), discards };
  const row = discards.filter((d) => d.kind === r.kind).slice(-IN_A_ROW);
  if (row.length < IN_A_ROW) return { state: next, learned: null };
  const why = 'You discarded three in a row';
  const learned: Leave = row.every((d) => d.about === r.about)
    ? { by: 'about', kind: r.kind, about: r.about, label: `${KIND_WORDS[r.kind]}: ${r.aboutLabel}`, why, at: now }
    : { by: 'kind', kind: r.kind, label: KIND_WORDS[r.kind], why, at: now };
  return { state: leave(next, learned), learned };
}

/** Kept: gone from Home, that kind is wanted, and what the person changed is remembered as how they write. */
export function kept(s: ForesightState, r: Ready, now: number): ForesightState {
  const changed = r.work.body.trim() !== r.written.trim();
  return {
    ...s,
    ready: s.ready.filter((x) => x.id !== r.id),
    discards: s.discards.filter((d) => d.kind !== r.kind),
    rewrites: changed ? [...s.rewrites, { was: r.written.slice(0, 700), now: r.work.body.slice(0, 700), at: now }].slice(-MOST_REWRITES) : s.rewrites,
  };
}

/**
 * Put back after Undo, with the person's own words in it, where it was. `learned` is what was left out because of it,
 * and `others` what went from Home with it.
 */
export function putBack(s: ForesightState, r: Ready, at: number, learned: Leave | null, others: readonly Ready[] = []): ForesightState {
  const back = others.filter((o) => o.id !== r.id && !s.ready.some((x) => x.id === o.id));
  const was = { ...s, ready: [...s.ready, ...back], leaves: learned ? s.leaves.filter((l) => !sameLeave(l, learned)) : s.leaves };
  const last = was.discards.map((d) => d.kind === r.kind && d.about === r.about).lastIndexOf(true);
  const ready = was.ready.filter((x) => x.id !== r.id);
  return { ...was, ready: [...ready.slice(0, at), r, ...ready.slice(at)], discards: was.discards.filter((_, i) => i !== last) };
}

export const edited = (s: ForesightState, id: string, body: string): ForesightState => ({ ...s, ready: s.ready.map((r) => (r.id === id ? { ...r, work: { ...r.work, body } } : r)) });
export const trimmed = (s: ForesightState): ForesightState => ({ ...s, looked: s.looked.slice(-MOST_LOOKED), waiting: [...s.waiting].sort((a, b) => b.score - a.score).slice(0, MOST_WAITING) });

// ---- Kept on this computer -------------------------------------------------------------------------------------

const KEY = 'mobius.foresight';
const listeners = new Set<() => void>();
const stored = () => { try { return window.localStorage.getItem(KEY); } catch { return null; } };
let seen: string | null | undefined;
let state = EMPTY;

export function foresightState(): ForesightState {
  const text = stored();
  // Read anew only when it changed, so what is drawn from it stays the same object.
  if (text !== seen) { seen = text; state = readState(text); }
  return state;
}
export function changeForesight(change: (was: ForesightState) => ForesightState): void {
  const was = foresightState(), next = change(was);
  if (next === was) return;
  state = trimmed(next);
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* Kept for this session only. */ }
  seen = stored();
  for (const l of listeners) l();
}
export const useForesightState = (): ForesightState => useSyncExternalStore((l) => {
  const other = (e: StorageEvent) => { if (e.key === KEY) l(); };
  listeners.add(l);
  window.addEventListener('storage', other);
  return () => { listeners.delete(l); window.removeEventListener('storage', other); };
}, foresightState, foresightState);

// ---- Its words ----------------------------------------------------------------------------------------------------

const BULLET = /^\s*[-*•]\s+/;
/** What a model wrote, as plain words to read and change: its headings stand as lines of their own. */
export function asPlain(markdown: string): string {
  return markdown.replace(/\r\n?/g, '\n').split('\n')
    .map((l) => l.replace(/^#{1,6}\s+(.*?)[:\s]*$/, '$1').replace(BULLET, '- ').replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/`([^`]+)`/g, '$1').trimEnd())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** Those words as a page: a short line right over bullets is a heading again. */
export function asPage(text: string): string {
  const lines = text.split('\n');
  return lines.map((l, i) => {
    const next = lines.slice(i + 1).find((x) => x.trim());
    return l.trim() && !BULLET.test(l) && l.length <= 60 && !/[.!?,;]$/.test(l.trim()) && next && BULLET.test(next) && !lines[i - 1]?.trim() ? `## ${l.trim().replace(/:$/, '')}\n` : l;
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Said on `window` by Settings' Look now. */
export const LOOK_NOW_EVENT = 'mobius:foresight-look';
