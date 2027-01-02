import { useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure, type FoundEntry, type HandForm } from '@mobius/shared';
import { appName, type AppId } from '../../apps';
import { firstOf, folderOf, thingOf } from '../../things';
import { Button, Dialog, Progress } from '../../ui';
import { shownName } from '../library/files-view';
import { changeTarget } from '../work/actions';
import type { HubTarget } from '../work/search-hub';
import { isLockedNote } from '../library/note-lock';
import { emailFile } from './email-file';
import { MOST_ATTACHED_TO_PAGE, MOST_BYTES, workbookOf } from './file-out';
import { markdownTable, noRoom, onNewSheets, type HandTable } from './hand-table';
import { formOf, goesInto, handTo, isFileForm, NEW_EVENT, onUseIn, underTitle, waysFor, type Asked, type FileForm, type Handed, type Making, type Parcel, type Takes } from './handing';
import { WorkTiles } from './PickFromMobius';
import './pick-from-mobius.css';

/** Things of the apps that take it, worked on last: past this many, a search finds one sooner. */
const SHOWN = 24;

/**
 * "Use in…" (handing.ts): the person picks the thing the parcel goes into, one they have or a new one. It opens, and its
 * app puts it in. Mounted once, in the main window.
 */
export function UseInHost({ space, onOpen, onAdded }: { /** What the open space holds (their references), which comes first. */ space?: readonly string[] | undefined; onOpen: (target: HubTarget) => void; /** Words put in a thing that was not opened (`stay`). */ onAdded: (to: AddedTo) => void }) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => onUseIn((now) => {
    const { parcels, into } = now, target = into && goesInto(parcels, into) ? changeTarget(into) : null;
    if (!into || !target) { setAsked(now); return; }
    void given(parcels, thingOf(into)!.app).then((what) => { open.current(target); handTo(into, what); }, () => setAsked(now));
  }), []);
  if (!asked) return null;
  return <Where parcels={asked.parcels} space={space} stay={asked.stay} onClose={() => setAsked(null)} onOpen={onOpen} onAdded={onAdded} />;
}

/** Where words went without it being opened. */
export interface AddedTo { name: string; target: HubTarget; /** It was made for them. */ fresh: boolean }
/** Words written at the end of a document or a note as it is kept, which follows where it is open. False where only its app can: a locked note, another kind of thing. */
async function wroteIn(path: string, words: string): Promise<boolean> {
  const [top, ...rest] = path.split('/'), inner = rest.join('/');
  const api = top === 'docs' ? window.mobius.docs : top === 'notes' ? window.mobius.notes : undefined;
  if (!api) return false;
  // Changed while it was read: read once more.
  for (let tries = 2; tries > 0; tries--) {
    const now = await api.read(inner);
    if (isNotesFailure(now) || isLockedNote(now.content)) return false;
    const done = await api.save(inner, `${`${now.content.trimEnd()}\n\n`.trimStart()}${words.trim()}\n`, now.modified);
    if (!isNotesFailure(done)) return true;
    if (!done.conflict) return false;
  }
  return false;
}

