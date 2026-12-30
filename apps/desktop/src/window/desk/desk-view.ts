import type { ConversationInfo } from '@mobius/shared';
import { pathOfRef } from '../../common/work/projects-view';
import { appName } from '../../apps';
import { keyOf } from '../../things';
import { projectOf, keptClosed, pageOf, type WorkItem, type WorkProject } from '../work-tabs';

/** What the Desk shows, worked out from what is open and what is kept (docs/design/desk.md). The Desk itself is the space `''`. */

export type DeskView = 'overview' | 'open';
const VIEWS_KEY = 'mobius.desk.views';

/** The Desk starts on its Overview, any other space on what is open in it; each remembers the view it was left in. */
export const firstView = (space: string): DeskView => (space ? 'open' : 'overview');
export function readView(space: string): DeskView {
  try {
    const kept = (JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '{}') as Record<string, unknown>)[space || 'desk'];
    return kept === 'overview' || kept === 'open' ? kept : firstView(space);
  } catch { return firstView(space); }
}
export function keepView(space: string, view: DeskView): void {
  try {
    const kept = JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '{}') as Record<string, unknown>;
    localStorage.setItem(VIEWS_KEY, JSON.stringify({ ...kept, [space || 'desk']: view }));
  } catch { /* not remembered */ }
}

const ROWS_KEY = 'mobius.desk.rows';
/** Whether a space's Open is a compact list rather than cards; each space remembers its own. */
export function readRows(space: string): boolean {
  try { return (JSON.parse(localStorage.getItem(ROWS_KEY) ?? '[]') as unknown[]).includes(space || 'desk'); } catch { return false; }
}
export function keepRows(space: string, on: boolean): void {
  try {
    const id = space || 'desk', kept = (JSON.parse(localStorage.getItem(ROWS_KEY) ?? '[]') as string[]).filter((s) => s !== id);
    localStorage.setItem(ROWS_KEY, JSON.stringify(on ? [...kept, id] : kept));
  } catch { /* not remembered */ }
}

const USED_KEY = 'mobius.desk.used';
/** The things last worked in, newest first, by their keys: Carry on follows it. */
export function readUsed(): string[] {
  try { const kept: unknown = JSON.parse(localStorage.getItem(USED_KEY) ?? '[]'); return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === 'string') : []; } catch { return []; }
}
export function noteUsed(key: string): void {
  const was = readUsed();
  if (was[0] === key) return;
  try { localStorage.setItem(USED_KEY, JSON.stringify([key, ...was.filter((k) => k !== key)].slice(0, 200))); } catch { /* not remembered */ }
}
/** Those worked in come first, the latest at the front; the rest keep the order they had. */
export function byUse<T extends { key: string }>(things: readonly T[], used: readonly string[]): T[] {
  const at = (t: T) => { const i = used.indexOf(t.key); return i < 0 ? used.length : i; };
  return [...things].sort((a, b) => at(a) - at(b));
}

/** One thing on a card: something open (`tab`), or something kept that is not open now. */
export interface DeskThing { key: string; app: string; ref: string; label: string; tab?: string; pinned?: boolean; path: string | null; conversation?: string; url?: string; /** A message being written: its words so far. */ writing?: string; /** The space it is kept in, said on the Desk, which shows every space's. */ space?: string }

const refOf = (ref: string): Record<string, unknown> => { try { return ref ? JSON.parse(ref) as Record<string, unknown> : {}; } catch { return {}; } };

/** The same thing has the same key wherever it is listed, so its card can be followed from one view to the other. */
export function thingOf(item: { app: string; ref: string; label: string }): DeskThing {
  const r = refOf(item.ref);
  const path = pathOfRef(item.ref);
  const conversation = item.app === 'agent' && typeof r.conversation === 'string' ? r.conversation : undefined;
  const url = item.app === 'browser' && typeof r.url === 'string' ? r.url : undefined;
  return {
    key: keyOf(item.ref) || `app:${item.app}`,
    // Mail as it stands is Mail, whichever folder it was left in.
    app: item.app, ref: item.ref, label: item.app === 'mail' && !item.ref ? 'Mail' : item.label, path, ...(conversation ? { conversation } : {}), ...(url !== undefined ? { url } : {}),
  };
}

/** The empty page the Browser puts in place of the last one closed: it holds nothing to go back to. */
const blankPage = (t: WorkItem): boolean => { const url = pageOf(t) === null ? null : refOf(t.ref).url; return url !== null && (!url || url === 'about:blank'); };
/** The Browser with no page, among what was opened lately. */
export const isBlank = (r: { app: string; ref: string }): boolean => { if (r.app !== 'browser') return false; const url = refOf(r.ref).url; return !url || url === 'about:blank'; };

/** Apps that are something to go back to with nothing chosen in them. */
const WHOLE: ReadonlySet<string> = new Set(['mail', 'messages', 'terminal']);
/** Apps whose place with nothing chosen has a name of its own (Today, Workspace), which is no thing either. */
const PLACES: ReadonlySet<string> = new Set(['tasks', 'files', 'calendar', 'photo']);
/** An app that was only looked in: nothing of the person's is open in it, so it has no card. */
const onlyLooked = (t: WorkItem): boolean => !t.ref && !t.pinned && !WHOLE.has(t.app) && (!t.label || t.label === appName(t.app) || PLACES.has(t.app));

