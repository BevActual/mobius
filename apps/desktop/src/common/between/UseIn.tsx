import { useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure, type FoundEntry, type HandForm } from '@mobius/shared';
import { appName, type AppId } from '../../apps';
import { firstOf, folderOf, thingOf } from '../../things';
import { Button, Dialog } from '../../ui';
import { shownName } from '../library/files-view';
import { changeTarget } from '../work/actions';
import type { HubTarget } from '../work/search-hub';
import { emailFile } from './email-file';
import { MOST_ATTACHED_TO_PAGE, workbookOf } from './file-out';
import { markdownTable, noRoom, onNewSheets, type HandTable } from './hand-table';
import { formOf, goesInto, handTo, NEW_EVENT, onUseIn, waysFor, type Asked, type Handed, type Parcel, type Takes } from './handing';
import { WorkTiles } from './PickFromMobius';
import './pick-from-mobius.css';

/** Things of the apps that take it, worked on last: past this many, a search finds one sooner. */
const SHOWN = 24;

/**
 * "Use in…" (handing.ts): the person picks the thing the parcel goes into, one they have or a new one. It opens, and its
 * app puts it in. Mounted once, in the main window.
 */
export function UseInHost({ space, onOpen }: { /** What the open space holds (their references), which comes first. */ space?: readonly string[] | undefined; onOpen: (target: HubTarget) => void }) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const open = useRef(onOpen);
  open.current = onOpen;
  useEffect(() => onUseIn((now) => {
    const { parcels, into } = now, target = into && goesInto(parcels, into) ? changeTarget(into) : null;
    if (!into || !target) { setAsked(now); return; }
    void given(parcels, thingOf(into)!.app).then((what) => { open.current(target); handTo(into, what); }, () => setAsked(now));
  }), []);
  if (!asked) return null;
  return <Where parcels={asked.parcels} space={space} onClose={() => setAsked(null)} onOpen={onOpen} />;
}

/** The pictures of these, made now. */
async function filesOf(parcels: readonly Parcel[]): Promise<File[]> {
  const files: File[] = [];
  for (const p of parcels) {
    const file = await p.picture!();
    if (file.size > MOST_ATTACHED_TO_PAGE) throw new Error(`“${file.name}” is too big to put there (20 MB at most).`);
    files.push(file);
  }
  return files;
}
const NAMELESS: Record<HandForm, string> = { lines: 'List', words: 'Notes', picture: 'Picture', table: 'Table' };
/** All of it, made now for this app. Throws, in words to show, when it can't be or has no room there. */
async function given(parcels: readonly Parcel[], app: AppId): Promise<Handed> {
  const form = waysFor(parcels).find((t) => t.app === app)?.form ?? formOf(parcels);
  const said = saidOf(parcels, form), tables: HandTable[] = [];
  if (form !== 'table') return { files: form === 'picture' ? await filesOf(parcels) : [], ...said };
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
    from: parcels[0]!.from,
  };
}

