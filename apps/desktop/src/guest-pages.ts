import type { ReactNode } from 'react';
import type { Notebook, NotePage } from '@mobius/shared';
import type { AppId } from './apps';
import type { SidebarWords } from './NotesSidebar';
import type { NotesState } from './useNotes';

/**
 * Things kept in a bigger app's list (docs/design/guide.md, Apps that live in another): study cards in Notes, PDFs and
 * page layouts in Docs. A thing keeps its own screen and tools and its own folder on disk; only the list is shared. It
 * is listed in the folder of the same name, so notes on Spanish and the Spanish deck are found together.
 */
export interface Guest {
  app: AppId;
  state: NotesState;
  words: SidebarWords;
  icon: ReactNode;
  /** Its app is the one on screen, so its open thing is the current row. */
  showing: boolean;
  /** The app comes on screen, before one of its things opens. */
  enter: () => void;
  /** Pages Mobius's last turn changed. */
  changed?: ReadonlySet<string>;
  /** Something to do in a thing, shown in place of its date (cards to study today). */
  count?: (path: string) => number | undefined;
}
/** A page in a shared list; `from` is the guest it belongs to, none for the app's own. */
export type ListedPage = NotePage & { from?: Guest };
export interface ListedFolder { name: string; pages: ListedPage[]; /** The app has this folder itself, not only a guest. */ own: boolean }

/** The app's folders with the guests' things in them, then the folders only a guest has. An empty one of a guest's is left out. */
export function foldersWith(own: readonly Notebook[], guests: readonly Guest[]): ListedFolder[] {
  const folders = new Map<string, ListedFolder>(own.map((nb) => [nb.name, { name: nb.name, pages: nb.pages, own: true }]));
  for (const guest of guests) {
    for (const nb of guest.state.notebooks) {
      if (nb.pages.length === 0) continue;
      const pages = nb.pages.map((pg) => ({ ...pg, from: guest }));
      const folder = folders.get(nb.name);
      folders.set(nb.name, folder ? { ...folder, pages: [...folder.pages, ...pages] } : { name: nb.name, pages, own: false });
    }
  }
  return [...folders.values()];
}

/** Makes a guest's thing in `folder`, which it gets when it has none of that name, and brings its app on screen. */
export async function makeGuest(guest: Guest, folder: string | null | undefined): Promise<void> {
  const name = folder || guest.state.notebooks[0]?.name || guest.words.defaultGroup || guest.words.app;
  guest.enter();
  const into = guest.state.notebooks.some((nb) => nb.name === name) ? name : await guest.state.createNotebook(name);
  if (into) await guest.state.createPage(into, `Untitled ${guest.words.item}`);
}
