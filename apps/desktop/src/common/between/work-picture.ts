import { shownName } from '../library/files-view';
import { workspaceFile } from './file-out';
import { pictureFile, type Parcel } from './handing';
import { thingOf } from '../../things';

/** Something kept in the workspace as a parcel, by its path: its picture is drawn from its file, as its cover is. */
export function parcelOf(path: string, title = shownName({ name: path.slice(path.lastIndexOf('/') + 1), path, type: 'file' })): Parcel {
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
