import { APP_CARDS, type AppThing } from '@mobius/shared';
import type { AppId } from './apps';

/**
 * What each app keeps in the workspace: its folder, what one of them is called, and how a file is named. Everything
 * that asks which app a file belongs to asks here (Review, Rewind, Files, tabs, spaces, search).
 */
export interface Thing extends Pick<AppThing, 'label' | 'one' | 'folder' | 'ends' | 'page'> { app: AppId }

export const THINGS: readonly Thing[] = APP_CARDS.flatMap((c) => c.things.map((t) => ({ ...t, app: c.id as AppId })));

const BY_FOLDER = new Map(THINGS.map((t) => [t.folder, t]));
const BY_APP = new Map(THINGS.map((t) => [t.app, t]));

/** What a workspace file is one of, by its folder. */
export const thingOf = (path: string): Thing | null => BY_FOLDER.get(path.replace(/\\/g, '/').split('/')[0] ?? '') ?? null;
/** The app a workspace file or folder belongs to. */
export const appOf = (path: string): AppId | null => thingOf(path)?.app ?? null;
/** The folder an app keeps its own in. */
export const folderOf = (app: string): string | undefined => BY_APP.get(app as AppId)?.folder;

/** A file's name in its app, without the folder and the ending: "circuits/Bench/Lamp.json" is "Bench/Lamp". */
export function nameIn(t: Pick<Thing, 'folder' | 'ends'>, path: string): string {
  const inner = path.slice(t.folder.length + 1);
  const end = t.ends.find((e) => inner.toLowerCase().endsWith(e));
  return end ? inner.slice(0, -end.length) : inner;
}

/* Which thing it is: the one answer for tabs, the Desk, spaces and what waits for Keep. */

const read = (ref: string): Record<string, unknown> | null => { try { const r: unknown = JSON.parse(ref); return r && typeof r === 'object' ? r as Record<string, unknown> : null; } catch { return null; } };
const CARD_THINGS = new Map(APP_CARDS.flatMap((c) => c.things.slice(0, 1).map((t) => [c.id, t] as const)));

/** The part of a reference that names its file: under which word, what comes before it in the path, and after it. */
function named(ref: Record<string, unknown>): { word: string; before: string; after: string } | null {
  const t = CARD_THINGS.get(String(ref.app ?? ''));
  return t ? { word: t.tells, before: `${t.folder}/`, after: t.isFolder || t.tells === 'path' ? '' : t.ends[0] ?? '' } : null;
}

/** Where a thing is in the workspace, from the reference that opens it: a workbook is its folder. Null for what is no file. */
export function placeOf(ref: string): string | null {
  const r = read(ref), n = r && named(r), name = n && r[n.word];
  return typeof name === 'string' && name ? `${n!.before}${name}${n!.after}` : null;
}

/** Said of a thing in its reference, and no part of which thing it is: its title, and where in it one is. */
const WHERE: ReadonlySet<string> = new Set(['title', 'task', 'sheet']);

/**
 * Which thing a reference opens. Two references with the same key are one thing, wherever they are kept. A thing with a
 * file is its path, small and capital letters alike, as Windows has it; what has none is its kind and its id.
 */
export function keyOf(ref: string): string {
  if (!ref) return '';
  const r = read(ref);
  if (!r) return ref;
  const place = placeOf(ref);
  if (place !== null) return place.toLowerCase();
  // A page in the Browser is its tab there, whatever address it has gone on to.
  if (r.app === 'browser' && typeof (r.tab ?? r.url) === 'string') return `page:${String(r.tab ?? r.url)}`;
  if (r.app === 'agent' && typeof r.conversation === 'string') return `thread:${r.conversation}`;
  return `${String(r.app ?? '')}:${JSON.stringify(Object.keys(r).filter((k) => k !== 'app' && !WHERE.has(k)).sort().map((k) => [k, r[k]]))}`;
}

/** Which thing a workspace file is, or is part of: a sheet's file is its workbook, a photo's edits are the photo. */
export function keyOfFile(path: string): string {
  const clean = path.replace(/\\/g, '/'), t = CARD_THINGS.get(thingOf(clean)?.app ?? '');
  if (t?.isFolder) return clean.split('/').slice(0, 2).join('/').toLowerCase();
  if (t?.inFiles) return clean.replace(/ files\/.*$/, t.ends[0] ?? '').toLowerCase();
  const end = t?.tells === 'path' ? t.beside?.find((e) => clean.endsWith(e)) : undefined;
  return (end ? clean.slice(0, -end.length) : clean).toLowerCase();
}

/** Files with the things a space holds (their references) first, each part in the order it came. */
export function firstOf<T extends { path: string }>(held: readonly string[] | undefined, files: readonly T[]): T[] {
  const keys = new Set(held?.map(keyOf)), its = (f: T) => keys.has(keyOfFile(f.path));
  return keys.size ? [...files.filter(its), ...files.filter((f) => !its(f))] : [...files];
}

/** The reference of a thing after what was at `from` went to `to` (it, or a folder it is in). Null when it stays as it is. */
export function refMoved(ref: string, from: string, to: string): string | null {
  const place = placeOf(ref), r = place === null ? null : read(ref);
  if (!r || place === null) return null;
  const n = named(r)!, low = place.toLowerCase(), was = from.toLowerCase();
  const now = low === was ? to : low.startsWith(`${was}/`) ? to + place.slice(from.length) : null;
  // Out of its app's folder it is no longer a thing of that app.
  if (now === null || now === place || !now.startsWith(n.before) || !now.endsWith(n.after)) return null;
  return JSON.stringify({ ...r, [n.word]: now.slice(n.before.length, now.length - n.after.length) });
}

export interface Move { from: string; to: string }
/** The same after several moves, one after the other. */
export function refAfter(ref: string, moves: readonly Move[]): string {
  return moves.reduce((now, m) => refMoved(now, m.from, m.to) ?? now, ref);
}
