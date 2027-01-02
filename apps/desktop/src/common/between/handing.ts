import { APP_CARDS, type CalendarWith, type HandForm } from '@mobius/shared';
import type { AppId } from '../../apps';
import { folderOf, thingOf } from '../../things';
import { withoutMark } from '../time/said-tasks';
import type { HandTable } from './hand-table';
import type { MenuEntry } from '../../ui';

/**
 * Handing work from one app to another (docs/design/handing-over.md). An app's card says what it can give and take, so
 * every pair that fits works with no code of its own. What travels is a parcel: where it is from and what it can be. The
 * person picks where in "Use in…" (UseIn.tsx); that thing opens, and its app puts the parcel in with its own undo.
 */
export interface Parcel {
  /** What it is of: its name, and its path in the workspace when it is a file there. */
  from: { title: string; path?: string; /** What a new document of it is called, where that is not `title`: a web page's passage is not the page. */ fresh?: string; /** What an event made of it goes with, when that is no file: an email. */ with?: CalendarWith; /** When it was written: its "tomorrow" is the day after. */ written?: number; /** The figure of a notebook or the chart of a workbook it is, as its document keeps it (notebook-figure.ts). */ figure?: string };
  /** Made only once it is wanted. An Error says why it can't be, in words to show. */
  picture?: () => Promise<File>;
  /** Separate short lines, without a list's marks (`linesOf`): lines picked in a note, notes on a board, a message. */
  lines?: readonly string[];
  /** Rows and columns, read only once they are wanted: cells picked in a sheet, a table of a database. */
  table?: () => Promise<HandTable>;
  /** The numbers behind its picture: an app with charts of its own draws them itself, so they can still be changed there. */
  chart?: HandChart;
  /** Formatted words in Markdown, with their headings, lists and tables: an answer from Mobius. */
  words?: string;
  /** A film with its sound, or a sound alone, as a file others play. */
  film?: Make;
  sound?: Make;
  /** A shape in 3D as one .glb file: in metres, with y up, as every 3D app reads it. */
  shape?: Make;
}
/** A chart's numbers, a value (or a gap) in each series for each label. */
export interface HandChart { type: 'column' | 'line'; /** What it shows, in a few words. */ title: string; labels: readonly string[]; series: readonly { name: string; values: readonly (number | null)[] }[] }
/** What takes a while to make: it says how far it is (0 to 1), and can be stopped. */
export interface Making { progress: (u: number) => void; signal: AbortSignal }
export type Make = (how: Making) => Promise<File>;
/** The forms that go as a file. */
export type FileForm = 'picture' | 'film' | 'sound' | 'shape';
export const isFileForm = (form: HandForm): form is FileForm => form === 'picture' || form === 'film' || form === 'sound' || form === 'shape';
/** The forms these parcels all have, the one that keeps the most first: an app is given the first it takes. */
export function formsOf(parcels: readonly Parcel[]): HandForm[] {
  const all = (has: (p: Parcel) => unknown, form: HandForm): HandForm[] => (parcels.every(has) ? [form] : []);
  return [...all((p) => p.words?.trim(), 'words'), ...all((p) => p.table, 'table'), ...all((p) => p.lines?.length, 'lines'), ...all((p) => p.picture, 'picture'), ...all((p) => p.film, 'film'), ...all((p) => p.sound, 'sound'), ...all((p) => p.shape, 'shape')];
}
export const formOf = (parcels: readonly Parcel[]): HandForm => formsOf(parcels)[0] ?? 'picture';
/** What each app that takes one of these is given, one row an app. An app that names films before pictures (Video) is given the film of what has both. */
export const waysFor = (parcels: readonly Parcel[]): readonly Takes[] => {
  const forms = formsOf(parcels), moving = forms.includes('film') ? ['film', ...forms.filter((f) => f !== 'film')] : forms;
  return takersOf(forms).filter((t, _i, all) => {
    const own = all.filter((o) => o.app === t.app).map((o) => o.form), film = own.indexOf('film');
    return (film >= 0 && film < own.indexOf('picture') ? moving : forms).find((f) => own.includes(f as HandForm)) === t.form;
  });
};

