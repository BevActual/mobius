import { hasTag } from '../../common/pages/note-tags';

/**
 * A smart folder, as Apple Notes has them: a saved search that fills itself. Words are looked for in the notes' text,
 * every tag must be on a note, and `days` keeps only notes edited in the last so many days.
 */
export interface SmartFolder { name: string; words: string; tags: string[]; days?: number }

const KEY = (kind: string) => `mobius.${kind}.smart`;
const MAX = 30;

/** "budget #work #q1 edited:7d" as words "budget", tags work and q1, and edited in the last 7 days. */
export function parseSmart(query: string): Omit<SmartFolder, 'name'> {
  const tags: string[] = [];
  let days: number | undefined;
  const words: string[] = [];
  for (const part of query.trim().split(/\s+/).filter(Boolean)) {
    const tag = /^#([\p{L}\p{N}_/-]+)$/u.exec(part);
    const edited = /^edited:(\d{1,4})d$/i.exec(part);
    if (tag) { if (!tags.includes(tag[1]!.toLowerCase())) tags.push(tag[1]!.toLowerCase()); }
    else if (edited) days = Math.max(1, Number(edited[1]));
    else words.push(part);
  }
  return { words: words.join(' '), tags, ...(days ? { days } : {}) };
}

/** What a smart folder looks for, in words: "budget · #work · edited in the last 7 days". */
export function smartSummary(f: Omit<SmartFolder, 'name'>): string {
  return [f.words && `“${f.words}”`, ...f.tags.map((t) => `#${t}`), f.days && (f.days === 1 ? 'edited today' : `edited in the last ${f.days} days`)].filter(Boolean).join(' · ');
}

/** Whether a note fits the folder's tags and dates (its words are looked for by search). */
export function fitsSmart(page: { tags?: readonly string[]; modified: number }, f: Omit<SmartFolder, 'name'>, now: number): boolean {
  return f.tags.every((t) => hasTag(page.tags, t)) && (!f.days || now - page.modified <= f.days * 86_400_000);
}

export function loadSmart(kind: string): SmartFolder[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY(kind)) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((f): f is SmartFolder => !!f && typeof f.name === 'string' && typeof f.words === 'string' && Array.isArray(f.tags)).slice(0, MAX);
  } catch { return []; }
}

export function saveSmart(kind: string, folders: readonly SmartFolder[]): void {
  try { window.localStorage.setItem(KEY(kind), JSON.stringify(folders.slice(0, MAX))); } catch { /* kept while open */ }
}

/** A folder added, or put in place of one with the same name (names not minding case). */
export function withSmart(folders: readonly SmartFolder[], f: SmartFolder): SmartFolder[] {
  const name = f.name.trim();
  const rest = folders.filter((x) => x.name.toLowerCase() !== name.toLowerCase());
  return [...rest, { ...f, name }].sort((a, b) => a.name.localeCompare(b.name)).slice(0, MAX);
}
