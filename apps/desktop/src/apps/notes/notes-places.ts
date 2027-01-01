import type { Notebook } from '@mobius/shared';
import type { WallThing } from './wall-card';

/** What the wall shows: everything, what is pinned, one notebook, or what has one tag. */
export type NotesPlace = 'all' | 'pinned' | `book:${string}` | `tag:${string}`;

/** The notebook a place is, if it is one. */
export const bookOf = (place: NotesPlace): string | null => (place.startsWith('book:') ? place.slice(5) : null);

/** Knowledge keeps its pages in a folder called Pages, which says nothing here. */
export const bookLabel = (name: string, things: readonly WallThing[]): string =>
  name === 'Pages' && things.length > 0 && things.every((t) => t.kind === 'wiki') ? 'Knowledge' : name;

export const inPlace = (t: WallThing, place: NotesPlace, pinned: ReadonlySet<string>): boolean =>
  place === 'all' || (place === 'pinned' ? t.kind === 'notes' && pinned.has(t.path) : place.startsWith('tag:') ? t.tags.some((x) => x.toLowerCase() === place.slice(4)) : t.book === place.slice(5));

export interface PlacesList { pinned: number; books: { name: string; label: string; things: WallThing[]; /** A notebook of Notes, so it can be renamed, moved to the Trash and written in. */ own: boolean }[]; tags: { tag: string; label: string; count: number }[] }

/**
 * The list at the left: notebooks by name with what is in each (a deck and a page of Knowledge stand in the notebook of
 * their folder's name), and tags, the most used first. With `all`, Notes' own notebooks with nothing in them are listed too.
 */
export function placesOf(things: readonly WallThing[], notebooks: readonly Notebook[], pinned: ReadonlySet<string>, all: boolean): PlacesList {
  const books = new Map<string, WallThing[]>();
  if (all) for (const b of notebooks) if (b.name.toLowerCase() !== 'templates') books.set(b.name, []);
  const tags = new Map<string, { label: string; count: number }>();
  for (const t of things) {
    const book = books.get(t.book);
    if (book) book.push(t); else books.set(t.book, [t]);
    for (const x of new Set(t.tags.map((tag) => tag.toLowerCase()))) { const had = tags.get(x); if (had) had.count++; else tags.set(x, { label: t.tags.find((tag) => tag.toLowerCase() === x)!, count: 1 }); }
  }
  return {
    pinned: things.filter((t) => t.kind === 'notes' && pinned.has(t.path)).length,
    books: [...books].map(([name, list]) => ({ name, label: bookLabel(name, list), things: list, own: notebooks.some((b) => b.name === name) })).sort((a, b) => a.label.localeCompare(b.label)),
    tags: [...tags].map(([tag, x]) => ({ tag, ...x })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
  };
}

/** The place chosen, or everything once it is gone (its notebook renamed elsewhere, its last tag taken off). */
export const placeStill = (place: NotesPlace, list: PlacesList): NotesPlace => {
  if (place === 'pinned') return list.pinned ? place : 'all';
  if (place.startsWith('tag:')) return list.tags.some((t) => `tag:${t.tag}` === place) ? place : 'all';
  return place === 'all' || list.books.some((b) => `book:${b.name}` === place) ? place : 'all';
};
