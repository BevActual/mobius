/**
 * Bookmark folders (docs/design/main-browser.md, piece 4): a folder is a path ("Bookmarks bar/Work"); a page with none
 * is in Other bookmarks. The bookmarks bar shows the "Bookmarks bar" folder: its folders first, then its pages in
 * their order, as Chrome's bar does (Chrome mixes them; Mobius keeps folders at the start).
 */
import type { BookmarkEntry } from '@mobius/shared';

export const BAR = 'Bookmarks bar';
export const OTHER = 'Other bookmarks';

/** The folder's own name: its last part; none is Other bookmarks. */
export function folderName(path: string): string {
  if (!path) return OTHER;
  return path.slice(path.lastIndexOf('/') + 1);
}

/** The folder a folder is in ('' at the top). */
export function parentOf(path: string): string {
  const at = path.lastIndexOf('/');
  return at < 0 ? '' : path.slice(0, at);
}

/** The pages directly in `folder`, in their order (newest first among equals). */
export function pagesIn(entries: readonly BookmarkEntry[], folder: string): BookmarkEntry[] {
  return entries.filter((e) => (e.folder ?? '') === folder).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || b.added - a.added);
}

/** Every folder that holds a page, with the folders above it, and the bar always; sorted with the bar first. */
export function allFolders(entries: readonly BookmarkEntry[], extra: readonly string[] = []): string[] {
  const out = new Set<string>([BAR]);
  for (const path of [...entries.map((e) => e.folder ?? ''), ...extra]) {
    const parts = path.split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i++) out.add(parts.slice(0, i).join('/'));
  }
  return [...out].sort((a, b) => (a === BAR ? -1 : b === BAR ? 1 : a.localeCompare(b)));
}

/** The folders directly inside `parent`. */
export function foldersIn(folders: readonly string[], parent: string): string[] {
  return folders.filter((f) => f !== parent && parentOf(f) === parent);
}

/** How a folder reads in a list: its path with " › " between the parts. */
export function folderLabel(path: string): string {
  return path ? path.split('/').join(' › ') : OTHER;
}

/** A folder path from what a person typed: parts trimmed, empty ones dropped, "/" not allowed inside a part. */
export function cleanFolder(text: string): string {
  return text.split('/').map((p) => p.trim().slice(0, 60)).filter(Boolean).slice(0, 8).join('/');
}

/** A folder's pages and the pages in the folders inside it, for its menu on the bar: [depth, page or folder]. */
export function folderTree(entries: readonly BookmarkEntry[], folders: readonly string[], folder: string, depth = 0): ({ kind: 'page'; page: BookmarkEntry; depth: number } | { kind: 'folder'; path: string; depth: number })[] {
  if (depth > 7) return [];
  const out: ({ kind: 'page'; page: BookmarkEntry; depth: number } | { kind: 'folder'; path: string; depth: number })[] = [];
  for (const inner of foldersIn(folders, folder)) {
    out.push({ kind: 'folder', path: inner, depth }, ...folderTree(entries, folders, inner, depth + 1));
  }
  for (const page of pagesIn(entries, folder)) out.push({ kind: 'page', page, depth });
  return out;
}

/** Whether the bar shows: the person's choice (Ctrl+Shift+B), else when the bar holds something. */
export function barShown(choice: boolean | null, entries: readonly BookmarkEntry[]): boolean {
  return choice ?? entries.some((e) => (e.folder ?? '') === BAR || (e.folder ?? '').startsWith(`${BAR}/`));
}

const KEY = 'mobius.browser.bookmarksBar';
export function loadBarChoice(): boolean | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === null ? null : v === '1';
  } catch {
    return null;
  }
}
export const BAR_CHANGED = 'mobius:bookmarks-bar';
export function saveBarChoice(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // Kept for this window only.
  }
  window.dispatchEvent(new Event(BAR_CHANGED));
}