/** The apps with room for a long film or a big shape; a page, a deck and an email keep what is put in them beside them. */
const ROOMY: ReadonlySet<string> = new Set<AppId>(['video', 'studio', 'scene']);
/** What to pass where nothing shows how far it is. */
const quietly = (): Making => ({ progress: () => undefined, signal: new AbortController().signal });
/** These as files, made now, one after the other. */
async function filesOf(parcels: readonly Parcel[], form: FileForm, app: AppId, how: Making): Promise<File[]> {
  const files: File[] = [], most = ROOMY.has(app) ? MOST_BYTES : MOST_ATTACHED_TO_PAGE;
  for (const [i, p] of parcels.entries()) {
    const file = await p[form]!({ signal: how.signal, progress: (u) => how.progress((i + u) / parcels.length) });
    if (how.signal.aborted) throw new DOMException('Stopped', 'AbortError');
    if (file.size > most) throw new Error(`“${file.name}” is too big to put there (${most / (1024 * 1024)} MB at most).`);
    files.push(file);
  }
  return files;
}
const NAMELESS: Record<HandForm, string> = { lines: 'List', words: 'Notes', picture: 'Picture', table: 'Table', film: 'Film', sound: 'Sound', shape: 'Shape' };
/** All of it, made now for this app. Throws, in words to show, when it can't be or has no room there. */
async function given(parcels: readonly Parcel[], app: AppId, how: Making = quietly()): Promise<Handed> {
  const form = waysFor(parcels).find((t) => t.app === app)?.form ?? formOf(parcels);
  const said = saidOf(parcels, form), tables: HandTable[] = [];
  if (form !== 'table') return { files: isFileForm(form) ? await filesOf(parcels, form, app, how) : [], ...said };
  for (const p of parcels) {
    const t = await p.table!(), problem = noRoom(app, t);
    if (problem) throw new Error(problem);
    if (t.rows.length === 0) throw new Error(`There is nothing in “${p.from.title}” yet.`);
    tables.push(t);
  }
  return { ...said, files: [], words: tables.map(markdownTable).join('\n\n'), tables };
}
/** What these say, and the name of what they are from. */
function saidOf(parcels: readonly Parcel[], form: HandForm): Omit<Handed, 'files'> {
  return {
    lines: form === 'lines' ? parcels.flatMap((p) => p.lines ?? []) : [],
    words: form === 'words' ? parcels.map((p) => p.words!.trim()).join('\n\n') : '',
    title: parcels[0]!.from.title || NAMELESS[form],
    ...(form === 'picture' && parcels.every((p) => p.chart) ? { charts: parcels.map((p) => p.chart!) } : {}),
    from: parcels[0]!.from,
  };
}

/** A new Video project's name: one that is there already is left alone, and a number says so. */
async function newFilm(title: string): Promise<string> {
  const api = window.mobius.video;
  if (!api) throw new Error(`${appName('video')} is not available.`);
  const list = await api.projects();
  if (isNotesFailure(list)) throw new Error(list.message);
  const had = new Set(list.map((p) => p.name.toLowerCase()));
  let name = title;
  for (let n = 2; had.has(name.toLowerCase()); n++) name = `${title} ${n}`;
  const got = await api.createProject(name);
  if (isNotesFailure(got)) throw new Error(got.message);
  return got.name;
}

/** A thing that opens at a place in the workspace. */
function targetAt(path: string): HubTarget | null {
  const [top, ...rest] = path.split('/'), inner = rest.join('/');
  if (top === 'video') return rest[0] ? { app: 'video', project: rest[0] } : null;
  if (top === 'scene') return { app: 'scene', path: inner, title: rest.at(-1)!.replace(/\.json$/i, '') };
  return changeTarget(path);
}
/** Whether a thing found is one that can be gone into: a file of its app's, or a film, which is a folder. */
const isThing = (e: FoundEntry, t: NonNullable<ReturnType<typeof thingOf>>): boolean => (t.app === 'video' ? e.path.split('/').length === 2 : e.type === 'file' && t.ends.some((end) => e.path.toLowerCase().endsWith(end)));

/** A new thing of the app, named after what goes in it, in the folder its last one is in. Its path in the workspace. */
async function made(app: AppId, title: string, recent: readonly FoundEntry[]): Promise<string> {
  const top = folderOf(app)!;
  if (app === 'video') return `${top}/${await newFilm(title)}`;
  const api = window.mobius[(app === 'studio' ? 'songs' : top) as 'docs' | 'slides' | 'notes' | 'boards' | 'songs' | 'scene'];
  if (!api) throw new Error(`${appName(app)} is not available.`);
  const last = recent.find((e) => thingOf(e.path)?.app === app)?.path.split('/')[1];
  let into = last;
  if (!into) {
    const folders = await api.list();
    if (isNotesFailure(folders)) throw new Error(folders.message);
    into = folders[0]?.name;
  }
  if (!into) {
    const first = await api.createNotebook(appName(app));
    if (isNotesFailure(first)) throw new Error(first.message);
    into = first.name;
  }
  const page = await api.createPage(into, title);
  if (isNotesFailure(page)) throw new Error(page.message);
  return `${top}/${page.path}`;
}

