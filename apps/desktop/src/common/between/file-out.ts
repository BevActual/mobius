import { appOf } from '../../things';
import { deckTitle } from '../library/notes-state';
import type { FoundEntry } from '@mobius/shared';

/**
 * Files going out of Mobius's own folders into other work: attached to an email, sent in a message, put on a page.
 * `workspaceFile` gives one as other people and programs take it, and `goesOut` says which can go at all.
 */

const PICTURE = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;
const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', pdf: 'application/pdf',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', html: 'text/html', vcf: 'text/vcard', ics: 'text/calendar', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
export const typeOfFile = (name: string): string => TYPES[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** What is asked for: anything that can go, or only pictures. */
export type Accept = 'any' | 'picture';
/** The most a file may weigh unless the one asking takes less: what Files itself takes. */
export const MOST_BYTES = 200 * 1024 * 1024;

/** The most a picture or file put on a page may weigh: what Docs, Notes and Slides keep beside one. */
export const MOST_ATTACHED_TO_PAGE = 20 * 1024 * 1024;

/** A whiteboard: only Mobius reads the file, and it goes on a slide or a page as it looks. */
const isBoard = (path: string) => appOf(path) === 'board' && /\.json$/i.test(path);

/** Whether other people and programs can open it: never an app's own data (a part, a board, a cut), which only Mobius reads. */
export function goesOut(path: string, accept: Accept = 'any'): boolean {
  if (accept === 'picture') return PICTURE.test(path) || isBoard(path);
  const app = appOf(path);
  if (!app) return true;
  if (app === 'code' || app === 'skills') return false;
  if (app === 'docs' || app === 'notes' || app === 'slides' || app === 'sheets') return true;
  return !/\.(json|md|csv|ics|ora|ipynb|sqlite)$/i.test(path);
}

/** Of files listed newest first, those that can go: a workbook once, not each of its sheets. */
export function offered(list: readonly FoundEntry[], accept: Accept): FoundEntry[] {
  const books = new Set<string>();
  return list.filter((e) => {
    if (e.type !== 'file' || !goesOut(e.path, accept)) return false;
    const book = workbookOf(e.path);
    if (!book) return true;
    if (books.has(book)) return false;
    books.add(book);
    return true;
  });
}

/** The workbook a sheet is in, or null for anything else. */
export function workbookOf(path: string): string | null {
  const [top, book, sheet, ...deeper] = path.split('/');
  return top === 'sheets' && book && sheet && deeper.length === 0 && /\.csv$/i.test(sheet) ? book : null;
}

/** What it goes as, for the ones that change on the way: "Word", "Excel", "PowerPoint", "picture". */
export function goesAs(path: string): string | null {
  if (workbookOf(path)) return 'Excel';
  if (isBoard(path)) return 'picture';
  if (!/\.md$/i.test(path)) return null;
  const app = appOf(path);
  return app === 'docs' || app === 'notes' ? 'Word' : app === 'slides' ? 'PowerPoint' : null;
}

/**
 * One file of the workspace, by its path from the top ("docs/Trip/Plan.md"), as a File: a document or a note as Word, a
 * workbook as Excel, a deck as PowerPoint, a whiteboard as a picture of it, anything else as it is. Nothing is left in Exports. Throws an Error whose
 * message can be shown when it can't go (locked, gone, or over `most` bytes).
 */
export async function workspaceFile(path: string, { most = MOST_BYTES }: { most?: number } = {}): Promise<File> {
  const named = path.slice(path.lastIndexOf('/') + 1);
  const failed = (why: string) => new Error(`“${named}” could not be used: ${why.replace(/\.$/, '')}.`);
  const api = window.mobius.files;
  if (!api?.copyOut) throw failed('files are not available here');
  if (isBoard(path)) {
    const { parcelOf } = await import('./work-picture');
    const drawn = await parcelOf(path).picture!();
    if (drawn.size > most) throw failed(`it is bigger than ${Math.floor(most / (1024 * 1024))} MB`);
    return drawn;
  }
  if (!goesOut(path)) throw failed('only Mobius opens this kind of file. Export it from its app first');
  // A photo's edits are kept beside it: it goes looking as it does in Photo.
  if (appOf(path) === 'photo') {
    const beside = await api.list(path.slice(0, path.lastIndexOf('/'))).catch(() => null);
    if (beside && 'entries' in beside && beside.entries.some((e) => e.name === named && e.edited)) {
      const { editedPhoto } = await import('../../apps/photo/photo-file');
      const photo = await editedPhoto(path.slice(path.indexOf('/') + 1)).catch((why: unknown) => { throw failed(why instanceof Error ? why.message : 'it could not be drawn'); });
      if (photo.size > most) throw failed(`it is bigger than ${Math.floor(most / (1024 * 1024))} MB`);
      return photo;
    }
  }
  let deck: string | undefined;
  let title: string | undefined;
  if (goesAs(path) === 'PowerPoint') {
    const inner = path.slice(path.indexOf('/') + 1);
    const page = await window.mobius.slides?.read(inner).catch(() => null);
    if (!page || !('content' in page)) throw failed('the deck could not be read');
    const { deckForPowerPoint } = await import('../../apps/slides/Slides');
    title = deckTitle(page.content, inner, named.replace(/\.md$/i, ''));
    deck = await deckForPowerPoint(page.content, title, inner);
  }
  const got = await api.copyOut(path, most, deck).catch(() => null);
  if (!got) throw failed('it could not be read');
  if (!got.ok) throw failed(got.error);
  const name = title ? `${title.replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'Untitled'}.pptx` : got.name;
  const bytes = Uint8Array.from(atob(got.base64), (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: typeOfFile(name) });
}

/** A file's bytes as base64, for the host. */
export const fileAsBase64 = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => { const url = String(reader.result ?? ''); resolve(url.slice(url.indexOf(',') + 1)); };
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});
