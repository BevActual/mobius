import { APP_CARDS, type AppThing } from '@mobius/shared';
import type { AppId } from './apps';

/**
 * What each app keeps in the workspace: its folder, what one of them is called, and how a file is named. Everything
 * that asks which app a file belongs to asks here (Review, Rewind, Files, tabs, spaces, search).
 */
export interface Thing extends Pick<AppThing, 'label' | 'one' | 'folder' | 'ends' | 'page'> { app: AppId }

const thing = (app: AppId, folder: string, label: string, one: string, ends: string, page = false): Thing => ({ app, folder, label, one, ends: ends.split(' ').filter(Boolean), page });

/** The apps without a card yet (docs/design/app-cards.md). A line goes when the app gets its card. */
const BY_HAND: readonly Thing[] = [
  thing('notes', 'notes', 'Note', 'note', '.md', true),
  thing('docs', 'docs', 'Doc', 'document', '.md', true),
  thing('slides', 'slides', 'Deck', 'deck', '.md', true),
  thing('sheets', 'sheets', 'Sheet', 'sheet', '.csv'),
  thing('calendar', 'calendar', 'Calendar', 'calendar', '.ics'),
  thing('code', 'code', 'Code', 'file', ''),
  thing('design', 'designs', 'Design', 'design', '.json', true),
  thing('board', 'boards', 'Board', 'board', '.json', true),
  thing('publish', 'publish', 'Publication', 'publication', '.json', true),
  thing('motion', 'motion', 'Animation', 'animation', '.json', true),
  thing('cad', 'cad', 'Part', 'part', '.json', true),
  thing('scene', 'scene', 'Scene', 'scene', '.json', true),
  thing('rooms', 'rooms', 'Home', 'home', '.json', true),
  thing('notebook', 'notebooks', 'Notebook', 'notebook', '.ipynb', true),
  thing('money', 'money', 'Book', 'money book', '.json .csv', true),
  thing('forms', 'forms', 'Form', 'form', '.json .csv', true),
  thing('cards', 'cards', 'Deck', 'deck', '.json .csv', true),
  thing('type', 'type', 'Typeface', 'typeface', '.json', true),
  thing('pdf', 'pdf', 'PDF', 'PDF', '.pdf', true),
  thing('contacts', 'contacts', 'Contact', 'contact', '.vcf'),
  thing('media', 'media', 'Library', 'media library', '.json'),
  thing('recorder', 'recordings', 'Recording', 'recording', ''),
  thing('views', 'views', 'Dashboard', 'dashboard', '.json'),
  thing('research', 'research', 'Report', 'report', '.md', true),
  thing('reader', 'reading', 'Article', 'article', '.md', true),
  thing('database', 'databases', 'Database', 'database', '.sqlite .list.json'),
  thing('photo', 'photos', 'Photo', 'photo', '.edits.json'),
  thing('canvas', 'canvas', 'Picture', 'picture', '.ora'),
  thing('studio', 'studio', 'Song', 'song', '.json', true),
  thing('video', 'video', 'Cut', 'cut', ''),
  thing('skills', 'skills', 'Skill', 'skill', ''),
  thing('wiki', 'wiki', 'Page', 'page', '.md'),
];

export const THINGS: readonly Thing[] = [...BY_HAND, ...APP_CARDS.flatMap((c) => c.things.map((t) => ({ ...t, app: c.id as AppId })))];

const BY_FOLDER = new Map(THINGS.map((t) => [t.folder, t]));
const BY_APP = new Map(THINGS.map((t) => [t.app, t]));

/** What a workspace file is one of, by its folder. */
export const thingOf = (path: string): Thing | null => BY_FOLDER.get(path.replace(/\\/g, '/').split('/')[0] ?? '') ?? null;
/** The app a workspace file or folder belongs to. */
export const appOf = (path: string): AppId | null => thingOf(path)?.app ?? null;
/** The folder an app keeps its own in. */
export const folderOf = (app: string): string | undefined => BY_APP.get(app as AppId)?.folder;
/** The same, for the apps that open one page of theirs by its path in the folder. */
export const pageFolderOf = (app: string): string | undefined => { const t = BY_APP.get(app as AppId); return t?.page ? t.folder : undefined; };

/** A file's name in its app, without the folder and the ending: "circuits/Bench/Lamp.json" is "Bench/Lamp". */
export function nameIn(t: Pick<Thing, 'folder' | 'ends'>, path: string): string {
  const inner = path.slice(t.folder.length + 1);
  const end = t.ends.find((e) => inner.toLowerCase().endsWith(e));
  return end ? inner.slice(0, -end.length) : inner;
}