const PLURAL: Record<HandForm, string> = { lines: 'lists', words: 'pages', picture: 'pictures', table: 'tables', film: 'films', sound: 'sounds', shape: 'shapes' };
const SEARCH: Partial<Record<HandForm, string>> = { words: 'Search documents and notes', table: 'Search documents, decks, notes and workbooks', film: 'Search films, decks and notes', sound: 'Search films, songs and notes', shape: 'Search scenes' };
/** A line cut to fit the title. */
const short = (line: string): string => (line.length > 40 ? `${line.slice(0, 39).trimEnd()}…` : line);

function Where({ parcels, space, stay, onClose, onOpen, onAdded }: { parcels: readonly Parcel[]; space: readonly string[] | undefined; stay: boolean | undefined; onClose: () => void; onOpen: (target: HubTarget) => void; onAdded: (to: AddedTo) => void }) {
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<FoundEntry[] | null>(null);
  const [named, setNamed] = useState<FoundEntry[]>([]);
  const [films, setFilms] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** How far what is being made is; null while nothing is said about it. */
  const [far, setFar] = useState<number | null>(null);
  const making = useRef<AbortController | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const closed = useRef(false);
  useEffect(() => { closed.current = false; return () => { closed.current = true; making.current?.abort(); }; }, []);
  const form = formOf(parcels);
  const takers = useMemo(() => waysFor(parcels), [parcels]);
  const { lines, title } = useMemo(() => saidOf(parcels, form), [parcels, form]);
  useEffect(() => {
    void window.mobius.files?.recent?.(500).then((got) => { if (!closed.current) setRecent('entries' in got ? got.entries : []); }).catch(() => setRecent([]));
  }, []);
  const takesFilms = takers.some((t) => t.app === 'video');
  // A film is a folder with its cut in it, so the lists of files do not have it.
  useEffect(() => {
    if (takesFilms) void window.mobius.video?.projects().then((got) => { if (!closed.current && !isNotesFailure(got)) setFilms(got.map((p) => p.name)); }).catch(() => undefined);
  }, [takesFilms]);
  const q = query.trim().toLowerCase();
  useEffect(() => {
    setNamed([]);
    if (!q) return undefined;
    let live = true;
    const t = window.setTimeout(() => { void window.mobius.files?.find?.(q, 200).then((got) => { if (live && 'entries' in got) setNamed(got.entries); }).catch(() => undefined); }, 180);
    return () => { live = false; window.clearTimeout(t); };
  }, [q]);
  const list = useMemo(() => {
    const own = new Set(parcels.map((p) => p.from.path)), books = new Set(parcels.map((p) => workbookOf(p.from.path ?? '')));
    // A film was worked on when the last of its files was.
    const cuts = films.map((name): FoundEntry => ({ name, path: `video/${name}`, type: 'folder', modified: Math.max(0, ...(recent ?? []).filter((e) => e.path.startsWith(`video/${name}/`)).map((e) => e.modified ?? 0)) }));
    const near = [...cuts, ...recent ?? []].sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0)).filter((e) => shownName(e).toLowerCase().includes(q)), had = new Set(near.map((e) => e.path));
    return firstOf(space, [...near, ...named.filter((e) => !had.has(e.path))].filter((e) => {
      const t = thingOf(e.path);
      return !!t && t.app !== 'calendar' /* Always an event of its own. */ && takers.some((k) => k.app === t.app) && isThing(e, t) && !own.has(e.path) && !!targetAt(e.path);
    })).filter((e) => { const book = workbookOf(e.path); if (!book) return true; if (books.has(book)) return false; books.add(book); return true; }).slice(0, SHOWN);
  }, [recent, named, films, q, takers, parcels, space]);

  const use = async (place: string | Takes) => {
    if (busy) return;
    setBusy(true); setProblem(null);
    const stop = making.current = new AbortController();
    try {
      const app = typeof place === 'string' ? thingOf(place)!.app : place.app;
      const what = await given(parcels, app, { signal: stop.signal, progress: (u) => { if (!closed.current) setFar(Math.min(1, u)); } });
      if (closed.current) return;
      // An email is no file to open: Mail writes the draft, and the person sends it.
      if (typeof place !== 'string' && place.app === 'mail') { onClose(); emailFile({ file: '', title, handed: { files: what.files, lines: what.lines } }); return; }
      // Nor is an event: Calendar opens a new one with it, and the person adds it.
      if (app === 'calendar') { onClose(); onOpen({ app: 'calendar' }); handTo(NEW_EVENT, what); return; }
      // Sheets has nothing to put in: a sheet of its own is made with it, and nothing there is written over.
      const sheets = app === 'sheets' ? what.tables ?? [] : [];
      const path = sheets.length ? await onNewSheets(sheets.map((table, i) => ({ table, title: parcels[i]!.from.title || title })), typeof place === 'string' ? workbookOf(place) ?? undefined : undefined)
        : typeof place === 'string' ? place : await made(place.app, parcels[0]!.from.fresh ?? title, recent ?? []);
      const target = targetAt(path);
      if (!target) throw new Error('That could not be opened.');
      const put = typeof place === 'string' || parcels.length > 1 ? what : { ...what, words: underTitle(what.words, title) };
      if (stay && put.words && await wroteIn(path, put.words)) { onClose(); onAdded({ name: 'title' in target && target.title ? target.title : title, target, fresh: typeof place !== 'string' }); return; }
      onClose();
      onOpen(target);
      if (app !== 'sheets') handTo(path, put);
    } catch (e) {
      if (!closed.current) { setProblem(e instanceof Error ? e.message : 'That could not be made.'); setBusy(false); setFar(null); }
    }
  };
  return (
    <Dialog open wide className="pick-mobius" title={form === 'lines' ? (lines.length > 1 ? `Use ${lines.length} lines in` : `Use “${short(lines[0]!)}” in`) : parcels.length > 1 ? `Use ${parcels.length} ${PLURAL[form]} in` : `Use “${title}” in`} initialFocus={field} onOpenChange={(o) => { if (!o) onClose(); }}
      actions={<Button onClick={onClose}>Cancel</Button>}>
      <div className="use-in-new" role="group" aria-label="Something new">
        {takers.map((t) => <Button key={t.app} disabled={busy} onClick={() => void use(t)}>{t.fresh}</Button>)}
      </div>
      <input ref={field} type="search" className="side-search" aria-label="Search for where" placeholder={isFileForm(form) && takers.some((t) => t.form !== form) ? 'Search your work' : SEARCH[form] ?? 'Search documents, decks, notes and whiteboards'} value={query} onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && q && list[0]) { e.preventDefault(); void use(list[0].path); } else if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } }} />
      {far !== null && <div className="use-in-making"><p>{far < 0.01 ? 'Making it…' : `Making it, ${Math.floor(far * 100)}%`}</p><Progress label="Making it" value={far} /></div>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
      <WorkTiles label={q ? 'Found' : 'Recent work'} list={list} busy={busy} loading={recent === null} field={field} onPress={(path) => void use(path)}
        about={(e) => takers.find((t) => t.app === thingOf(e.path)?.app)?.as ?? null} />
      {recent !== null && list.length === 0 && <p className="note-empty">{q ? `Nothing it can go in is called “${query.trim()}”.` : 'Nothing it can go in yet. Start with something new.'}</p>}
    </Dialog>
  );
}