/** What is open in a space, pinned first; on the Desk, what is open and in no space. A Home with nothing begun is no thing, nor is an empty page. */
export function openIn(tabs: readonly WorkItem[], projects: readonly WorkProject[], space: string): DeskThing[] {
  const real = tabs.filter((t) => !t.away && !(t.app === 'agent' && !t.ref) && !blankPage(t) && !onlyLooked(t));
  const mine = real.filter((t) => (projectOf(t, projects) ?? '') === space);
  return [...mine.filter((t) => t.pinned), ...mine.filter((t) => !t.pinned)].map((t) => ({ ...thingOf(t), tab: t.id, ...(t.pinned ? { pinned: true } : {}) }));
}

/** With the space each is kept in, by name; one in no space says nothing. */
export function withSpaces(things: readonly DeskThing[], tabs: readonly WorkItem[], projects: readonly WorkProject[]): DeskThing[] {
  return things.map((t) => {
    const id = projectOf(tabs.find((o) => o.id === t.tab) ?? t, projects), space = projects.find((p) => p.id === id)?.name;
    return space ? { ...t, space } : t;
  });
}

/** A few lines of an answer with nothing of how it is written: no heading marks, rules or table lines. */
export const plainLines = (markdown: string): string => markdown.split('\n').map((l) => l.trim()).filter((l) => l && !/^(?:\|?[\s:|-]+\|?|```.*)$/.test(l)).map((l) => {
  const words = l.startsWith('|') ? l.split('|').map((c) => c.trim()).filter(Boolean).join(', ') : l.replace(/^(?:#{1,6}|>|[-*+]|\d+[.)])\s+/, '').replace(/^\[[ x]\]\s+/i, '');
  return words.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|`|~~)(.+?)\1/g, '$2').replace(/(^|\W)[*_]([^*_]+)[*_](?=\W|$)/g, '$1$2');
}).join('\n');

const REPLY_KEY = 'mobius.desk.reply';
/** The space a message was being written in when Mail was left. */
export const noteReply = (space: string): void => { try { sessionStorage.setItem(REPLY_KEY, space); } catch { /* the Desk has it */ } };
/** A message being written is something to go back to in the space it is written in, though Mail itself is in none. */
export function withReply(things: readonly DeskThing[], tabs: readonly WorkItem[], draft: { subject: string; body: string } | null, space: string): DeskThing[] {
  let at = '';
  try { at = sessionStorage.getItem(REPLY_KEY) ?? ''; } catch { /* the Desk */ }
  const mail = draft && at === space ? tabs.find((t) => t.app === 'mail') : undefined;
  if (!mail) return [...things];
  return [{ ...thingOf(mail), label: draft!.subject.trim() || 'New message', tab: mail.id, writing: draft!.body.trim().slice(0, 260) }, ...things.filter((t) => t.tab !== mail.id)];
}

/** What a space holds that is not open: its things, then its chats, newest first. On the Desk, what was opened lately and its chats, where no space has them. */
export function alsoIn(open: readonly DeskThing[], projects: readonly WorkProject[], space: string, chats: readonly Pick<ConversationInfo, 'id' | 'title' | 'messages' | 'updated_ms'>[], recent: readonly { app: string; ref: string; label: string }[], tabs: readonly WorkItem[]): DeskThing[] {
  const here = projects.find((p) => p.id === space);
  const kept = here ? keptClosed(here, tabs) : recent.filter((r) => r.app !== 'agent' && !isBlank(r) && projectOf(r, projects) === null);
  const threads = chats.filter((c) => c.messages > 0 && (here ? here.threads?.includes(c.id) : !projects.some((p) => p.threads?.includes(c.id)))).sort((a, b) => b.updated_ms - a.updated_ms);
  const have = new Set(open.map((o) => o.key));
  return [...threads.map((c) => thingOf({ app: 'agent', ref: JSON.stringify({ app: 'agent', conversation: c.id }), label: c.title.trim() || 'New thread' })), ...kept.map(thingOf)]
    .filter((t) => !have.has(t.key) && !!have.add(t.key));
}

const KINDS: Record<string, [string, string]> = {
  agent: ['thread', 'threads'], browser: ['page', 'pages'], docs: ['document', 'documents'], notes: ['note', 'notes'], sheets: ['workbook', 'workbooks'], slides: ['deck', 'decks'],
  calendar: ['event', 'events'], mail: ['email', 'emails'], files: ['file', 'files'], photo: ['photo', 'photos'], canvas: ['painting', 'paintings'], tasks: ['list', 'lists'], design: ['design', 'designs'],
  board: ['whiteboard', 'whiteboards'], studio: ['song', 'songs'], video: ['video', 'videos'], code: ['project', 'projects'], cards: ['deck of cards', 'decks of cards'],
};
/** "5 threads, 6 pages, 3 documents": the rest, counted by what it is, the most first. */
export function countsOf(things: readonly DeskThing[]): { app: string; words: string; things: DeskThing[] }[] {
  const by = new Map<string, DeskThing[]>();
  for (const t of things) by.set(t.app, [...(by.get(t.app) ?? []), t]);
  const other: DeskThing[] = [];
  const out: { app: string; words: string; things: DeskThing[] }[] = [];
  for (const [app, list] of by) {
    const kind = KINDS[app];
    if (kind) out.push({ app, words: `${list.length} ${list.length === 1 ? kind[0] : kind[1]}`, things: list }); else other.push(...list);
  }
  out.sort((a, b) => b.things.length - a.things.length);
  return other.length ? [...out, { app: 'other', words: `${other.length} other ${other.length === 1 ? 'thing' : 'things'}`, things: other }] : out;
}

/** "1 needs you", "3 need you", or nothing. */
export const needWords = (n: number): string => (n === 0 ? '' : n === 1 ? '1 needs you' : `${n} need you`);
