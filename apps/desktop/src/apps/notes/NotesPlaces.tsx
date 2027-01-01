import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { isNotesFailure, type Notebook } from '@mobius/shared';
import type { NotesState } from '../../common/library/useNotes';
import { listDate, newItemIn } from '../../common/library/NotesSidebar';
import { noteSort } from '../../common/library/note-sort';
import { useOwnWork } from '../../common/library/own-work';
import type { HubTarget } from '../../common/work/search-hub';
import { PointMenu, UndoToast, useSideList, type MenuEntry } from '../../ui';
import { bookOf, inPlace, placeStill, placesOf, type NotesPlace, type PlacesList } from './notes-places';
import { wallThings, type WallThing } from './wall-card';
import { wallWay } from './wall-back';
import { calm, ms, token } from '../../common/library/wall-motion';
import './notes-places.css';

const svg = (d: string) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;
const ALL = svg('M3.500 4h5.500v6H3.500zM11 4h5.500v3.500H11zM11 9.500h5.500V16H11zM3.500 12H9v4H3.500z');
const PIN = svg('M7 3h6M8 3v6l-3 4h10l-3-4V3M10 13v4');
const BOOK = svg('M5 3.500h9.500v13H5zM5 3.500v13M8 7h3.500');
const FOLD = svg('M7.500 5.500l5 4.500-5 4.500');
const PLUS = svg('M10 4.500v11M4.500 10h11');
const NO_PINS: ReadonlySet<string> = new Set();
/** Rows of an open notebook before the rest are asked for. */
const SOME = 12;
/** What is dragged from the wall: a note's path. */
export const NOTE_DRAG = 'application/x-mobius-note';

/** Decks and Knowledge's pages, listed from their files and again when those change; null until they are. */
function useBooks(kind: 'cards' | 'wiki'): readonly Notebook[] | null {
  const [books, setBooks] = useState<readonly Notebook[] | null>(null);
  useEffect(() => {
    const api = window.mobius[kind];
    let live = true;
    const read = () => void (api?.list() ?? Promise.resolve([])).then((got) => { if (live) setBooks((had) => (isNotesFailure(got) ? had ?? [] : got)); }, () => { if (live) setBooks((had) => had ?? []); });
    read();
    const off = api?.onChanged(read);
    return () => { live = false; off?.(); };
  }, [kind]);
  return books;
}

interface Placed {
  /** Everything Notes has here, in its own order; null until all of it is listed. */
  all: readonly WallThing[] | null;
  /** What the wall shows of it. */
  place: NotesPlace; setPlace: (place: NotesPlace) => void;
  list: PlacesList; pinned: ReadonlySet<string>;
  /** The list stands at the left now; without it the wall says itself what it shows. */
  beside: boolean;
  /** Moves a note to another notebook, with Undo in a notice. */
  moveTo: (path: string, title: string, book: string) => void;
}
const NOTHING: PlacesList = { pinned: 0, books: [], tags: [] };
const PlacedContext = createContext<Placed>({ all: null, place: 'all', setPlace: () => undefined, list: NOTHING, pinned: NO_PINS, beside: true, moveTo: () => undefined });
export const usePlaced = (): Placed => useContext(PlacedContext);

/** The place and the notebooks folded open, kept while Mobius is open. */
let placeKept: NotesPlace = 'all';
const foldsKept = new Map<string, boolean>();

/**
 * Notes with the Desk on: the notebooks at the left, as Contacts has its people, and beside them the wall of what is in
 * the chosen one or the open note. In a small window only the wall or the note; the notebooks are under the name.
 */
