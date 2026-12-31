// Small parts of the main window that need nothing from it.
import { useState, useEffect } from 'react';
import { MenuBar } from './MenuBar';
import { type MenuItem, type Menu, type MenuContext, ZOOM_STEPS, nextZoom } from './menus';
import { describeCombo } from '@mobius/shared';
import type { AppId } from '../apps';
import { parseNotebook, notebookOutline } from '../apps/code/code-notebook';
import { APP_ICONS } from '../common/basics/Rail';
import { workWindow } from '../common/work/work-window';
import { useMobiusStepAside } from '../ui/PanelTabs';
import { type PanelSpec, type MenuEntry, type AppMenuState, type PanelsOfApp, type ShellPanel, usePanelEntries } from '../ui';
import { contactSheet } from '../common/media/picture';
import { MobiusMark } from '../common/basics/MobiusMark';


/** Focuses a task's row once its list shows (opened from Ctrl+K), trying for a moment while the list renders. */
export function focusTaskRow(text: string, tries = 20): void {
  const row = document.querySelector<HTMLElement>(`.tasks-page .task-line[aria-label="${CSS.escape(text)}"]`);
  if (row) { row.focus(); row.scrollIntoView({ block: 'nearest' }); return; }
  if (tries > 0) window.setTimeout(() => focusTaskRow(text, tries - 1), 50);
}

export const CORE_LABEL = { starting: 'Starting core…', ready: 'Core ready', restarting: 'Restarting core…', failed: 'Core unavailable' } as const;

export const NOTICES: Record<string, string> = {
  ask: 'Set up a model in Mobius to ask questions.',
  blocked: 'Mobius only opens web addresses (http or https).',
};

/** The key that shows and hides Mobius beside the work. */
/** Shows and hides Mobius beside the work: a key Mobius keeps for itself (FIXED_KEYS), which no shortcut can take. */
export const MOBIUS_KEYS = 'mod+shift+m';
/** Where the work tabs are kept between one opening of Mobius and the next. */
export const WORK_KEY = 'mobius.work.tabs';
export const MOVED_KEY = 'mobius.projects.moved';
export const SPACE_KEY = 'mobius.work.space';
/** This window, when it is a work window (a tab taken out): its tabs are its own and last while it is open. */
export const WORK_WINDOW = workWindow();
/** This window holds one document alone (docs/design/work-tabs.md, A document in its own window): its app. */
export const ALONE = WORK_WINDOW?.open?.alone ? WORK_WINDOW.open.app : null;

/** True while the window is narrower than `width` pixels. */
export function useNarrowWindow(width: number): boolean {
  const query = `(max-width: ${width - 1}px)`;
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const on = () => setNarrow(list.matches);
    list.addEventListener('change', on);
    return () => list.removeEventListener('change', on);
  }, [query]);
  return narrow;
}

/** The window's width, kept current as it is resized. */
export function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setWidth(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return width;
}

/** Who is using a tab while a task runs, as the tab says it. */

/** An album's photos as one numbered picture, for Make these match to look at (the first twenty, as shot). */
export async function albumSheet(read: (path: string) => Promise<unknown> | undefined, list: readonly { path: string }[]): Promise<string | null> {
  const got = await Promise.all(list.slice(0, 20).map((p) => Promise.resolve(read(p.path)).catch(() => null)));
  return contactSheet(got.flatMap((g) => (g && typeof g === 'object' && 'dataUrl' in g && typeof g.dataUrl === 'string' ? [g.dataUrl] : [])));
}

/**
 * Apps that own their list as a left panel of their own (docs/design/panel-layouts.md, "Default layout per app"): the
 * shell draws no list for them, and the panel is shown, hidden and sized per app like any other. The name is the
 * panel's header. Home's list is named for what it shows: chats, agents or activity.
 */
