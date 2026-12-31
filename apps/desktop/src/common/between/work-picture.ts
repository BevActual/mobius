import { shownName } from '../library/files-view';
import { workspaceFile } from './file-out';
import { tableOf, type HandTable } from './hand-table';
import { formOfFile, pictureFile, type Parcel } from './handing';
import { appOf, thingOf } from '../../things';

/** Something kept in the workspace as a parcel, by its path: its picture is drawn from its file, as its cover is. */
export function parcelOf(path: string, title = shownName({ name: path.slice(path.lastIndexOf('/') + 1), path, type: 'file' })): Parcel {
  if (appOf(path) === 'sheets') return { from: { title, path }, table: () => sheetTable(path, title) };
  // A file that is no app's own goes as what it is.
  const own = appOf(path) ? null : formOfFile(path);
  if (own && own !== 'picture') return { from: { title, path }, [own]: () => workspaceFile(path) };
  return { from: { title, path }, picture: () => pictureOf(path, title) };
}

async function pictureOf(path: string, title: string): Promise<File> {
  const app = thingOf(path)?.app, inside = path.slice(path.indexOf('/') + 1);
  if (app === 'canvas') {
    const got = await window.mobius.files?.peek?.(path);
    if (got?.kind === 'image') return pictureFile(got.src, title);
    throw new Error(`“${title}” could not be drawn.`);
  }
  if (app === 'design' || app === 'board' || app === 'cad' || app === 'scene' || app === 'circuits') {
    const { drawForPage } = await import('../library/work-cover-draw');
    const url = await drawForPage(({ design: 'designs', board: 'boards', cad: 'cad', scene: 'scene', circuits: 'circuits' } as const)[app], inside).catch(() => null);
    if (url) return pictureFile(url, title);
    throw new Error(`There is nothing to see in “${title}” yet.`);
  }
  return workspaceFile(path);
}

/** A workbook's sheet, by its path, or its first one: every cell as it was worked out. */
async function sheetTable(path: string, title: string): Promise<HandTable> {
  const [, workbook = '', file] = path.split('/'), api = window.mobius.sheets;
  const books = file ? [] : await api?.list() ?? [];
  const sheet = file?.replace(/\.csv$/i, '') ?? (Array.isArray(books) ? books.find((b) => b.name === workbook)?.sheets[0] : undefined) ?? 'Sheet 1';
  const got = await api?.read(workbook, sheet);
  if (!got || 'ok' in got) throw new Error(`“${title}” could not be read.`);
  return tableOf(got.values, got.view?.header !== false);
}