/** The most lines that go at once; no more is ever picked by hand, and a board has no room for more. */
const MOST_LINES = 200;
/** The lines of some words that have any, without what marks a list. */
export const linesOf = (text: string): string[] => text.split(/\r\n|[\r\n\u2028\u2029]/).map(withoutMark).filter((l) => /[\p{L}\p{N}]/u.test(l)).slice(0, MOST_LINES);
/** Plain words in Markdown, saying what they say: a star is a star. */
export const plainly = (text: string): string => text.replace(/[\\`*[\]<>~]|(?<!\w)_|_(?!\w)|^#/gm, '\\$&');
/** Lines as a list in Markdown. */
export const listOf = (lines: readonly string[]): string => lines.map((l) => `- ${plainly(l)}`).join('\n');

/** What a new document of an answer is called: its own first heading, or the thread's name. */
export const answerTitle = (words: string, thread: string): string => (/^#{1,3} +(.+?) *#*$/m.exec(words)?.[1] ?? thread).replace(/[*_`~[\]]/g, '').trim().slice(0, 80);

/** Words for a page of their own named `title`: a first heading that only says that name again is left off. */
export function underTitle(words: string, title: string): string {
  const first = /^\s*#{1,6} +(.+?) *#* *(?:\r?\n|$)/.exec(words), bare = (s: string) => s.replace(/[\\*_`~[\]]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return first && bare(first[1]!) === bare(title) ? words.slice(first[0].length).trimStart() || words : words;
}

/** What an app is given: files, lines or words (Markdown), with the name of what they are from. Tables come as `words` too, for a page. */
export interface Handed { files: readonly File[]; lines: readonly string[]; words: string; title: string; tables?: readonly HandTable[]; /** The numbers of each picture, when all of them are charts. */ charts?: readonly HandChart[]; from?: Parcel['from'] }

/** What an app can be given, from its card. */
export interface Takes { app: AppId; form: HandForm; as: string; fresh: string }
const TAKES: readonly Takes[] = APP_CARDS.flatMap((c) => (c.takes ?? []).map((t) => ({ app: c.id as AppId, form: t.form as HandForm, as: t.as, fresh: t.new })));
/** The apps that take something in one of these forms. Known from the cards alone: a drag asks while it passes over. */
export const takersOf = (forms: readonly HandForm[]): readonly Takes[] => TAKES.filter((t) => forms.includes(t.form));
/** What a file is that is no app's own, by its ending. */
export function formOfFile(name: string): FileForm | null {
  if (/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(name)) return 'picture';
  if (/\.(mp4|m4v|mov|webm)$/i.test(name)) return 'film';
  if (/\.(mp3|wav|m4a|flac|ogg|opus)$/i.test(name)) return 'sound';
  return /\.glb$/i.test(name) ? 'shape' : null;
}
/** What the app of a workspace file gives. A picture that is no app's own gives itself. */
export function givesOf(path: string): readonly HandForm[] {
  const app = thingOf(path)?.app;
  if (app) return (APP_CARDS.find((c) => c.id === app)?.gives ?? []) as HandForm[];
  const kind = formOfFile(path);
  return kind ? [kind] : [];
}
/** Whether what is at `path` can be used in the thing at `into`, and how that is said: "On a new slide". */
export function fits(path: string, into: string): string | null {
  const app = thingOf(into)?.app;
  return path === into || !app ? null : takersOf(givesOf(path)).find((t) => t.app === app)?.as ?? null;
}

