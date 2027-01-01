import { isNotesFailure } from '@mobius/shared';
import { madeFile, type Making } from '../../../common/between/handing';
import { parseComposition, type Composition } from './motion-format';
import { loadPictures, recordMotion } from './motion-render';

/* An animation as other apps are given it ("Use in…"): a film. */

/** An animation as its file has it. */
export async function motionOf(path: string): Promise<Composition> {
  const got = await window.mobius.motion?.read(path);
  if (!got || isNotesFailure(got)) throw new Error(got?.message || 'The animation could not be read.');
  const read = parseComposition(got.content);
  if ('problem' in read) throw new Error(read.problem);
  return read.comp;
}

/** The whole of it as it plays, with its pictures; `had` are the ones already read. */
export async function filmMotion(path: string, comp: Composition, { progress, signal }: Making, had: (ref: string) => string | undefined = () => undefined): Promise<{ blob: Blob; ext: string }> {
  const urls: Record<string, string> = {};
  for (const l of comp.layers) {
    if (l.kind !== 'picture' || !l.src || urls[l.src]) continue;
    const got = had(l.src) ?? await window.mobius.motion?.asset?.(path, l.src).then((g) => (isNotesFailure(g) ? undefined : g.dataUrl)).catch(() => undefined);
    if (got) urls[l.src] = got;
  }
  return recordMotion(comp, await loadPictures(urls), progress, signal);
}
export async function motionFilm(path: string, comp: Composition, title: string, how: Making): Promise<File> {
  if (!comp.layers.length) throw new Error(`There is nothing to see in “${title}” yet.`);
  const film = await filmMotion(path, comp, how);
  return madeFile(film.blob, title, film.ext, 'Animation');
}