/** A new thing of the app, named after what goes in it, in the folder its last one is in. Its path in the workspace. */
async function made(app: AppId, title: string, recent: readonly FoundEntry[]): Promise<string> {
  const top = folderOf(app)!, api = window.mobius[top as 'docs' | 'slides' | 'notes' | 'boards'];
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

/** A line cut to fit the title. */
const short = (line: string): string => (line.length > 40 ? `${line.slice(0, 39).trimEnd()}…` : line);

function Where({ parcels, space, onClose, onOpen }: { parcels: readonly Parcel[]; space: readonly string[] | undefined; onClose: () => void; onOpen: (target: HubTarget) => void }) {
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<FoundEntry[] | null>(null);
  const [named, setNamed] = useState<FoundEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const closed = useRef(false);
  useEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);
  const form = formOf(parcels);
  const takers = useMemo(() => waysFor(parcels), [parcels]);
  const { lines, title } = useMemo(() => saidOf(parcels, form), [parcels, form]);
  useEffect(() => {
    void window.mobius.files?.recent?.(500).then((got) => { if (!closed.current) setRecent('entries' in got ? got.entries : []); }).catch(() => setRecent([]));
  }, []);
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
    const near = (recent ?? []).filter((e) => shownName(e).toLowerCase().includes(q)), had = new Set(near.map((e) => e.path));
    return firstOf(space, [...near, ...named.filter((e) => !had.has(e.path))].filter((e) => {
      const t = thingOf(e.path);
      return e.type === 'file' && !!t && t.app !== 'calendar' /* Always an event of its own. */ && takers.some((k) => k.app === t.app) && t.ends.some((end) => e.path.toLowerCase().endsWith(end)) && !own.has(e.path) && !!changeTarget(e.path);
    })).filter((e) => { const book = workbookOf(e.path); if (!book) return true; if (books.has(book)) return false; books.add(book); return true; }).slice(0, SHOWN);
  }, [recent, named, q, takers, parcels, space]);

  const use = async (place: string | Takes) => {
    if (busy) return;
    setBusy(true); setProblem(null);
    try {
      const app = typeof place === 'string' ? thingOf(place)!.app : place.app;
      const what = await given(parcels, app);
      if (closed.current) return;
      // An email is no file to open: Mail writes the draft, and the person sends it.
      if (typeof place !== 'string' && place.app === 'mail') { onClose(); emailFile({ file: '', title, handed: { files: what.files, lines: what.lines } }); return; }
      // Nor is an event: Calendar opens a new one with it, and the person adds it.
      if (app === 'calendar') { onClose(); onOpen({ app: 'calendar' }); handTo(NEW_EVENT, what); return; }
      // Sheets has nothing to put in: a sheet of its own is made with it, and nothing there is written over.
      const sheets = app === 'sheets' ? what.tables ?? [] : [];
      const path = sheets.length ? await onNewSheets(sheets.map((table, i) => ({ table, title: parcels[i]!.from.title || title })), typeof place === 'string' ? workbookOf(place) ?? undefined : undefined)
        : typeof place === 'string' ? place : await made(place.app, title, recent ?? []);
      const target = changeTarget(path);
      if (!target) throw new Error('That could not be opened.');
      onClose();
      onOpen(target);
      if (app !== 'sheets') handTo(path, what);
    } catch (e) {
      if (!closed.current) { setProblem(e instanceof Error ? e.message : 'That could not be made.'); setBusy(false); }
    }
  };
  return (
    <Dialog open wide className="pick-mobius" title={form === 'lines' ? (lines.length > 1 ? `Use ${lines.length} lines in` : `Use “${short(lines[0]!)}” in`) : parcels.length > 1 ? `Use ${parcels.length} ${form === 'table' ? 'tables' : 'pictures'} in` : `Use “${title}” in`} initialFocus={field} onOpenChange={(o) => { if (!o) onClose(); }}
      actions={<Button onClick={onClose}>Cancel</Button>}>
      <div className="use-in-new" role="group" aria-label="Something new">
        {takers.map((t) => <Button key={t.app} disabled={busy} onClick={() => void use(t)}>{t.fresh}</Button>)}
      </div>
      <input ref={field} type="search" className="side-search" aria-label="Search for where" placeholder={form === 'words' ? 'Search documents and notes' : form === 'table' ? 'Search documents, decks, notes and workbooks' : 'Search documents, decks, notes and whiteboards'} value={query} onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && q && list[0]) { e.preventDefault(); void use(list[0].path); } else if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } }} />
      {problem && <p className="field-error" role="alert">{problem}</p>}
      <WorkTiles label={q ? 'Found' : 'Recent work'} list={list} busy={busy} loading={recent === null} field={field} onPress={(path) => void use(path)}
        about={(e) => takers.find((t) => t.app === thingOf(e.path)?.app)?.as ?? null} />
      {recent !== null && list.length === 0 && <p className="note-empty">{q ? `Nothing it can go in is called “${query.trim()}”.` : 'Nothing it can go in yet. Start with something new.'}</p>}
    </Dialog>
  );
}
