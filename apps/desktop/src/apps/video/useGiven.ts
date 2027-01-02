import { useRef } from 'react';
import { useHanded } from '../../common/between/useHanded';
import { aboutClip } from '../../common/media/clip-about';
import { addSound, isPictureFile, type Cut } from '../../common/media/cut-format';
import type { VideoState } from './useVideo';
import { insertClip } from './video-view';

const FILM = /\.(mp4|m4v|mov|webm)$/i, SOUND = /\.(mp3|m4a|wav)$/i;
const taken = (f: File) => FILM.test(f.name) || SOUND.test(f.name) || isPictureFile(f.name);
/** What is said of files a film can't have: an app's own work is shown where it can go from. */
const refused = (names: readonly string[]): string => `${names.length > 2 ? `${names.length} files` : names.join(' and ')} can’t go in a film. Video takes MP4, MOV and WebM films, PNG, JPEG, WebP and GIF pictures, and MP3, M4A and WAV sounds.`;

/** Where files go in the film: films and pictures before the shot `index`, sounds from `at` seconds. */
export interface PutAt { index?: number; at?: number }

/**
 * Files put in the film, as shots and sounds: dropped on it, chosen on this computer or in Mobius, or sent by another
 * app ("Use in…"). Films and pictures go in where they were dropped, else at the end; sounds under the film, else from
 * the playhead. One Undo takes them out; the files stay with the footage.
 */
export function useGiven(video: VideoState, edit: (next: Cut) => void): (files: readonly File[], where?: PutAt) => Promise<void> {
  const now = useRef({ video, edit });
  now.current = { video, edit };
  const put = async (all: readonly File[], where: PutAt = {}) => {
    const files = all.filter(taken), not = all.filter((f) => !taken(f)).map((f) => f.name);
    const project = now.current.video.project;
    if (not.length) {
      const said = refused(not), { setMessage } = now.current.video;
      setMessage(said);
      // There is nothing to do about it, so it goes by itself.
      window.setTimeout(() => setMessage((m) => (m === said ? '' : m)), 12_000);
    }
    if (files.length) {
      const about = await Promise.all(files.map((f) => (isPictureFile(f.name) ? { seconds: 0 } : aboutClip(f)))), names = await now.current.video.addFiles(files);
      if (now.current.video.project !== project) return;
      let cut = now.current.video.cut, index = where.index ?? cut.shots.length, at = where.at ?? now.current.video.playhead.current, full = false;
      files.forEach((f, i) => {
        const name = names[i], seconds = about[i]!.seconds || undefined;
        if (!name) return;
        if (!SOUND.test(f.name)) { cut = insertClip(cut, name, seconds, index); index += 1; return; }
        const got = addSound(cut, name, at, seconds);
        if (!got) { full = true; return; }
        cut = got.cut;
        // Several at once follow each other.
        at += seconds ?? 0;
      });
      if (cut !== now.current.video.cut) now.current.edit(cut);
      if (full) now.current.video.setMessage('There is no room for another sound under this film. It is with the footage.');
    }
  };
  useHanded('video', video.project, video.ready, ({ files }) => void put(files));
  return put;
}
