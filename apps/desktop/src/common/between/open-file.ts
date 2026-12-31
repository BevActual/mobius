/**
 * Open in its app: a file that is not in the workspace yet (an email's or a chat's attachment) goes into the app that
 * works on its kind, and opens there. Word files become documents, Excel and CSV workbooks, PowerPoint decks, PDFs go
 * to PDF and pictures to Photo. Opened again, the copy made the first time opens, with whatever was changed in it.
 */
import { isNotesFailure, type MobiusBridge, type NotesFailure } from '@mobius/shared';
import type { HubTarget } from '../work/search-hub';

export type FileApp = 'docs' | 'sheets' | 'slides' | 'pdf' | 'photo';
const APP_NAMES: Record<FileApp, string> = { docs: 'Docs', sheets: 'Sheets', slides: 'Slides', pdf: 'PDF', photo: 'Photo' };
const KINDS: Record<string, FileApp> = { docx: 'docs', xlsx: 'sheets', xlsm: 'sheets', csv: 'sheets', tsv: 'sheets', pptx: 'slides', pdf: 'pdf', jpg: 'photo', jpeg: 'photo', png: 'photo', webp: 'photo', gif: 'photo' };

export const extOf = (name: string): string => (/\.([^./\\]+)$/.exec(name)?.[1] ?? '').toLowerCase();

/** The app a file opens in, by its name, or null when no app of Mobius's opens it. */
export function appForFile(name: string): { app: FileApp; name: string } | null {
  const app = KINDS[extOf(name)];
  return app ? { app, name: APP_NAMES[app] } : null;
}

/** Asks the main window to open a file in its app. */
export const OPEN_FILE_EVENT = 'mobius:open-file';
export interface OpenFile {
  name: string;
  base64: string;
  /** What it is, for good ("mail:<message>/<place>"): opening it again opens the copy made before. */
  from: string;
  /** The folder or album its copy goes in ("From Mail"). */
  into: string;
  /** Said when the copy is made, not each time it opens again. */
  first?: string;
}
export function openFile(detail: OpenFile): void {
  window.dispatchEvent(new CustomEvent<OpenFile>(OPEN_FILE_EVENT, { detail }));
}

/** Text from a file's bytes: UTF-8, or the older Windows letters many exported lists still have. */
export function textOf(base64: string): string {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

// The copies made, newest last: what each came from, and where it opens.
const MADE_KEY = 'mobius.opened-files';
const MADE_MOST = 300;
type Made = [from: string, target: HubTarget][];
function madeBefore(): Made {
  try { const list: unknown = JSON.parse(window.localStorage.getItem(MADE_KEY) ?? '[]'); return Array.isArray(list) ? list as Made : []; } catch { return []; }
}
function keepMade(from: string, target: HubTarget): void {
  try { window.localStorage.setItem(MADE_KEY, JSON.stringify([...madeBefore().filter(([f]) => f !== from), [from, target]].slice(-MADE_MOST))); } catch { /* It opens as a new copy next time. */ }
}

/** Where a copy is in the workspace. */
function pathOf(target: HubTarget): string | null {
  if (target.app === 'sheets') return `sheets/${target.workbook}`;
  if (target.app === 'photo') return `photos/${target.path}`;
  if (target.app === 'docs' || target.app === 'slides' || target.app === 'pdf') return `${target.app}/${target.path}`;
  return null;
}
async function stillThere(target: HubTarget): Promise<boolean> {
  const path = pathOf(target);
  const at = path?.lastIndexOf('/') ?? -1;
  if (!path || at < 0) return false;
  const got = await window.mobius.files?.list(path.slice(0, at)).catch(() => null);
  return Boolean(got && 'entries' in got && got.entries.some((e) => e.name === path.slice(at + 1)));
}

const CUT = 'Only the part that fits in Sheets was opened.';
const orFail = async <T extends object>(made: Promise<T | NotesFailure> | undefined): Promise<T> => {
  const got = await made?.catch(() => null);
  if (!got || isNotesFailure(got)) throw new Error(got ? got.message : 'that file could not be read');
  return got;
};

/** The folder a copy goes in, made when it is not there yet. */
async function folderIn(api: Pick<NonNullable<MobiusBridge['notes']>, 'list' | 'createNotebook'> | undefined, name: string): Promise<string> {
  if ((await orFail(api?.list())).some((n) => n.name === name)) return name;
  return (await orFail(api?.createNotebook(name))).name;
}

/** Puts the file in its app, or finds the copy made before. Answers with what to open, and anything the person should
 *  know about it; or why it could not be opened. */
export async function bringIn(file: OpenFile): Promise<{ target: HubTarget; note?: string } | { problem: string }> {
  const kind = appForFile(file.name);
  if (!kind) return { problem: `No app in Mobius opens ${file.name}.` };
  const before = madeBefore().find(([from]) => from === file.from)?.[1];
  if (before && await stillThere(before)) return { target: before };
  const m = window.mobius;
  try {
    let target: HubTarget;
    let note = file.first;
    if (kind.app === 'docs') {
      const made = await orFail(m.docs?.importDocx?.(file.into, file.name, file.base64));
      target = { app: 'docs', path: made.path, title: made.title };
    } else if (kind.app === 'slides') {
      const made = await orFail(m.slides?.importPptx?.(await folderIn(m.slides, file.into), file.name, file.base64));
      target = { app: 'slides', path: made.path, title: made.title };
    } else if (kind.app === 'pdf') {
      const made = await orFail(m.pdf?.addBytes(await folderIn(m.pdf, file.into), file.name, file.base64));
      target = { app: 'pdf', path: made.path, title: made.path.split('/').pop()!.replace(/\.pdf$/i, '') };
    } else if (kind.app === 'photo') {
      const albums = await orFail(m.photos?.albums());
      const album = albums.find((a) => a.name === file.into)?.name ?? (await orFail(m.photos?.createAlbum(file.into))).name;
      const made = await orFail(m.photos?.add(album, file.name, file.base64));
      target = { app: 'photo', path: made.path };
    } else {
      const made = await orFail(/^[ct]sv$/.test(extOf(file.name)) ? m.sheets?.importCsv?.(file.name, textOf(file.base64)) : m.sheets?.importXlsx?.(file.name, file.base64));
      target = { app: 'sheets', workbook: made.name, sheet: made.sheet };
      if (made.cut) note = note ? `${note} ${CUT}` : CUT;
    }
    keepMade(file.from, target);
    return note ? { target, note } : { target };
  } catch (why) {
    const said = why instanceof Error ? why.message : '';
    return { problem: `${file.name} could not be opened${said ? `: ${said.replace(/\.$/, '')}` : ''}.` };
  }
}
