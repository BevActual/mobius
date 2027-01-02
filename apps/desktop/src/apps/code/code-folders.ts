/**
 * Several folders open together in Code, as one window of work: a website and its API, an app and the library it uses.
 * Each stays a project of its own (its files, git, tests and language servers); together they share the file list, the
 * editor's tabs, Search and Open a file. The first is the one the others were added to, and names the set's tab.
 */
import { nameAfter } from '../../common/library/moved';
import type { Move } from '../../things';

export interface FolderSet { folders: string[]; /** The folder last worked in, which opening the set goes back to. */ at?: string }

const KEY = 'mobius.code.folders';

export function readSets(raw: string | null): FolderSet[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(v)) return [];
    const seen = new Set<string>();
    const out: FolderSet[] = [];
    for (const s of v as { folders?: unknown; at?: unknown }[]) {
      if (!Array.isArray(s?.folders)) continue;
      const folders = s.folders.filter((f): f is string => typeof f === 'string' && !seen.has(f));
      if (new Set(folders).size < 2) continue;
      const own = [...new Set(folders)];
      own.forEach((f) => seen.add(f));
      out.push({ folders: own, ...(typeof s.at === 'string' && own.includes(s.at) ? { at: s.at } : {}) });
    }
    return out;
  } catch { return []; }
}
export const loadSets = (): FolderSet[] => { try { return readSets(window.localStorage.getItem(KEY)); } catch { return []; } };
export function keepSets(sets: readonly FolderSet[]): void {
  try { if (sets.length > 0) window.localStorage.setItem(KEY, JSON.stringify(sets)); else window.localStorage.removeItem(KEY); } catch { /* Not kept. */ }
}

/** The folders open with `project`, itself among them, in their order; just itself when it is on its own. */
export const foldersWith = (sets: readonly FolderSet[], project: string): readonly string[] => sets.find((s) => s.folders.includes(project))?.folders ?? [project];

/** `sets` with `name` taken out of the set it is in; a set of one is no set. */
export function withoutFolder(sets: readonly FolderSet[], name: string): FolderSet[] {
  return sets.map((s) => (s.folders.includes(name) ? { folders: s.folders.filter((f) => f !== name), ...(s.at && s.at !== name ? { at: s.at } : {}) } : s)).filter((s) => s.folders.length > 1);
}

/** `sets` with `name` added after the folders open with `beside`, leaving any other set it was in. */
export function withFolder(sets: readonly FolderSet[], beside: string, name: string): FolderSet[] {
  if (name === beside || foldersWith(sets, beside).includes(name)) return [...sets];
  const rest = withoutFolder(sets, name);
  const mine = rest.find((s) => s.folders.includes(beside));
  return mine ? rest.map((s) => (s === mine ? { ...s, folders: [...s.folders, name] } : s)) : [...rest, { folders: [beside, name] }];
}

/** `sets` noting that `project` is the folder being worked in; the same array when that was so already. */
export function workingIn(sets: readonly FolderSet[], project: string): readonly FolderSet[] {
  const mine = sets.find((s) => s.folders.includes(project));
  return !mine || mine.at === project ? sets : sets.map((s) => (s === mine ? { ...s, at: project } : s));
}

/** A file named with its folder, for what holds files of several (a dragged tab, the split's remembered file). */
export const placeKey = (project: string, path: string) => `//${project}/${path}`;
/** The folder and path in a `placeKey`; a plain path is `fallback`'s. */
export function placeOf(key: string, fallback: string): { project: string; path: string } {
  if (!key.startsWith('//')) return { project: fallback, path: key };
  const at = key.indexOf('/', 2);
  return at < 0 ? { project: fallback, path: key.slice(2) } : { project: key.slice(2, at), path: key.slice(at + 1) };
}

/** What Code's own names are after `moves`: a project's (one renamed is the same project), and a path's inside the project it was in. */
export function codeAfter(moves: readonly Move[]) {
  const project = (name: string): string => { const now = nameAfter('code', name, moves); return now && !now.includes('/') ? now : name; };
  const inside = (name: string) => (path: string): string => { const now = nameAfter('code', `${name}/${path}`, moves), start = `${project(name)}/`; return now?.startsWith(start) ? now.slice(start.length) : path; };
  return { project, inside };
}
