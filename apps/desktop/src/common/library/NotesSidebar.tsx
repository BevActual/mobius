import type { PageStart } from './starts';
import { fillTemplate, folderForNew, isTemplate } from '../pages/docs-view';
import { createdOf, sortPages, type NoteSort } from './note-sort';
import { useCallback, useEffect, useMemo, useRef, useState, Fragment, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { onCommand } from '../basics/commands';
import type { DeletedNote, NoteHit, NotePage } from '@mobius/shared';
import { hasTag, onShowTag, tagCounts } from '../pages/note-tags';
import { relativeTime } from '../time/relative-time';
import { dayLabel, timeLabel, weekdayLabel } from '../time/dates';
import { hasOwnFolder, ownFolder } from './own-folder';
import type { NotesState } from './useNotes';
import { SideNew, type Start } from './SideNew';
import { FromMobius } from '../between/FromMobius';
import { SharedMark, useFolderSharing } from '../people/folder-sharing';
import { ContextMenu, type ContextMenuItem } from '../basics/ContextMenu';
import { showPiece } from '../between/pieces';
import { assignEntries, pageAssignment } from '../people/assign';
import { AppSidebar, SidebarRow, SidebarSection, SidebarSearch, UndoToast } from '../../ui';
import { NoteAttachments } from '../../apps/notes/NoteAttachments';
import { foldersWith, makeGuest, type Guest, type ListedPage } from '../people/guest-pages';
import { LongRows } from './LongRows';
import { FIRST_ROWS, MORE_ROWS, MoreRows } from './MoreRows';
import { fitsSmart, loadSmart, parseSmart, saveSmart, smartSummary, withSmart, type SmartFolder } from '../../apps/notes/notes-smart';

/** Notebooks and their pages, newest first, with search. Creating asks for a name inline, never in a dialog. */
/** `changed`: pages the agent's last turn changed, marked until it is undone or another turn ends. */
/** The words for Notes; Docs passes its own, since it keeps documents in folders the same way. */
export interface SidebarWords { app: string; group: string; groups: string; item: string; items: string; about: string; /** Made when something is created before any group exists. */ defaultGroup?: string }
/** What the first frame of a visit draws: a screenful, as many rows as the window is tall. The rest of FIRST_ROWS
 *  follows a moment later (FILL_LATER), so opening Notes on a long notebook draws one screenful as the page shows, not a
 *  hundred rows. Notes' rows are two lines (56 px), the other apps' one (32 px at the least); thirty two-line rows were
 *  nearly two screenfuls of a laptop's window, and each costs the switch to Notes about a third of a millisecond. */
export function firstFrameRows(twoLines: boolean, tall = typeof window === 'undefined' ? 900 : window.innerHeight): number {
  return Math.min(FIRST_ROWS, Math.ceil(tall / (twoLines ? 56 : 32)) + 1);
}
/** When the rest of FIRST_ROWS is drawn: once the switch to the app has played (--dur-med), so its rows don't land in
 *  the frames the switch is drawn in. Scrolled to sooner, they come at once. */
const FILL_LATER = 350;

/** A new page in `group`, or the first folder, or a folder made with the default name when there is none. */
export function newItemIn(notes: NotesState, group: string | null | undefined, fallback?: string): void {
  const make = (own: string | null) => {
    const into = group || own || folderForNew(undefined, notes.notebooks);
    if (into) void notes.createPage(into);
    else if (fallback) void notes.createNotebook(fallback).then((made) => { if (made) void notes.createPage(made); });
  };
  if (group || !hasOwnFolder()) make(null); else void ownFolder(notes).then(make);
}
/** A page made from one of the app's starts (starts.ts), in the first folder, or a folder made with the default name. */
export async function startPage(notes: NotesState, start: PageStart, fallback: string): Promise<void> {
  const into = (await ownFolder(notes)) ?? notes.notebooks.find((n) => !isTemplate(`${n.name}/`))?.name ?? (await notes.createNotebook(fallback));
  const now = new Date();
  if (into) await notes.createPage(into, fillTemplate(start.title, now), fillTemplate(start.content, now));
}
/** The list panel's name for each app that uses this list, as the panel's header names it (OWN_LIST in window/parts.tsx). */
const LIST_NAME: Record<string, string> = { Notes: 'Notebooks', Docs: 'Documents', Slides: 'Decks', Design: 'Designs', Whiteboard: 'Boards', Music: 'Songs', Research: 'Reports', Dashboards: 'Dashboards' };

export const NOTES_WORDS: SidebarWords = { app: 'Notes', group: 'notebook', groups: 'Notebooks', item: 'note', items: 'notes', about: 'Pages are kept as Markdown files in your workspace, so the agent can read and edit them too.', defaultGroup: 'Notes' };
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
/** How long something stays in the Trash before it goes for good (30 days, as moves.rs keeps it). */
export function trashLeft(deletedMs: number, now: number): string {
  // Never more than 30: the list's clock moves once a minute, so something can be deleted after it.
  const days = Math.min(30, Math.ceil((deletedMs + 30 * 86_400_000 - now) / 86_400_000));
  return days <= 1 ? 'Goes today' : `${days} days left`;
}

/**
 * `tags`: the sidebar has a Tags section (Notes): every `#tag` in the pages, and choosing one lists the pages with it.
 * Pages pinned to the sidebar are listed first, under Pinned. Each page shows how it starts and when it was edited.
 */
/** A note's date in the list, as Mail shows a message's: the time today, the weekday this week, the day before that. */
export function listDate(ms: number, now: number): string {
  const d = new Date(ms);
  if (d.toDateString() === new Date(now).toDateString()) return timeLabel(d);
  if (now - ms < 6 * 86_400_000 && ms <= now) return weekdayLabel(d);
  return dayLabel(d, { now: new Date(now) });
}

/** The space showing, as an app's list needs it: its name, whether it holds a page, and adding or removing one. */
export interface ListSpace { name: string; holds: (path: string) => boolean; add: (path: string, title: string) => void; remove: (path: string) => void }
const ONLY_KEY = 'mobius.space.only';
const ONLY_EVENT = 'mobius:space-only';
/** Whether the apps' lists show only what the space holds: one choice for every list, kept between openings. */
export function useOnlySpace(): [boolean, (on: boolean) => void] {
  const read = () => { try { return window.localStorage.getItem(ONLY_KEY) === '1'; } catch { return false; } };
  const [only, setOnly] = useState(read);
  useEffect(() => { const on = () => setOnly(read()); window.addEventListener(ONLY_EVENT, on); return () => window.removeEventListener(ONLY_EVENT, on); }, []);
  return [only, (on) => { try { window.localStorage.setItem(ONLY_KEY, on ? '1' : '0'); } catch { /* kept while open */ } setOnly(on); window.dispatchEvent(new Event(ONLY_EVENT)); }];
}

const NO_GUESTS: readonly Guest[] = [];
export function NotesSidebar({ notes, pin, changed, pinned, onPin, words = NOTES_WORDS, starts, onStart, tags: withTags = false, synced, folder, sort = 'edited', space = null, guests = NO_GUESTS, waiting, icon, onHost, inside, picture }: { /** A file's own picture, drawn before its name (Design, Board, CAD, Scene). */ picture?: (page: NotePage) => ReactNode; /** What the open one holds, listed after the folders (Whiteboard's sections). */ inside?: ReactNode; /** Places where something from Mobius waits, listed below everything else. */ waiting?: ComponentProps<typeof FromMobius>['waiting']; /** Things of other apps kept in this list (guest-pages.ts); `icon` then marks the app's own pages, and `onHost` brings the app itself on screen when one of its pages is chosen from a guest's. */ guests?: readonly Guest[]; icon?: ReactNode; onHost?: () => void; /** The space the window is in (docs/design/spaces.md): the list can be narrowed to what the space holds, and a page's menu adds it to the space or takes it out. */ space?: ListSpace | null; /** The app's folder in the workspace (`notes`, `docs`): given, a group's menu offers sharing it with people, and a page's its version history. */ folder?: string; sort?: NoteSort; synced?: (folder: string) => ReactNode; notes: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; pinned?: ReadonlySet<string>; onPin?: (path: string, title: string) => void; words?: SidebarWords; starts?: readonly Start[]; onStart?: (prompt: string) => void; tags?: boolean }) {
  const [query, setQuery] = useState('');
  /** The picture of a page a search found, which knows only its path. */
  const pictureAt = (path: string) => { const pg = picture && notes.notebooks.flatMap((n) => n.pages).find((p) => p.path === path); return pg ? picture(pg) : undefined; };
  /** The guest on screen; none when the app itself is. */
  const visiting = guests.find((g) => g.showing);
  const openPage = (pg: ListedPage) => {
    if (pg.from) { pg.from.enter(); void pg.from.state.open(pg.path, pg.title); return; }
    if (visiting) onHost?.();
    void notes.open(pg.path, pg.title);
  };
  const isOpen = (path: string, from?: Guest) => (from ? from.showing && (from.current === undefined ? from.state.page?.path : from.current) === path : !visiting && notes.page?.path === path);
  const [only, setOnly] = useOnlySpace();
  const narrowed = space !== null && only;
  const [tag, setTag] = useState<string | null>(null);
  const sharing = useFolderSharing();
  useEffect(() => (withTags ? onShowTag((t) => { setQuery(''); setTag(t); }) : undefined), [withTags]);
  // Every note's pictures and files in one place (Notes menu, View attachments).
  const [attachments, setAttachments] = useState(false);
  useEffect(() => (notes.kind === 'notes' ? onCommand('show-attachments', () => setAttachments(true)) : undefined), [notes.kind]);
  const allPages = useMemo(() => notes.notebooks.flatMap((nb) => nb.pages.map((pg) => ({ ...pg, notebook: nb.name }))), [notes.notebooks]);
  // A page Mobius changed in its last turn opens when none is, once, so a visit after asking lands on it.
  const offered = useRef(false);
  useEffect(() => {
    if (offered.current || notes.page || !changed?.size) return;
    const made = allPages.filter((pg) => changed.has(pg.path)).sort((a, b) => b.modified - a.modified)[0];
    if (!made) return;
    offered.current = true;
    notes.openIfIdle(made.path, made.title);
  }, [changed, allPages]); // eslint-disable-line react-hooks/exhaustive-deps
  const tagList = useMemo(() => (withTags ? tagCounts(allPages) : []), [withTags, allPages]);
  const pinnedPages = useMemo(() => sortPages(allPages.filter((pg) => pinned?.has(pg.path)), sort), [allPages, pinned, sort]);
  // Each notebook's notes in the order chosen in View (Sort notes by …), pinned ones first.
  const sorted = useMemo(() => new Map(notes.notebooks.map((nb) => [nb.name, sort === 'edited' && !pinned?.size ? nb.pages : sortPages(nb.pages, sort, pinned)])), [notes.notebooks, sort, pinned]);
  const folders = useMemo(() => foldersWith(notes.notebooks, guests), [notes.notebooks, guests]);
  const mixed = useMemo(() => new Map(folders.filter((f) => f.pages.some((pg) => pg.from)).map((f) => [f.name, sortPages(f.pages, sort, pinned)])), [folders, sort, pinned]);
  const pagesOf = (nb: { name: string; pages: ListedPage[] }): ListedPage[] => mixed.get(nb.name) ?? sorted.get(nb.name) ?? nb.pages;
  const inSpace = useMemo(() => (space ? allPages.filter((pg) => space.holds(pg.path)).sort((a, b) => b.modified - a.modified) : []), [space, allPages]);
  const tagged = useMemo(() => (tag ? allPages.filter((pg) => hasTag(pg.tags, tag)).sort((a, b) => b.modified - a.modified) : []), [tag, allPages]);
  // Smart folders (Notes): saved searches that fill themselves, listed above Tags.
  const smartOn = notes.kind === 'notes';
  const [smart, setSmartRaw] = useState<SmartFolder[]>(() => (smartOn ? loadSmart(notes.kind) : []));
  const setSmart = (next: SmartFolder[]) => { setSmartRaw(next); saveSmart(notes.kind, next); };
  const [openSmart, setOpenSmart] = useState<string | null>(null);
  const [saving, setSaving] = useState<{ find: Omit<SmartFolder, 'name'>; name: string } | null>(null);
  const smartFolder = smart.find((f) => f.name === openSmart) ?? null;
  const [smartFound, setSmartFound] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (!smartFolder?.words) { setSmartFound(null); return undefined; }
    let live = true;
    void notes.search(smartFolder.words).then((h) => { if (live) setSmartFound(new Set(h.map((x) => x.path))); });
    return () => { live = false; };
  }, [smartFolder?.words, notes.search, notes.notebooks]); // eslint-disable-line react-hooks/exhaustive-deps
  const savedSearch = (find: Omit<SmartFolder, 'name'>) => setSaving({ find, name: find.words || find.tags.map((t) => `#${t}`).join(' ') || 'Smart folder' });
  const saveButton = (find: Omit<SmartFolder, 'name'>) => smartOn && (find.words || find.tags.length || find.days) ? (
    <button type="button" className="strip-btn" aria-label="Save as smart folder" title="Save this search as a smart folder: it fills itself as notes change" onClick={() => savedSearch(find)}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 6.5h5l1.5 1.5h6.5v7.5h-13zM10 10.5v3.5M8.25 12.25h3.5" /></svg>
    </button>
  ) : null;
  // "Edited 5 min ago" counts on, so the rows are read again each minute.
  const [now, setNow] = useState(() => Date.now());
  const smartPages = (f: SmartFolder) => allPages.filter((pg) => fitsSmart(pg, f, now) && (!f.words || (f === smartFolder && smartFound?.has(pg.path)))).sort((a, b) => b.modified - a.modified);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(t); }, []);
  useEffect(() => setNow(Date.now()), [notes.notebooks]);
  // The Trash starts folded, and stays as the person left it while it empties and fills again.
  const [trashOpen, setTrashOpen] = useState(false);
  const [closedSections, setClosedSections] = useState<Set<string>>(new Set());
  const toggleSection = (name: string) => setClosedSections((s) => { const n = new Set(s); if (n.has(name)) n.delete(name); else n.add(name); return n; });
  const [hits, setHits] = useState<(NoteHit & { from?: Guest })[] | null>(null);
  const [naming, setNaming] = useState(false);
  // The menus' New notebook opens the same naming field.
  useEffect(() => onCommand(words === NOTES_WORDS ? 'new-notebook' : 'new-folder', () => setNaming(true)), [words]);
  const [name, setName] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; page: ListedPage; row?: HTMLElement } | null>(null);
  // A notebook's own menu (Rename, Move to Trash), the notebook being renamed, and one thing in the Trash's menu.
  const [bookMenu, setBookMenu] = useState<{ x: number; y: number; name: string } | null>(null);
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const [trashMenu, setTrashMenu] = useState<{ x: number; y: number; item: DeletedNote; state: NotesState } | null>(null);
  const [emptying, setEmptying] = useState(false);
  const atFocus = () => { const r = (document.activeElement as HTMLElement | null)?.getBoundingClientRect(); return { x: r ? r.left + 24 : 80, y: r ? r.bottom : 80 }; };
  const rename = async (event: FormEvent) => {
    event.preventDefault();
    if (!renaming || !notes.renameNotebook) return;
    const to = renaming.to.trim();
    if (!to || to === renaming.from || (await notes.renameNotebook(renaming.from, to))) setRenaming(null);
  };
  const ownBook = (name: string) => notes.notebooks.some((nb) => nb.name === name);
  /** A guest's page can move among its own folders and be deleted, unless it belongs to something else. */
  const guestMenu = (pg: ListedPage, g: Guest, row: HTMLElement | undefined): object[] => [
    ...(g.fixed?.(pg.path) ? [] : [
      ...(g.state.move ? g.state.notebooks.filter((f) => f.name !== pg.path.split('/')[0] && !g.fixed?.(`${f.name}/`)).map((f, i) => ({ action: 'move', label: `Move to ${f.name}`, separated: i === 0, run: () => void g.state.move?.(pg.path, f.name) })) : []),
      g.state.trash
        ? { action: 'delete', label: 'Move to Trash', keys: 'Del', danger: true, separated: true, run: () => toTrash(pg, row ?? null) }
        : { action: 'delete', label: `Delete ${g.words.item}…`, danger: true, run: () => setConfirming(pg.path) },
    ]),
    ...(g.folder ? sharing.fileEntries(`${g.folder}/${pg.path}`) : []),
  ];
  const bookActions = notes.renameNotebook !== undefined || notes.trashNotebook !== undefined;
  const openNotebook = folderForNew((visiting && !visiting.apart ? visiting.state : notes).page?.path, notes.notebooks);
  /** The guests with a folder of this name, for its menu and its New. */
  const guestsIn = (name: string) => guests.filter((g) => (g.folders ?? []).some((f) => f.name === name && f.pages.some((pg) => pg.path.startsWith(`${name}/`))));
  const guestEntries = (name: string) => guestsIn(name).flatMap((g) => [...(g.folderMenu?.(name) ?? []), ...(g.folder ? sharing.entries(`${g.folder}/${name}`).map((e, i) => ({ ...e, separated: i === 0 })) : [])]);
  /** A list's thing into the Trash, and focus to the row after it (or before), so the keyboard stays in the list. */
  const toTrash = (pg: ListedPage, row: HTMLElement | null) => {
    const li = row?.closest('li');
    const near = (li?.nextElementSibling ?? li?.previousElementSibling)?.querySelector<HTMLElement>('.list-row');
    void (pg.from?.state ?? notes).trash?.(pg.path).then(() => requestAnimationFrame(() => near?.focus()));
  };
  const canTrash = (pg: ListedPage) => (pg.from?.state ?? notes).trash !== undefined && !pg.from?.fixed?.(pg.path);
  // The Trash holds what was deleted here of every kind; each goes back to where it came from.
  const trashed = [notes, ...guests.map((g) => g.state)].flatMap((state) => (state.trashed ?? []).map((item) => ({ item, state }))).sort((a, b) => b.item.deletedMs - a.item.deletedMs);
  // An app shows the Undo of its own page; this list shows it while that app is not the one on screen.
  const undo = [{ state: notes, off: visiting !== undefined }, ...guests.map((g) => ({ state: g.state, off: !g.showing || g.current === null }))].find((x) => x.off && x.state.justTrashed)?.state;
  /** A new page of the app's own in `name`, made when only a guest has a folder called that. */
  const newIn = async (name: string | undefined) => {
    if (visiting) onHost?.();
    if (name && !notes.notebooks.some((nb) => nb.name === name)) { const made = await notes.createNotebook(name); if (made) await notes.createPage(made); return; }
    newItemIn(notes, name, words.defaultGroup);
  };
  // Long notebooks are drawn in part, and more as the list is scrolled; the open page is always drawn.
  const [rows, setRows] = useState(() => firstFrameRows(words === NOTES_WORDS));
  const more = useCallback(() => setRows((n) => n + MORE_ROWS), []);
  // The visit shows the page with a screenful of rows; the rest of the first hundred follow once the switch has played.
  // Drawn a frame later, as they were, they cost the second frame of every switch to Notes about a third of its time.
  const fill = useCallback(() => setRows((n) => Math.max(n, FIRST_ROWS)), []);
  useEffect(() => {
    const t = window.setTimeout(fill, FILL_LATER);
    return () => window.clearTimeout(t);
  }, [fill]);
  const drawn = (pages: ListedPage[]) => {
    const open = pages.findIndex((pg) => isOpen(pg.path, pg.from));
    return pages.slice(0, Math.max(rows, open + 1));
  };

  useEffect(() => {
    if (!query.trim()) { setHits(null); return; }
    let live = true;
    const t = window.setTimeout(() => void Promise.all([notes.search(query), ...guests.map((g) => g.state.search(query).then((h) => h.map((hit) => ({ ...hit, from: g }))))]).then((all) => { if (live) setHits(all.flat()); }), 150);
    return () => { live = false; window.clearTimeout(t); };
  }, [query, notes.search, folders]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const made = await notes.createNotebook(name.trim() || cap(words.group));
    if (made) { setNaming(false); setName(''); await notes.createPage(made); }
  };
  const newItem = () => void newIn(openNotebook);


  /** One page in the list: its title, then when it was edited and how it starts; Pin on hover. `where` names its notebook. */
  const pageRow = (pg: ListedPage, where?: string, key = pg.path) => {
    // Listed by when they were made, a row shows that date; otherwise its last edit.
    const made = sort === 'created';
    const date = made ? createdOf(pg) : pg.modified;
    const when = relativeTime(date, Math.max(now, date));
    // The title with its date at the end (as Mail dates a message: "9:02" today, "Tue", "3 Nov"). Notes adds one grey
    // line of how it starts, so every note is one height; other apps (Design, Whiteboard, Research) are one line unless
    // there is a notebook or a start to show.
    const notesRow = words === NOTES_WORDS;
    const second = [where, pg.from ? cap(pg.from.words.item) : pg.preview].filter(Boolean).join(' · ');
    return (
      <SidebarRow key={pg.from ? `${pg.from.app}:${key}` : key} label={pg.as ?? pg.title} icon={pg.mark ?? pg.from?.icon ?? picture?.(pg) ?? (guests.length ? icon : undefined)} sub={notesRow ? (second || '\u00a0') : (pg.from ? where : second) || undefined}
        title={when ? `${made ? 'Created' : 'Edited'} ${when}` : undefined}
        tipAt={notesRow && date > 0 ? 'end' : undefined}
        current={isOpen(pg.path, pg.from)} proposed={(pg.from ? pg.from.changed : changed)?.has(pg.path) === true}
        onSelect={() => openPage(pg)}
        onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, page: pg, row: e.currentTarget }); }}
        onKeyDown={canTrash(pg) ? (e) => { if (e.key === 'Delete') { e.preventDefault(); toTrash(pg, e.currentTarget); } } : undefined}
        trail={<>
          {pg.from?.count?.(pg.path) ? <span className="note-side-when" title={`${pg.from.count(pg.path)} to study today`}>{pg.from.count(pg.path)}</span>
            : date > 0 && <span className="note-side-when" aria-hidden="true">{listDate(date, now)}</span>}
          {onPin && !pg.from && <button type="button" className="note-delete note-pin" aria-pressed={pinned?.has(pg.path) ?? false} aria-label={pinned?.has(pg.path) ? `Unpin ${pg.title}` : `Pin ${pg.title}`} title={pinned?.has(pg.path) ? 'Unpin' : 'Pin'} onClick={() => onPin(pg.path, pg.title)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3h6M8 3v6l-3 4h10l-3-4V3M10 13v4" /></svg>
          </button>}
          {/* Delete is in the row's menu, not on hover; choosing it asks once more, here in the row. It goes away when
              focus moves to something else, not when the closing menu leaves focus nowhere. */}
          {confirming === pg.path && (
            <button type="button" autoFocus className="note-delete confirm" aria-label={`Confirm delete ${pg.title}`} onClick={() => { setConfirming(null); void (pg.from?.state ?? notes).remove(pg.path); }} onBlur={(e) => { const to = e.relatedTarget as Node | null; if (to && !e.currentTarget.parentElement?.contains(to)) setConfirming(null); }} onKeyDown={(e) => { if (e.key === 'Escape') setConfirming(null); }}>Delete</button>
          )}
        </>} />
    );
  };
  /** The guest whose section this is, when the app has no folder of that name itself. */
  const apart = (nb: { name: string; own: boolean }) => (nb.own ? undefined : guestsIn(nb.name).find((g) => g.apart));
  /** A folding section of the list (Pinned, Tags, a notebook); folded ones stay folded while the app is open. */
  const fold = (name: string) => ({ foldable: true, open: !closedSections.has(name), onToggle: () => toggleSection(name) });
  // The button that attaches or floats the list sits beside the first section's name, as in every app.
  const first = pinnedPages.length > 0 ? 'Pinned' : folders[0]?.name;
  const lead = (name: string) => (name === first ? pin : null);

  /** How many rows stand above each folder's own, in the folders that are open. */
  const above = new Map<string, number>();
  folders.reduce((n, nb) => { above.set(nb.name, n); return n + (closedSections.has(`notebook:${nb.name}`) ? 0 : nb.pages.length); }, 0);

  return (
    <AppSidebar label={LIST_NAME[words.app] ?? words.groups} className="notes-side" data-app={words === NOTES_WORDS ? 'notes' : undefined}>
      {/* New first, then Search, then the places: one order in every app. New goes in the folder that is open (or the first). */}
      {(openNotebook || words.defaultGroup) && (
        <SideNew item={words.item} onNew={newItem} title={openNotebook ? `New ${words.item} in ${openNotebook}` : `New ${words.item}`} {...(starts ? { starts } : {})} {...(onStart ? { onStart } : {})}
          {...(guests.length ? { others: guests.map((g) => ({ label: `New ${g.words.item}`, icon: g.icon, run: () => void makeGuest(g, openNotebook) })) } : {})} />
      )}
      <SidebarSearch label={`Search ${/^[A-Z0-9]+$/.test(words.app) ? words.app : words.app.toLowerCase()}`} value={query} onChange={(q) => { setQuery(q); if (q) setOpenSmart(null); }} />
      {saving && (
        <form className="notes-name" aria-label="New smart folder" onSubmit={(e) => { e.preventDefault(); const name = saving.name.trim(); if (!name) return; setSmart(withSmart(smart, { ...saving.find, name })); setSaving(null); setQuery(''); setTag(null); setOpenSmart(name); }}>
          <input autoFocus aria-label="Smart folder name" placeholder="Smart folder name" value={saving.name} maxLength={80} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setSaving({ ...saving, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') setSaving(null); }} />
          <button type="submit" className="btn primary">Save</button>
        </form>
      )}
      {guests.map((g) => (g.making ? <Fragment key={g.app}>{g.making}</Fragment> : null))}
      {naming && (
        <form className="notes-name" onSubmit={(e) => void submit(e)}>
          <input autoFocus aria-label={`${cap(words.group)} name`} placeholder={`${cap(words.group)} name`} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(false); }} />
          <button type="submit" className="btn primary">Create</button>
        </form>
      )}
      {space && hits === null && tag === null && !narrowed && (
        <button type="button" className="side-space" title={`List only the ${words.items} that are in ${space.name}`} onClick={() => setOnly(true)}>Only {space.name}</button>
      )}
      {narrowed && space && hits === null && tag === null ? (
        <SidebarSection title={space.name} action={<button type="button" className="strip-btn notes-tag-clear" aria-label={`Show every ${words.item}`} title={`Show every ${words.item}, not only those in ${space.name}`} onClick={() => setOnly(false)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>
          </button>}>
          {inSpace.length === 0 && <li className="side-empty">No {words.items} are in {space.name} yet. A {words.item}’s menu adds it.</li>}
          {inSpace.map((pg) => pageRow(pg, pg.notebook, `space:${pg.path}`))}
        </SidebarSection>
      ) : tag !== null && hits === null ? (
        <SidebarSection title={`#${tag}`} action={<>
          {saveButton({ words: '', tags: [tag.toLowerCase()] })}
          <button type="button" className="strip-btn notes-tag-clear" aria-label={`Show every ${words.item}`} title={`Show every ${words.item}`} onClick={() => setTag(null)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>
          </button>
        </>}>
          {tagged.length === 0 && <li className="side-empty">No {words.items} have this tag now.</li>}
          {tagged.map((pg) => pageRow(pg, pg.notebook, `tag:${pg.path}`))}
        </SidebarSection>
      ) : hits !== null ? (
        <SidebarSection title="Results" action={saveButton(parseSmart(query))}>
          {hits.length === 0 && <li className="side-empty">No {words.items} match.</li>}
          {hits.map((hit) => (
            <SidebarRow key={`${hit.from?.app ?? ''}:${hit.path}`} label={hit.title} icon={hit.from?.icon ?? pictureAt(hit.path) ?? (guests.length ? icon : undefined)} sub={`${hit.notebook}${hit.line ? ` — ${hit.line}` : ''}`} current={isOpen(hit.path, hit.from)} onSelect={() => openPage({ path: hit.path, title: hit.title, modified: 0, ...(hit.from ? { from: hit.from } : {}) })} />
          ))}
        </SidebarSection>
      ) : smartFolder ? (
        <SidebarSection title={smartFolder.name} action={<>
          <button type="button" className="strip-btn" aria-label={`Delete smart folder ${smartFolder.name}`} title="Delete this smart folder (its notes stay)" onClick={() => { setSmart(smart.filter((f) => f !== smartFolder)); setOpenSmart(null); }}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6h11M8 6V4.5h4V6M6 6l.8 10h6.4L14 6" /></svg>
          </button>
          <button type="button" className="strip-btn notes-tag-clear" aria-label={`Show every ${words.item}`} title={`Show every ${words.item}`} onClick={() => setOpenSmart(null)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>
          </button>
        </>}>
          <li className="notes-smart-what">{smartSummary(smartFolder)}</li>
          {smartFolder.words && smartFound === null ? null : smartPages(smartFolder).length === 0 && <li className="side-empty">No {words.items} fit now.</li>}
          {smartPages(smartFolder).map((pg) => pageRow(pg, pg.notebook, `smart:${pg.path}`))}
        </SidebarSection>
      ) : (
        <>
          {!notes.loaded && notes.available && (
            <ul className="notes-loading" aria-label={`Reading ${words.items}`}><li /><li /><li /></ul>
          )}
          {(notes.loaded || !notes.available) && folders.length === 0 && !naming && (
            <div className="side-empty notes-empty">
              <p>No {words.items} yet.</p>
            </div>
          )}
          {pinnedPages.length > 0 && (
            <SidebarSection title="Pinned" action={lead('Pinned')} {...fold('Pinned')}>
              {pinnedPages.map((pg) => pageRow(pg, pg.notebook, `pin:${pg.path}`))}
            </SidebarSection>
          )}
          {folders.map((nb) => (
            <SidebarSection key={nb.name} title={nb.name} {...fold(`notebook:${nb.name}`)} action={<>
              {synced?.(nb.name)}
              {folder && sharing.sharedAt(`${folder}/${nb.name}`) && <SharedMark share={sharing.sharedAt(`${folder}/${nb.name}`)!} />}
              {lead(nb.name)}
              {guestsIn(nb.name).map((g) => { const share = g.folder && sharing.sharedAt(`${g.folder}/${nb.name}`); return share ? <SharedMark key={g.app} share={share} /> : null; })}
              {((bookActions && nb.own) || guestEntries(nb.name).length > 0) && (
                <button type="button" className="strip-btn" aria-label={`${cap(nb.own ? words.group : guestsIn(nb.name)[0]!.words.group)} options for ${nb.name}`} title={`${cap(nb.own ? words.group : guestsIn(nb.name)[0]!.words.group)} options`} aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setBookMenu({ x: r.left, y: r.bottom, name: nb.name }); }}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h.01M10 10h.01M15 10h.01" /></svg>
                </button>
              )}
              <button type="button" className="strip-btn" aria-label={`New ${apart(nb)?.words.item ?? words.item} in ${nb.name}`} title={`New ${apart(nb)?.words.item ?? words.item}`} onClick={() => { const g = apart(nb); void (g ? makeGuest(g, nb.name) : newIn(nb.name)); }}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 5v10M5 10h10" /></svg>
              </button>
            </>}>
              {renaming?.from === nb.name && (
                <li className="notes-rename">
                  <form className="notes-name" onSubmit={(e) => void rename(e)}>
                    <input autoFocus aria-label={`New name for ${nb.name}`} value={renaming.to} maxLength={80} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setRenaming({ from: nb.name, to: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} />
                    <button type="submit" className="btn">Rename</button>
                  </form>
                </li>
              )}
              {nb.pages.length === 0 && <li className="side-empty">No {words.items} yet.</li>}
              {above.get(nb.name)! < FIRST_ROWS ? <>
                {drawn(pagesOf(nb)).map((pg) => pageRow(pg))}
                {nb.pages.length > drawn(pagesOf(nb)).length && <MoreRows onMore={rows < FIRST_ROWS ? fill : more} />}
              </> : (
                // Past the first hundred rows of the whole list: drawn once it is near, or twenty notebooks of a hundred notes are all drawn at once.
                <LongRows items={pagesOf(nb)} row={(pg) => pageRow(pg)} height={words === NOTES_WORDS ? 56 : 32} before={above.get(nb.name)!} total={above.get(nb.name)! + nb.pages.length} keep={pagesOf(nb).findIndex((pg) => isOpen(pg.path, pg.from))} />
              )}
            </SidebarSection>
          ))}
          {inside}
          {/* Design, Whiteboard and Research: New folder waits until there is something to put in one. Notes keeps New
              notebook, where making a notebook first is a common start. */}
          {!naming && (words === NOTES_WORDS || notes.notebooks.some((nb) => nb.pages.length > 0)) && (
            // An action, not a folder: muted, with + in the leading slot, so it never reads as a folder called New folder.
            <button type="button" className="side-new-row notes-new-group" title={`New ${words.group}`} onClick={() => setNaming(true)}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>
              <span>New {words.group}</span>
            </button>
          )}
          {smart.length > 0 && (
            <SidebarSection title="Smart folders" {...fold('Smart folders')}>
              {smart.map((f) => (
                <SidebarRow key={f.name} label={f.name} sub={smartSummary(f)} {...(f.words ? {} : { count: smartPages(f).length })} onSelect={() => { setQuery(''); setTag(null); setOpenSmart(f.name); }} />
              ))}
            </SidebarSection>
          )}
          {tagList.length > 0 && (
            <SidebarSection title="Tags" {...fold('Tags')}>
              {tagList.map((t) => (
                <SidebarRow key={t.tag} label={`#${t.tag}`} count={t.count} title={t.count === 1 ? `1 ${words.item}` : `${t.count} ${words.items}`} onSelect={() => { setQuery(''); setOpenSmart(null); setTag(t.tag); }} />
              ))}
            </SidebarSection>
          )}
          {trashed.length > 0 && (
            <SidebarSection title="Trash" foldable open={trashOpen} onToggle={setTrashOpen} action={emptying ? (
              <button type="button" autoFocus className="note-delete confirm" aria-label="Confirm empty Trash" onClick={() => { setEmptying(false); for (const state of new Set(trashed.map((t) => t.state))) void state.forget(null); }} onBlur={() => setEmptying(false)} onKeyDown={(e) => { if (e.key === 'Escape') setEmptying(false); }}>Empty</button>
            ) : (
              <button type="button" className="strip-btn" aria-label="Empty Trash" title="Empty Trash" onClick={() => setEmptying(true)}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 6h11M8 6V4.5h4V6M6 6l.8 10h6.4L14 6" /></svg>
              </button>
            )}>
              {trashed.map(({ item, state }) => (
                <SidebarRow key={item.id} label={item.title}
                  sub={`${item.kind === 'notebook' ? `${cap(words.group)}, ${item.pages === 1 ? `1 ${words.item}` : `${item.pages ?? 0} ${words.items}`}` : `From ${item.from.split('/')[0]}`} · ${trashLeft(item.deletedMs, now)}`}
                  onSelect={() => setTrashMenu({ ...atFocus(), item, state })}
                  onContextMenu={(e) => { e.preventDefault(); setTrashMenu({ x: e.clientX, y: e.clientY, item, state }); }} />
              ))}
            </SidebarSection>
          )}
          <FromMobius waiting={waiting ?? []} items={folders.flatMap((nb) => nb.pages.filter((pg) => (pg.from ? pg.from.changed : changed)?.has(pg.path)).map((pg) => ({ key: `${pg.from?.app ?? ''}:${pg.path}`, name: pg.as ?? pg.title, where: nb.name, current: isOpen(pg.path, pg.from), onOpen: () => openPage(pg) })))} />
        </>
      )}
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} label={menu.page.title} onClose={() => setMenu(null)} items={(menu.page.from ? [
          { action: 'open', run: () => openPage(menu.page) },
          ...guestMenu(menu.page, menu.page.from, menu.row),
        ] as ContextMenuItem[] : [
          { action: 'open', run: () => openPage(menu.page) },
          ...(onPin ? [{ action: pinned?.has(menu.page.path) ? 'unpin' : 'pin', run: () => onPin(menu.page.path, menu.page.title) }] : []),
          // Pieces (docs/design/pieces.md): the note beside whatever app is open, until it is put away.
          ...(notes.kind === 'notes' || notes.kind === 'docs' ? [{ label: 'Show beside', run: () => showPiece(notes.kind === 'docs' ? 'docs.page' : 'notes.page', menu.page.path, 'you', menu.page.title) }] : []),
          // Assign to Mobius (marked; assign.ts): the note or document is worked on in a chat of its own, in the
          // background, and comes back to Home's Inbox.
          ...(notes.kind === 'notes' || notes.kind === 'docs' ? assignEntries(() => pageAssignment(notes.kind as 'notes' | 'docs', menu.page), () => menu.row) : []),
          ...(space ? [space.holds(menu.page.path) ? { label: `Remove from ${space.name}`, run: () => space.remove(menu.page.path) } : { label: `Add to ${space.name}`, run: () => space.add(menu.page.path, menu.page.title) }] : []),
          ...(notes.kind === 'notes' ? [{ action: 'duplicate', run: () => void notes.duplicate(menu.page.path) }] : []),
          ...(notes.move ? notes.notebooks.filter((nb) => nb.name !== menu.page.path.split('/')[0]).map((nb, i) => ({ action: 'move', label: `Move to ${nb.name}`, separated: i === 0, run: () => void notes.move?.(menu.page.path, nb.name) })) : []),
          ...(folder ? sharing.fileEntries(`${folder}/${menu.page.path}`) : []),
          notes.trash
            ? { action: 'delete', label: 'Move to Trash', danger: true, separated: Boolean(folder && sharing.fileEntries(`${folder}/${menu.page.path}`).length), run: () => toTrash(menu.page, menu.row ?? null) }
            : { action: 'delete', label: `Delete ${words.item}…`, danger: true, run: () => setConfirming(menu.page.path) },
        ] as ContextMenuItem[])} />
      )}
      {bookMenu && (
        <ContextMenu x={bookMenu.x} y={bookMenu.y} label={bookMenu.name} onClose={() => setBookMenu(null)} items={([
          ...(notes.renameNotebook && ownBook(bookMenu.name) ? [{ action: 'rename', label: 'Rename', run: () => setRenaming({ from: bookMenu.name, to: bookMenu.name }) }] : []),
          ...(folder && ownBook(bookMenu.name) ? sharing.entries(`${folder}/${bookMenu.name}`) : []),
          ...guestEntries(bookMenu.name).map((e, i) => ({ ...e, ...(i === 0 && ownBook(bookMenu.name) ? { separated: true } : {}) })),
          ...(notes.trashNotebook && ownBook(bookMenu.name) ? [{ action: 'delete', label: 'Move to Trash', danger: true, separated: Boolean(folder), run: () => void notes.trashNotebook?.(bookMenu.name) }] : []),
        ] as ContextMenuItem[])} />
      )}
      {undo && createPortal(<UndoToast text={undo.justTrashed!.text} onUndo={() => void undo.restore(undo.justTrashed!.id)} onDismiss={undo.clearJustTrashed} />, document.body)}
      {folder && sharing.problem && <p className="field-error" role="alert">{sharing.problem} <button type="button" className="review-btn" onClick={sharing.clearProblem}>OK</button></p>}
      {folder && sharing.dialogs}
      {trashMenu && (
        <ContextMenu x={trashMenu.x} y={trashMenu.y} label={trashMenu.item.title} onClose={() => setTrashMenu(null)} items={([
          { action: 'undo', label: 'Put back', run: () => void trashMenu.state.restore(trashMenu.item.id) },
          { action: 'delete', label: 'Delete forever', danger: true, run: () => void trashMenu.state.forget(trashMenu.item.id) },
        ] as ContextMenuItem[])} />
      )}
      {notes.kind === 'notes' && <NoteAttachments open={attachments} notebooks={notes.notebooks} onClose={() => setAttachments(false)} onOpen={(path, title) => void notes.open(path, title)} />}
    </AppSidebar>
  );
}
