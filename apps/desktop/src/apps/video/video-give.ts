import { isNotesFailure } from '@mobius/shared';
import { madeFile, type Making } from '../../common/between/handing';
import { isPictureFile, mediaUrl, parseCut, type Cut } from '../../common/media/cut-format';
import { pictureAddress } from '../../common/media/picture-address';
import { recorderSupports, recordFilm, renderCut } from '../../common/media/video-export';
import { titleFonts } from '../../common/media/video-title';

/** Where a clip plays from. Linux plays it from memory, as Video does (useVideo). */
export async function playFrom(project: string, clip: string): Promise<string> {
  const direct = mediaUrl(project, clip, window.mobius.platform);
  if (isPictureFile(clip)) return pictureAddress(direct).catch(() => direct);
  if (window.mobius.platform !== 'linux') return direct;
  return fetch(direct).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))).then((b) => URL.createObjectURL(b)).catch(() => direct);
}

/** The whole film for another app ("Use in…"): made as Export makes it, and not kept in Exports. */
export async function cutFilm(project: string, cut: Cut, { progress, signal }: Making, playable = (clip: string) => playFrom(project, clip)): Promise<File> {
  if (!cut.shots.length) throw new Error(`“${project}” has no shots yet.`);
  await titleFonts(cut.shots);
  const { film, format } = await recordFilm(recorderSupports, (f) => renderCut(cut, playable, f, progress, signal));
  return madeFile(film, project, format.ext);
}

/** A film's cut as its file has it. */
export async function cutOf(project: string): Promise<Cut> {
  const got = await window.mobius.video?.readCut(project);
  if (!got || isNotesFailure(got)) throw new Error(got?.message || 'The film could not be read.');
  return parseCut(got.text);
}
