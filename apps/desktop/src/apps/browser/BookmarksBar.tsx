/**
 * The bookmarks bar under the address (docs/design/main-browser.md, piece 4), as Chrome's: the "Bookmarks bar"
 * folder's folders, then its pages. A page opens in this tab (Ctrl or middle click: a new tab); a folder opens a menu
 * of what is in it. Pages can be dragged along the bar. Ctrl+Shift+B shows or hides it; Ctrl+Shift+O opens the
 * bookmarks manager (Settings › Apps › Browser › Bookmarks).
 */
import { useEffect, useMemo, useState, useSyncExternalStore, type DragEvent, type MouseEvent as ReactMouseEvent } from 'react';
import type { BookmarkEntry } from '@mobius/shared';
import { BAR, BAR_CHANGED, allFolders, barShown, folderName, folderTree, foldersIn, loadBarChoice, pagesIn } from './bookmark-folders';
import { PointMenu, type MenuEntry } from '../../ui';

/** Asks the shell to open the bookmarks manager. */
export const OPEN_BOOKMARKS_MANAGER = 'mobius:open-bookmarks-manager';

const subscribe = (l: () => void) => { window.addEventListener(BAR_CHANGED, l); return () => window.removeEventListener(BAR_CHANGED, l); };

/** Whether the bar shows now: the person's choice, else when it holds something. */
export function useBarShown(entries: readonly BookmarkEntry[]): boolean {
  const choice = useSyncExternalStore(subscribe, () => loadBarChoice(), () => null);
  return barShown(choice, entries);
}

export function useAllBookmarks(): BookmarkEntry[] {
  const [list, setList] = useState<BookmarkEntry[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => void window.mobius.bookmarks.get('').then((b) => { if (live) setList(b); }).catch(() => {});
    load();
    const off = window.mobius.bookmarks.onChanged(load);
    return () => { live = false; off(); };
  }, []);
  return list;
}

function siteLetter(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').charAt(0).toUpperCase() || '·';
  } catch {
    return '·';
  }
}

export function BookmarksBar({ entries, onOpen }: { entries: readonly BookmarkEntry[]; onOpen: (url: string) => void }) {
  const folders = useMemo(() => allFolders(entries), [entries]);
  const pages = pagesIn(entries, BAR);
  const inner = foldersIn(folders, BAR);
  const [menu, setMenu] = useState<{ x: number; y: number; label: string; entries: MenuEntry[] } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const newTab = (url: string) => void window.mobius.browser.open(url);
  const open = (e: ReactMouseEvent, url: string) => {
    if (e.ctrlKey || e.metaKey || e.button === 1) newTab(url); else onOpen(url);
  };
  const pageMenu = (e: ReactMouseEvent, page: BookmarkEntry) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, label: page.title, entries: [
      { label: 'Open', run: () => onOpen(page.url) },
      { label: 'Open in new tab', run: () => newTab(page.url) },
      { label: 'Edit in the bookmarks manager…', keys: 'Ctrl+Shift+O', run: () => window.dispatchEvent(new Event(OPEN_BOOKMARKS_MANAGER)), separated: true },
      { label: 'Remove', danger: true, run: () => window.mobius.bookmarks.remove(page.url) },
    ] });
  };
  const folderMenu = (e: ReactMouseEvent<HTMLButtonElement>, path: string) => {
    const r = e.currentTarget.getBoundingClientRect();
    const rows = folderTree(entries, folders, path);
    const list: MenuEntry[] = rows.length ? rows.map((row) => row.kind === 'folder'
      ? { label: `${'\u2003'.repeat(row.depth)}${folderName(row.path)}`, disabled: true, run: () => {} }
      : { label: `${'\u2003'.repeat(row.depth)}${row.page.title}`, detail: undefined, run: () => onOpen(row.page.url) }) : [{ label: 'This folder is empty', disabled: true, run: () => {} }];
    const all = rows.filter((row) => row.kind === 'page');
    if (all.length > 1) list.push({ label: `Open all ${all.length} in new tabs`, separated: true, run: () => all.forEach((row) => row.kind === 'page' && newTab(row.page.url)) });
    setMenu({ x: r.left, y: r.bottom + 2, label: folderName(path), entries: list });
  };
  const drop = (e: DragEvent, before: string | null) => {
    e.preventDefault();
    const url = e.dataTransfer.getData('application/x-mobius-bookmark');
    setDragging(null);
    if (url && url !== before) void window.mobius.bookmarks.place?.(url, BAR, before);
  };
  return (
    <nav className="bookmarks-bar" aria-label="Bookmarks bar" onDragOver={(e) => { if (dragging) e.preventDefault(); }} onDrop={(e) => drop(e, null)}>
      {inner.map((path) => (
        <button key={path} type="button" className="bookmarks-bar-item" data-folder="" aria-haspopup="menu" title={folderName(path)} onClick={(e) => folderMenu(e, path)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6.5V15a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1h-6L8.5 5H4a1 1 0 0 0-1 1.5z" /></svg>
          <span>{folderName(path)}</span>
        </button>
      ))}
      {pages.map((page) => (
        <a key={page.url} href={page.url} className="bookmarks-bar-item" title={`${page.title}\n${page.url}`} draggable data-dragging={dragging === page.url || undefined}
          onClick={(e) => { e.preventDefault(); open(e, page.url); }}
          onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); newTab(page.url); } }}
          onContextMenu={(e) => pageMenu(e, page)}
          onDragStart={(e) => { e.dataTransfer.setData('application/x-mobius-bookmark', page.url); e.dataTransfer.effectAllowed = 'move'; setDragging(page.url); }}
          onDragEnd={() => setDragging(null)}
          onDragOver={(e) => { if (dragging) e.preventDefault(); }}
          onDrop={(e) => { e.stopPropagation(); drop(e, page.url); }}>
          <span className="bookmarks-bar-chip" aria-hidden="true">{siteLetter(page.url)}</span>
          <span>{page.title}</span>
        </a>
      ))}
      {inner.length === 0 && pages.length === 0 && <span className="bookmarks-bar-empty">For quick access, put bookmarks here in the bookmarks manager (Ctrl+Shift+O).</span>}
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.label} entries={menu.entries} onClose={() => setMenu(null)} />}
    </nav>
  );
}