export function NotesWithPlaces({ notes, pinned = NO_PINS, onOpen, onWiki, children }: {
  notes: NotesState; pinned?: ReadonlySet<string> | undefined;
  onOpen?: ((target: HubTarget) => void) | undefined; onWiki?: ((path: string, title: string) => void) | undefined;
  children: ReactNode;
}) {
  const own = useOwnWork(), sort = noteSort();
  const decks = useBooks('cards'), wiki = useBooks('wiki');
  const all = useMemo(() => (notes.loaded && decks !== null && wiki !== null ? wallThings({ notes: notes.notebooks, cards: onOpen ? decks : [], wiki: onWiki ? wiki : [] }, sort, own) : null),
    [notes.loaded, notes.notebooks, decks, wiki, sort, own, !onOpen, !onWiki]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => (all ? placesOf(all, notes.notebooks, pinned, own === null) : NOTHING), [all, notes.notebooks, pinned, own]);
  const [chosen, setChosen] = useState(placeKept);
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const sizes = new ResizeObserver(() => { if (el.clientWidth) setWide(el.clientWidth >= 800); });
    sizes.observe(el);
    return () => sizes.disconnect();
  }, []);
  const open = useSideList('notes', wide);
  // The page glides to its new place; it is laid out once, not on every frame.
  const pane = useRef<HTMLDivElement>(null), was = useRef<{ open: boolean; wide: boolean; left: number } | null>(null);
  useLayoutEffect(() => {
    const el = pane.current, before = was.current;
    if (!el) return;
    const left = el.offsetLeft;
    was.current = { open, wide, left };
    if (!before || before.wide !== wide || before.open === open || before.left === left || calm()) return;
    el.animate([{ transform: `translateX(${before.left - left}px)` }, { transform: 'none' }], { duration: ms('--dur-glide', 360), easing: token('--ease') || 'ease' });
  }, [open, wide]);
  const place = all ? placeStill(chosen, list) : chosen;
  const [moved, setMoved] = useState<{ text: string; undo: () => void } | null>(null);
  useEffect(() => { if (!moved) return undefined; const t = window.setTimeout(() => setMoved(null), 8000); return () => window.clearTimeout(t); }, [moved]);
  const move = useRef(notes.move);
  move.current = notes.move;
  const moveTo = useCallback((path: string, title: string, book: string) => {
    const from = path.split('/')[0]!;
    void move.current?.(path, book).then((now) => { if (now) setMoved({ text: `Moved “${title}” to ${book}`, undo: () => { setMoved(null); void move.current?.(now, from); } }); });
  }, []);
  const placed = useMemo((): Placed => ({ all, place, list, pinned, beside: open, moveTo, setPlace: (to) => { placeKept = to; setChosen(to); } }), [all, place, list, pinned, open, moveTo]);
  return (
    <PlacedContext.Provider value={placed}>
      <div ref={box} className="nplaces-view" data-wide={wide || undefined} data-open={open || undefined}>
        {wide && <Places notes={notes} onOpen={onOpen} onWiki={onWiki} />}
        <div ref={pane} className="nplaces-pane">{children}{moved && !notes.justTrashed && <UndoToast text={moved.text} onUndo={moved.undo} onDismiss={() => setMoved(null)} />}</div>
      </div>
    </PlacedContext.Provider>
  );
}

