import { useEffect, useState } from 'react';
import { isPicture, type Cut } from '../../common/media/cut-format';
import { loadPicture } from '../../common/media/picture-clip';
import type { VideoState } from './useVideo';

/** The pictures the film's shots show, read once each: null for one that is not read yet, or can't be. */
export function usePictures(video: VideoState, cut: Cut): (clip: string) => HTMLImageElement | null {
  const { project, playable } = video;
  const [read, setRead] = useState<Record<string, HTMLImageElement>>({});
  const wanted = [...new Set(cut.shots.filter(isPicture).map((s) => s.clip))].join('\n');
  useEffect(() => {
    let live = true;
    for (const clip of wanted.split('\n').filter(Boolean)) {
      if (read[`${project}/${clip}`]) continue;
      void playable(clip).then(loadPicture).then((img) => { if (live) setRead((was) => ({ ...was, [`${project}/${clip}`]: img })); }, () => undefined);
    }
    return () => { live = false; };
  }, [wanted, project, playable]); // eslint-disable-line react-hooks/exhaustive-deps
  return (clip) => read[`${project}/${clip}`] ?? null;
}
