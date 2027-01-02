/** Pictures for a small scene of its own, not one from a file: made materials, and what people are made with. */
import { useCallback, useRef, useState } from 'react';
import { MADE } from './scene-made';
import { MadeForView } from './scene-make';
import { ourPicture } from './scene-people';
import type { SceneDoc } from './scene-format';

/** Gives each picture once it is there, and a number that moves on when better ones have come. */
export function usePictures(doc: SceneDoc, n?: number) {
  const [come, setCome] = useState(0), made = useRef<MadeForView | null>(null), ours = useRef(new Map<string, HTMLImageElement | null>());
  made.current ??= new MadeForView(() => setCome((v) => v + 1), n);
  made.current.only(doc.objects.flatMap((o) => (o.material?.texture && MADE.test(o.material.texture) ? [o.material.texture] : [])));
  const pictures = useCallback((ref: string) => {
    if (MADE.test(ref)) return made.current!.get(ref);
    const had = ours.current.get(ref); if (had !== undefined) return had;
    ours.current.set(ref, null);
    void Promise.resolve(ourPicture(ref)).then(async (url) => { if (!url) return; const img = new Image(); img.src = url; await img.decode(); ours.current.set(ref, img); setCome((v) => v + 1); }).catch(() => undefined);
    return null;
  }, []);
  return { pictures, come };
}
