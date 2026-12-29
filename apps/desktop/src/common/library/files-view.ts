import type { FileEntry, FoundEntry } from '@mobius/shared';
import { describeChange } from '../../review/ReviewStrip';
import { ownerOf } from '../../review/review-view';
import { appOf } from '../../things';
import { appName } from '../../apps';

/** How the open folder is sorted: by a column, and which way. Folders stay first, as in Finder and Explorer. */
export interface FilesSort { by: 'name' | 'modified' | 'kind' | 'size'; down: boolean }

const BY_EXTENSION: Record<string, string> = {
  md: 'Markdown', txt: 'Text', csv: 'CSV', json: 'JSON', ics: 'Calendar', pdf: 'PDF', html: 'Web page', htm: 'Web page',
  png: 'Picture', jpg: 'Picture', jpeg: 'Picture', gif: 'Picture', webp: 'Picture', svg: 'Picture', heic: 'Picture',
  mp3: 'Audio', wav: 'Audio', m4a: 'Audio', mp4: 'Video', mov: 'Video', webm: 'Video', zip: 'Archive', sqlite: 'Database',
  js: 'Code', ts: 'Code', tsx: 'Code', py: 'Code', rs: 'Code', css: 'Code',
  docx: 'Word document', xlsx: 'Excel workbook', pptx: 'PowerPoint deck',
};

/** The picture a file of no app's own wears, by what it holds, so a folder of mixed files can be read at a glance. */
export type FileGlyph = 'file' | 'text' | 'picture' | 'audio' | 'video' | 'archive' | 'code' | 'table' | 'slides' | 'pdf' | 'database';
const GLYPH_BY_KIND: Record<string, FileGlyph> = {
  Markdown: 'text', Text: 'text', 'Word document': 'text', Picture: 'picture', Audio: 'audio', Video: 'video', Archive: 'archive', Code: 'code', JSON: 'code', 'Web page': 'code',
  CSV: 'table', 'Excel workbook': 'table', 'PowerPoint deck': 'slides', PDF: 'pdf', Database: 'database',
};
const GLYPH_BY_EXTENSION: Record<string, FileGlyph> = {
  rtf: 'text', doc: 'text', odt: 'text', log: 'text', tsv: 'table', xls: 'table', ods: 'table', ppt: 'slides', key: 'slides', odp: 'slides',
  bmp: 'picture', tif: 'picture', tiff: 'picture', avif: 'picture', flac: 'audio', ogg: 'audio', aac: 'audio', mkv: 'video', avi: 'video', m4v: 'video',
  tar: 'archive', gz: 'archive', '7z': 'archive', rar: 'archive', jsx: 'code', mjs: 'code', c: 'code', h: 'code', cpp: 'code', go: 'code', java: 'code', sh: 'code', toml: 'code', yaml: 'code', yml: 'code', xml: 'code', db: 'database',
};
export function fileGlyph(path: string): FileGlyph {
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  if (!ext) return 'file';
  return GLYPH_BY_KIND[BY_EXTENSION[ext] ?? ''] ?? GLYPH_BY_EXTENSION[ext] ?? 'file';
}

/** What an app keeps its own work as; other files in its folder (a picture in a note) go by their whole name. */
const OWN_WORK = /\.(md|json|csv|ics|vcf|ora|ipynb|sqlite)$/i;
/**
 * What a file is called where files from everywhere are listed together: as the app that opens it calls it. A document
 * or a note by its title, a person's card by their name, a sheet by its workbook, and an app's own work without its ending, since many files are
 * "Untitled.json" or "Sheet 1.csv". Any other file by its own name.
 */
export function shownName(e: Pick<FoundEntry, 'name' | 'path' | 'title' | 'type'>): string {
  const app = appOf(e.path);
  if (e.type === 'folder' || !app || app === 'code' || app === 'skills' || !e.path.includes('/') || !OWN_WORK.test(e.name)) return e.name;
  if (e.title) return e.title;
  const own = e.name.replace(OWN_WORK, '');
  const [, workbook, ...rest] = e.path.split('/');
  // A film's cut is the film: its project's name.
  if (app === 'video' && rest.length === 1 && e.name === 'cut.json') return workbook!;
  if (app !== 'sheets' || rest.length !== 1) return own;
  return own === 'Sheet 1' || own === workbook ? workbook! : `${workbook} · ${own}`;
}

/** An app's folder at the top of the workspace with nothing in it yet: made ahead by the app, not work to show. */
export const unusedFolder = (e: FileEntry): boolean => e.type === 'folder' && e.items === 0 && appOf(e.name) !== null;

/** What a row is, in a word or two: the app's kind for an app's file ("Note"), an app's own folder ("Notes folder"), else by its extension. */
export function fileKind(path: string, type: FileEntry['type']): string {
  const app = appOf(path);
  if (type === 'folder') return app && !path.includes('/') ? `${appName(app)} folder` : 'Folder';
  if (ownerOf(path)) { const kind = describeChange(path).kind; if (kind !== 'File') return kind; }
  const ext = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  return (ext && BY_EXTENSION[ext]) ?? (ext ? `${ext.toUpperCase()} file` : 'File');
}

