import { isNotesFailure } from '@mobius/shared';
import { workspaceFile } from '../../common/between/file-out';
import { engineReady } from './music-engine';
import { parseSong, type Song } from './song-format';

/** The whole song as one sound for another app ("Use in…"). The engine writes it as an MP3 in Exports, as an export does. */
export async function songSound(path: string, song: Song, title: string): Promise<File> {
  if (!song.tracks.length) throw new Error(`There is nothing in “${title}” to hear yet.`);
  const engine = (await engineReady()) ? window.mobius.music : undefined;
  if (!engine) throw new Error('Making a sound of a song needs the Mobius desktop app.');
  const got = await engine.render(path, `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Song'}.mp3`, song, 'mp3');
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