const ASK_EVENT = 'mobius:use-in';
/** What to use, and the thing to use it in when that is known (its path in the workspace, such as `docs/Work/Plan.md`). */
export interface Asked { parcels: readonly Parcel[]; into?: string; /** Words go into a document or a note without opening it, so that the next ones can be picked where these were. */ stay?: boolean }
/**
 * Asks where to use them. Several go into one thing, in this order. With `into`, a thing the person has open, they go
 * straight in there; it is asked all the same when that thing does not take them.
 */
export const useIn = (parcels: readonly Parcel[], { into, stay }: Omit<Asked, 'parcels'> = {}): void => { if (parcels.length) window.dispatchEvent(new CustomEvent<Asked>(ASK_EVENT, { detail: { parcels, ...(into ? { into } : {}), ...(stay ? { stay } : {}) } })); };
/** Whether the thing at `into` takes these, so a button can say its name before it is pressed. */
export const goesInto = (parcels: readonly Parcel[], into: string): boolean => { const t = thingOf(into); return !!t && t.ends.some((end) => into.toLowerCase().endsWith(end)) && waysFor(parcels).some((k) => k.app === t.app); };
export function onUseIn(run: (asked: Asked) => void): () => void {
  const on = (e: Event) => run((e as CustomEvent<Asked>).detail);
  window.addEventListener(ASK_EVENT, on);
  return () => window.removeEventListener(ASK_EVENT, on);
}
/** The row in an app's Share, and on a card. */
export const useInEntry = (parcel: () => Parcel | null, more: Partial<MenuEntry> = {}): MenuEntry => ({ label: 'Use in…', detail: 'Another document, slide, film or whatever takes it', run: () => { const p = parcel(); if (p) useIn([p]); }, ...more });

/** What a file of a thing is called: its name, without what a file name can't have. */
export const fileNamed = (title: string, ending: string, otherwise: string): string => `${title.replace(/[<>:"/\\|?*\s]+/g, ' ').trim() || otherwise}.${ending}`;
/** What was recorded or made, as a file named after the thing. */
export const madeFile = (blob: Blob, title: string, ending: string, otherwise = 'Film'): File => new File([blob], fileNamed(title, ending, otherwise), { type: blob.type.split(';')[0] ?? '' });
/** A canvas or its data: address as a picture file named after the thing. */
export async function pictureFile(from: Blob | string | HTMLCanvasElement, title: string): Promise<File> {
  const url = typeof from === 'object' && 'toDataURL' in from ? from.toDataURL('image/png') : from;
  const blob = typeof url === 'string' ? new Blob([Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))], { type: /^data:([^;,]+)/.exec(url)?.[1] ?? 'image/png' }) : url;
  const ending = { 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/gif': 'gif' }[blob.type] ?? 'png';
  return new File([blob], fileNamed(title, ending, 'Picture'), { type: blob.type });
}

/* What waits for the thing it was sent to, until that is open. */

/** Where a new event waits to be written: Calendar has no file for one before it is added. */
export const NEW_EVENT = 'calendar/new';
let waiting: { place: string; what: Handed; until: number } | null = null;
const WAITING_EVENT = 'mobius:handed';
/** How long a thing has to open before what was meant for it is let go: it must not turn up there the next day. */
const WAIT = 30_000;
/** Leaves them for the thing at `path` in the workspace, which takes them in as soon as it is open. */
export function handTo(path: string, what: Handed, now = Date.now()): void {
  waiting = { place: path.toLowerCase(), what, until: now + WAIT };
  window.dispatchEvent(new Event(WAITING_EVENT));
}
/** What waits for a thing of `app`, by its path in the app's folder. Given once. */
export function takeFor(app: AppId, path: string, now = Date.now()): Handed | null {
  if (!waiting || waiting.place !== `${folderOf(app)}/${path}`.toLowerCase()) return null;
  const { what, until } = waiting;
  waiting = null;
  return now <= until ? what : null;
}
export const onHanded = (run: () => void): (() => void) => {
  window.addEventListener(WAITING_EVENT, run);
  return () => window.removeEventListener(WAITING_EVENT, run);
};