const byName = (a: FileEntry, b: FileEntry) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

/** The folder's entries in the chosen order. Folders come first either way; ties fall back to the name. */
export function sortEntries(entries: readonly FileEntry[], sort: FilesSort, folder: string): FileEntry[] {
  const join = (name: string) => (folder ? `${folder}/${name}` : name);
  const dir = sort.down ? -1 : 1;
  const compare = (a: FileEntry, b: FileEntry): number => {
    if (sort.by === 'kind') return fileKind(join(a.name), a.type).localeCompare(fileKind(join(b.name), b.type)) || byName(a, b);
    if (sort.by === 'modified') return ((a.modified ?? 0) - (b.modified ?? 0)) || byName(a, b);
    if (sort.by === 'size') return ((a.bytes ?? 0) - (b.bytes ?? 0)) || byName(a, b);
    return byName(a, b);
  };
  return [...entries].sort((a, b) => (a.type !== b.type ? (a.type === 'folder' ? -1 : 1) : dir * compare(a, b)));
}

/** How Rename Items changes many names at once, as Finder's: replace words, add words, or a name with a number. */
export type ManyRename =
  | { kind: 'replace'; find: string; with: string }
  | { kind: 'add'; text: string; where: 'before' | 'after' }
  | { kind: 'number'; base: string; start: number; where: 'before' | 'after' };

/** "Report.final.pdf" as ["Report.final", ".pdf"]; a folder, or a name with no dot past its first letter, has none. */
export function nameParts(name: string, folder = false): [string, string] {
  const dot = folder ? -1 : name.lastIndexOf('.');
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
}

/** Each name changed one way, its extension kept (Replace looks in the whole name but the extension). */
export function renamedAll(names: readonly { name: string; folder?: boolean }[], how: ManyRename): string[] {
  const width = how.kind === 'number' ? String(how.start + names.length - 1).length : 0;
  return names.map((n, i) => {
    const [stem, ext] = nameParts(n.name, n.folder);
    switch (how.kind) {
      case 'replace': return how.find ? stem.split(how.find).join(how.with) + ext : n.name;
      case 'add': return (how.where === 'before' ? how.text + stem : stem + how.text) + ext;
      default: {
        const num = String(how.start + i).padStart(width, '0');
        const base = how.base.trim();
        return (base ? (how.where === 'before' ? `${num} ${base}` : `${base} ${num}`) : num) + ext;
      }
    }
  });
}

/**
 * Why the new names can't be used, or null: one left empty or with a slash, two the same, or one already taken by
 * something else in the folder (names not minding case, as Windows and macOS see them).
 */
export function manyRenameProblem(next: readonly string[], before: readonly string[], others: readonly string[]): string | null {
  if (next.some((n) => !n.trim() || n === '.' || n === '..')) return 'A name would be empty.';
  if (next.some((n) => /[/\\:*?"<>|]/.test(n))) return 'A name would have a character files can’t have (/ \\ : * ? " < > |).';
  const seen = new Set<string>();
  for (const n of next) { const k = n.toLowerCase(); if (seen.has(k)) return `Two would be called “${n}”.`; seen.add(k); }
  const mine = new Set(before.map((b) => b.toLowerCase()));
  const taken = next.find((n) => others.some((o) => o.toLowerCase() === n.toLowerCase() && !mine.has(o.toLowerCase())));
  return taken ? `“${taken}” is already in this folder.` : null;
}

/**
 * A folder as typed in Go to folder, as Finder's ⌘⇧G takes one: the workspace path's parts, with "/", "~/", "./",
 * "Workspace/" in front and a slash at the end left off; ".." goes up. Null when it would leave the workspace.
 */
export function typedFolderParts(text: string): string[] | null {
  const parts: string[] = [];
  const t = text.trim().replace(/\\/g, '/').replace(/^~\/?/, '').replace(/^workspace(\/|$)/i, '');
  for (const p of t.split('/')) {
    const part = p.trim();
    if (!part || part === '.') continue;
    if (part === '..') { if (parts.length === 0) return null; parts.pop(); continue; }
    parts.push(part);
  }
  return parts;
}

/** The folder among `folders` a typed part means: its own name or the name it shows as, any case. */
export function folderNamed(folders: readonly string[], typed: string, shownAs: (name: string) => string = (n) => n): string | null {
  const want = typed.toLocaleLowerCase();
  return folders.find((f) => f === typed) ?? folders.find((f) => f.toLocaleLowerCase() === want || shownAs(f).toLocaleLowerCase() === want) ?? null;
}

/** What a folder can be sorted by, by name, where there are no column headings to press. */
export const SORTS = [['name', 'Name'], ['modified', 'Date changed'], ['kind', 'Kind'], ['size', 'Size']] as const;
/** The two ways round for each: up, then down. */
export const SORT_ENDS = { name: ['A to Z', 'Z to A'], modified: ['Oldest first', 'Newest first'], kind: ['A to Z', 'Z to A'], size: ['Smallest first', 'Largest first'] } as const satisfies Record<FilesSort['by'], readonly [string, string]>;
