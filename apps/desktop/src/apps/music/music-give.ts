import { isNotesFailure } from '@mobius/shared';
import { workspaceFile } from '../../common/between/file-out';
import { engineReady } from './music-engine';
import { parseSong, type Song } from './song-format';

/** The whole song as one sound for another app ("Use in…"). The engine writes it as an MP3 in Exports, as an export does. */
export const songSound = (path: string, song: Song, title: string): Promise<File> => give(path, song, title, 'mp3');

/** The song as a loop for a game: an Ogg of exactly its bars, the last notes' ring laid over its start, so it goes round with no gap. */
export const songLoop = (path: string, song: Song, title: string): Promise<File> => give(path, song, `${title} loop`, 'ogg', 'loop');

/** The song as one short sound for a game: an Ogg from the first thing heard until it has rung out. */
export const songOnce = (path: string, song: Song, title: string): Promise<File> => give(path, song, `${title} sound`, 'ogg', 'once');

async function give(path: string, song: Song, title: string, format: 'mp3' | 'ogg', shape?: 'loop' | 'once'): Promise<File> {
  if (!song.tracks.length) throw new Error(`There is nothing in “${title}” to hear yet.`);
  const engine = (await engineReady()) ? window.mobius.music : undefined;
  if (!engine) throw new Error('Making a sound of a song needs the Mobius desktop app.');
  const got = await engine.render(path, `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Song'}.${format}`, song, format, shape);
  if (isNotesFailure(got)) throw new Error(got.message);
  return workspaceFile(got.saved);
}

/** A song as its file has it. */
export async function songOf(path: string): Promise<Song> {
  const got = await window.mobius.songs?.read(path);
  if (!got || isNotesFailure(got)) throw new Error(got?.message || 'The song could not be read.');
  const read = parseSong(got.content);
  if (!('song' in read)) throw new Error('The song could not be read.');
  return read.song;
}
