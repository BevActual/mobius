import type { ReactNode } from 'react';
import type { Notebook, NotePage } from '@mobius/shared';
import type { AppId } from '../../apps';
import type { SidebarWords } from '../library/NotesSidebar';
import type { MenuEntry } from '../../ui';
import type { NotesState } from '../library/useNotes';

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
  /** The open one, when that is not simply its state's page: null while the app shows a place of its own (Knowledge's graph). */
  current?: string | null;
  /** The folder of the workspace it is kept in, so its folders and pages can be shared from the list. */
  folder?: string;
  /** What it lists, when that is not its state's folders as they are. */
  folders?: readonly GuestFolder[];
  /** Its folders are sections of its own: a new note does not go in one. */
  apart?: boolean;
  /** One that stays where it is: it belongs to something else (a project's page). */
  fixed?: (path: string) => boolean;
  /** More for the menu of a folder that has its things. */
  folderMenu?: (folder: string) => MenuEntry[];
  /** Starts a new one, when it asks for a name first; `making` is where it asks. */
  newItem?: (folder: string | null | undefined) => void;
  making?: ReactNode;
}
/** A guest's page; `as` and `mark` are its name and icon in the list when they are not its own (a project's page, "Memory"). */
export type GuestPage = NotePage & { as?: string; mark?: ReactNode };
export interface GuestFolder { name: string; pages: GuestPage[] }
/** A page in a shared list; `from` is the guest it belongs to, none for the app's own. */
export type ListedPage = GuestPage & { from?: Guest };
export interface ListedFolder { name: string; pages: ListedPage[]; /** The app has this folder itself, not only a guest. */ own: boolean }

/** The app's folders with the guests' things in them, then the folders only a guest has. An empty one of a guest's is left out. */
export function foldersWith(own: readonly Notebook[], guests: readonly Guest[]): ListedFolder[] {
  const folders = new Map<string, ListedFolder>(own.map((nb) => [nb.name, { name: nb.name, pages: nb.pages, own: true }]));
  for (const guest of guests) {
    for (const nb of guest.folders ?? guest.state.notebooks) {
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
  if (guest.newItem) { guest.newItem(folder && guest.folders?.some((f) => f.name === folder) ? folder : null); return; }
  const name = folder || guest.state.notebooks[0]?.name || guest.words.defaultGroup || guest.words.app;
  guest.enter();
  const into = guest.state.notebooks.some((nb) => nb.name === name) ? name : await guest.state.createNotebook(name);
  if (into) await guest.state.createPage(into, `Untitled ${guest.words.item}`);
}