function Places({ notes, onOpen, onWiki }: { notes: NotesState; onOpen?: ((target: HubTarget) => void) | undefined; onWiki?: ((path: string, title: string) => void) | undefined }) {
  const { all, place, setPlace, list, moveTo } = usePlaced();
  const open = notes.page?.path;
  const [folds, setFolds] = useState(() => new Map(foldsKept));
  const [more, setMore] = useState<ReadonlySet<string>>(new Set());
  const [naming, setNaming] = useState<{ from: string | null; to: string } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; book: PlacesList['books'][number] } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const fold = (name: string, to: boolean) => { foldsKept.set(name, to); setFolds(new Map(foldsKept)); };
  /** The open note's notebook is open too, until it is folded. */
  const isOpen = (name: string) => folds.get(name) ?? (open?.split('/')[0] === name);
  const choose = async (to: NotesPlace) => {
    if (notes.page && !(await notes.clear())) return;
    setPlace(to);
    const book = bookOf(to);
    if (book) fold(book, true);
  };
  const openThing = (t: WallThing) => {
    if (t.kind === 'notes') { void notes.open(t.path, t.title); return; }
    wallWay.out = t.key;
    if (t.kind === 'cards') onOpen?.({ app: 'cards', path: t.path, title: t.title }); else onWiki?.(t.path, t.title);
  };
  const name = async (event: FormEvent) => {
    event.preventDefault();
    const to = naming?.to.trim();
    if (!naming || !to || to === naming.from) { setNaming(null); return; }
    const from = naming.from;
    const made = from === null ? await notes.createNotebook(to) : (await notes.renameNotebook?.(from, to)) ? to : null;
    if (!made) return;
    setNaming(null);
    if (from === null) await choose(`book:${made}`);
    else { fold(made, isOpen(from)); if (place === `book:${from}`) setPlace(`book:${made}`); }
  };
  const field = (label: string, action: string) => (
    <form className="nplaces-name" onSubmit={(e) => void name(e)}>
      <input autoFocus aria-label={label} placeholder={label} value={naming!.to} maxLength={80} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setNaming({ ...naming!, to: e.target.value })}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(null); } }} onBlur={(e) => { if (!e.currentTarget.form?.contains(e.relatedTarget as Node | null)) setNaming(null); }} />
      <button type="submit" className="btn primary">{action}</button>
    </form>
  );
  const entries = (b: PlacesList['books'][number]): MenuEntry[] => [
    { label: `New note in ${b.label}`, run: () => newItemIn(notes, b.name) },
    ...(notes.renameNotebook ? [{ label: 'Rename…', separated: true, run: () => setNaming({ from: b.name, to: b.name }) }] : []),
    ...(notes.trashNotebook ? [{ label: 'Move to Trash', danger: true, run: () => void notes.trashNotebook!(b.name) }] : []),
  ];
  const drop = (b: PlacesList['books'][number]) => (b.own && notes.move ? {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(NOTE_DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' as const; setOver(b.name); } },
    onDragLeave: () => setOver((o) => (o === b.name ? null : o)),
    onDrop: (e: DragEvent) => { const path = e.dataTransfer.getData(NOTE_DRAG); setOver(null); if (path) { e.preventDefault(); moveTo(path, all?.find((t) => t.kind === 'notes' && t.path === path)?.title ?? 'the note', b.name); } },
  } : {});
  // Up and Down go from row to row, as in every list.
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' || !(e.target as Element).matches('.nplaces-row')) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('.nplaces-row')];
    e.preventDefault();
    rows[rows.indexOf(e.target as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
  };
  const at = (to: NotesPlace) => (!open && place === to ? { 'aria-current': 'page' as const } : {});
  const now = Date.now();
  return (
    <nav className="nplaces" aria-label="Places in Notes" onKeyDown={keys}>
      <button type="button" className="nplaces-row" {...at('all')} onClick={() => void choose('all')}>{ALL}<span>All notes</span>{all && <small>{all.length}</small>}</button>
      {list.pinned > 0 && <button type="button" className="nplaces-row" {...at('pinned')} onClick={() => void choose('pinned')}>{PIN}<span>Pinned</span><small>{list.pinned}</small></button>}
      <div className="nplaces-head"><h2>Notebooks</h2><button type="button" aria-label="New notebook" title="New notebook" onClick={() => setNaming({ from: null, to: '' })}>{PLUS}</button></div>
      {naming?.from === null && field('Notebook name', 'Create')}
      <ul>
        {list.books.map((b) => {
          const wide = isOpen(b.name), rows = more.has(b.name) ? b.things : b.things.filter((t, i) => i < SOME || (t.kind === 'notes' && t.path === open));
          return (
            <li key={b.name}>
              {naming?.from === b.name ? field(`New name for ${b.label}`, 'Rename') : (
                <div className="nplaces-book" data-over={over === b.name || undefined} {...drop(b)}>
                  <button type="button" className="nplaces-row" {...at(`book:${b.name}`)} onClick={() => void choose(`book:${b.name}`)}
                    onContextMenu={(e) => { e.preventDefault(); if (b.own) setMenu({ x: e.clientX, y: e.clientY, book: b }); }}>{BOOK}<span>{b.label}</span><small>{b.things.length}</small></button>
                  {b.things.length > 0 && <button type="button" className="nplaces-fold" aria-expanded={wide} aria-label={`Notes in ${b.label}`} title={wide ? 'Hide its notes' : 'Show its notes'} onClick={() => fold(b.name, !wide)}>{FOLD}</button>}
                </div>
              )}
              {wide && b.things.length > 0 && (
                <ul className="nplaces-notes">
                  {rows.map((t) => (
                    <li key={t.key}><button type="button" className="nplaces-row" {...(t.kind === 'notes' && t.path === open ? { 'aria-current': 'page' as const } : {})} onClick={() => openThing(t)}><span>{t.title}</span><small>{t.kind === 'cards' ? 'Cards' : listDate(t.modified, now)}</small></button></li>
                  ))}
                  {rows.length < b.things.length && <li><button type="button" className="nplaces-row nplaces-more" onClick={() => setMore(new Set([...more, b.name]))}><span>{b.things.length - rows.length} more</span></button></li>}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {list.tags.length > 0 && <>
        <div className="nplaces-head"><h2>Tags</h2></div>
        <ul>{list.tags.map((t) => <li key={t.tag}><button type="button" className="nplaces-row" {...at(`tag:${t.tag}`)} onClick={() => void choose(`tag:${t.tag}`)}><span>#{t.label}</span><small>{t.count}</small></button></li>)}</ul>
      </>}
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.book.label} entries={entries(menu.book)} onClose={() => setMenu(null)} />}
    </nav>
  );
}

/** What the chosen place is called, for the wall when the list is folded away. */
export const placeName = ({ place, list }: Placed): string | null =>
  place === 'all' ? null : place === 'pinned' ? 'Pinned' : place.startsWith('tag:') ? `#${list.tags.find((t) => `tag:${t.tag}` === place)?.label ?? place.slice(4)}` : list.books.find((b) => `book:${b.name}` === place)?.label ?? bookOf(place);

/** What is on the wall now. In a notebook its name is said once, at the left, and not on every card. */
export const shownIn = (placed: Placed): readonly WallThing[] | null => (placed.all === null ? null : placed.place === 'all' ? placed.all : placed.all.filter((t) => inPlace(t, placed.place, placed.pinned)).map((t) => (bookOf(placed.place) === null ? t : { ...t, place: '' })));
