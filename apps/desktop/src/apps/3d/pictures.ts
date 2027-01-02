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
  // A person's skin takes a while to work out: only the last one asked for is, and till then the one before it is shown.
  const wanted = useRef(new Map<string, string>()), busy = useRef(new Set<string>()), shown = useRef(new Map<string, HTMLImageElement>());
  const pictures = useCallback((ref: string) => {
    if (MADE.test(ref)) return made.current!.get(ref);
    const kind = /^people:made-\w+/.exec(ref)?.[0] ?? ref, had = ours.current.get(ref);
    if (had) { shown.current.set(kind, had); return had; }
    const read = async (one: string): Promise<void> => {
      busy.current.add(kind);
      try { const url = await ourPicture(one); if (url) { const img = new Image(); img.src = url; await img.decode(); ours.current.set(one, img); shown.current.set(kind, img); } else ours.current.set(one, null); } catch { ours.current.set(one, null); }
      busy.current.delete(kind); setCome((v) => v + 1);
      const then = wanted.current.get(kind)!; if (then !== one && !ours.current.has(then)) void read(then);
    };
    if (had === undefined) { wanted.current.set(kind, ref); if (!busy.current.has(kind)) void read(ref); }
    return shown.current.get(kind) ?? null;
  }, []);
  return { pictures, come };
}