export const NO_PANELS: readonly PanelSpec[] = [];
/** A kind of thing in a list that keeps several kinds: its app's glyph, in the row's ink. */
export const sideIcon = (id: AppId) => <svg className="side-kind" viewBox="0 0 20 20" aria-hidden="true">{id === 'pdf' ? <path d="M5 2.500h7l3.500 3.500v11.500H5zM12 2.500V6h3.500M8 14.500c3-1.200 3.200-5.500 2-5.500s0 4 3 4.500" /> : id === 'publish' ? <><rect x="3.500" y="4" width="13" height="12.500" rx="1.500" /><path d="M3.500 8h13M8.500 8v8.500" /></> : APP_ICONS[id]}</svg>;
export const OWN_LIST: Partial<Record<AppId, string>> = {
  agent: 'Threads', mail: 'Mailboxes', contacts: 'Address book', messages: 'Conversations', calendar: 'Calendars', tasks: 'Lists', notes: 'Notebooks', cards: 'Notebooks', docs: 'Documents', pdf: 'Documents', publish: 'Documents', files: 'Places',
  reader: 'Library', research: 'Reports', wiki: 'Notebooks', views: 'Tables',
  skills: 'Store', sheets: 'Workbooks', database: 'Tables', forms: 'Tables', code: 'Explorer', terminal: 'Sessions', board: 'Boards', motion: 'Videos', cad: 'Parts', scene: 'Scenes', rooms: 'Homes', circuits: 'Circuits', notebook: 'Explorer', money: 'Books', health: 'Records', type: 'Designs', media: 'Shelves', recorder: 'Recordings', passwords: 'Vaults',
  photo: 'Albums', canvas: 'Pictures', studio: 'Songs', video: 'Videos', design: 'Designs', slides: 'Decks', browser: 'Tabs',
};
/** Lists of places, accounts or people rather than of the app's own things: they keep their name with the Desk on. */
const PLACES: ReadonlySet<AppId> = new Set<AppId>(['mail', 'calendar', 'contacts', 'messages', 'files', 'reader', 'media', 'passwords', 'code', 'notebook', 'terminal', 'skills', 'browser']);
/** What an app's list is called where it opens from the name (docs/design/desk.md): "All documents", "Mailboxes". */
export const deskList = (id: AppId, name: string): string => (id === 'contacts' ? 'Address books' : id === 'reader' ? 'Tabs' : PLACES.has(id) ? name : `All ${name.toLowerCase()}`);
/** What a thing kept in another app's list is, said after its folder in the bar. */
export const KIND_NAME: Partial<Record<AppId, string>> = { cards: 'Study cards', pdf: 'PDF', publish: 'Page layout', forms: 'Form', wiki: 'Page', notebook: 'Notebook', type: 'Typeface', motion: 'Animation' };
/** Apps that lay out panels of their own already: their list is handed to them, as one more of their panels. */
export const LIST_HANDED: readonly AppId[] = ['design', 'slides', 'research', 'tasks', 'video', 'code', 'studio', 'database', 'messages', 'photo', 'canvas', 'scene', 'cad', 'circuits'];

/** A ⋯-menu or toolbar row as a menu bar item. */
export const entryItems = (entries: MenuEntry[], prefix: string): MenuItem[] => entries.flatMap((e, i): MenuItem[] => [
  ...(e.separated && i > 0 ? [{ kind: 'separator' as const }] : []),
  { kind: 'item', id: `${prefix}-${i}`, label: e.label, run: e.run, ...(e.keys ? { keys: e.keys } : {}), ...(e.disabled ? { disabled: true } : {}), ...(e.checked !== undefined ? { checked: e.checked } : {}) },
]);

/** A menu's rows as the one-row bar lists them (the file name's menu, and Ctrl+K). */
export const moreEntries = (items: readonly MenuItem[]): MenuEntry[] => {
  let line = false;
  return items.flatMap((i) => {
    if (i.kind === 'separator') { line = true; return []; }
    const row: MenuEntry = { label: i.label, run: i.run, ...(i.keys ? { keys: describeCombo(i.keys, window.mobius.platform) } : {}), ...(i.disabled ? { disabled: true } : {}), ...(i.checked !== undefined ? { checked: i.checked } : {}), ...(line ? { separated: true } : {}) };
    line = false;
    return [row];
  });
};

/** An open notebook as Mobius reads it: its cells and a short account of what they gave, without figures. */
export const notebookText = (text: string) => { const nb = parseNotebook(text); return nb ? notebookOutline(nb) : text; };
