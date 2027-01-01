import { madeFile, type Making } from '../../common/between/handing';
import { drawPicture } from '../../common/media/clip-picture';
import { paintClip } from '../../common/media/paint-link';
import { filmSize, recordDrawn } from '../video/motion/motion-render';
import { paintPicture } from './paint-clip';

type Drawn = Awaited<ReturnType<typeof paintPicture>>;
/** An animation of the picture's file, recorded as a film without its sounds. */
export async function filmOfPicture(name: string, fps: number, seconds: number, { progress, signal }: Making): Promise<{ blob: Blob; ext: string; pic: Drawn }> {
  const pic = await paintPicture(name, true);
  const overlay = { id: 'v1', clip: paintClip(name), at: 0, in: 0, out: seconds, place: 'full' as const, volume: 0 };
  // A film has no see-through: where nothing is painted it is white, as Paint's paper is.
  const film = await recordDrawn({ ...filmSize(pic.width, pic.height), fps, seconds, frames: Math.max(1, Math.round(seconds * fps)), draw: (g, t) => {
    const { width, height } = g.canvas;
    g.fillStyle = '#fff'; g.fillRect(0, 0, width, height);
    drawPicture(g, { pic, at: t, overlay }, width, height);
  } }, progress, signal);
  return { ...film, pic };
}
export async function paintFilm(name: string, fps: number, seconds: number, how: Making): Promise<File> {
  const film = await filmOfPicture(name, fps, seconds, how);
  return madeFile(film.blob, name, film.ext, 'Animation');
}
