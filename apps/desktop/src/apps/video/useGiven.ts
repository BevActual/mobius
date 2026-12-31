import { useRef } from 'react';
import { useHanded } from '../../common/between/useHanded';
import { aboutClip } from '../../common/media/clip-about';
import { addSound, type Cut } from '../../common/media/cut-format';
import type { VideoState } from './useVideo';
import { insertClip } from './video-view';

/** Films and sounds from another app ("Use in…"): films at the end of the cut, sounds under it from the playhead. One Undo takes them out; the files stay with the footage. */
export function useGiven(video: VideoState, edit: (next: Cut) => void): void {
  const now = useRef({ video, edit });
  now.current = { video, edit };
  const take = async (files: readonly File[]) => {
    const project = now.current.video.project, about = await Promise.all(files.map(aboutClip)), names = await now.current.video.addFiles(files);
    if (now.current.video.project !== project) return;
    let cut = now.current.video.cut, full = false;
    files.forEach((f, i) => {
      const name = names[i], seconds = about[i]!.seconds || undefined;
      if (!name) return;
      if (!f.type.startsWith('audio/')) { cut = insertClip(cut, name, seconds); return; }
      const put = addSound(cut, name, now.current.video.playhead.current, seconds);
      if (put) cut = put.cut; else full = true;
    });
    if (full) now.current.video.setMessage('There is no room for another sound under this film. It is with the footage.');
    now.current.edit(cut);
  };
  useHanded('video', video.project, video.ready, ({ files }) => void take(files));
}
