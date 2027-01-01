import { useEffect, useRef, useState, type RefObject } from 'react';

/** The apps whose files are drawn as pictures by work-cover-draw.ts. */
export type CoverKind = 'designs' | 'boards' | 'cad' | 'scene' | 'circuits';
/** The files drawn as pictures wherever they are, by file-cover.ts, and those an app draws itself (app-covers.ts), with their whole path. */
export type FileCover = 'picture' | 'pdf' | 'video' | 'own';

interface Cover { modified: number; way?: string; url: string | null }
/** Pictures drawn this session, the least lately used first. `url` null: nothing in the file to show. */
const drawn = new Map<string, Cover>();
const MOST = 300;
/** A file being worked on is saved every moment; its picture follows once it has been left alone this long. */
const REST_MS = 1500;

/** One picture at a time, so a long list never holds up the work on screen. */
let line: Promise<unknown> = Promise.resolve();
export function inLine<T>(job: () => Promise<T>): Promise<T> {
  const next = line.then(job, job);
  line = next.catch(() => undefined);
  return next;
}

function keep(key: string, cover: Cover) {
  drawn.delete(key);
  drawn.set(key, cover);
  if (drawn.size > MOST) drawn.delete(drawn.keys().next().value!);
}

/** A file's picture, drawn once it is in view and again when the file changes; undefined until there is one, null when there is nothing to show. */
export function useCover(kind: CoverKind | FileCover, path: string, modified: number, /** The other way being tried that the file is read from (`NotePage.way`). */ way?: string, /** Drawn from here (`drawFile`), not from its start. */ from?: string): { ref: RefObject<HTMLSpanElement | null>; url: string | null | undefined } {
  const ref = useRef<HTMLSpanElement>(null);
  const key = `${kind}/${path}${from ? `#${from}` : ''}`;
  const [seen, setSeen] = useState(false);
  const [, again] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen || typeof IntersectionObserver === 'undefined') return undefined;
    const watch = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setSeen(true); });
    watch.observe(el);
    return () => watch.disconnect();
  }, [seen]);
  useEffect(() => {
    const had = drawn.get(key);
    if (!seen || (had?.modified === modified && had.way === way)) return undefined;
    let live = true;
    const timer = window.setTimeout(() => {
      void inLine(async () => {
        const now = drawn.get(key);
        if (!live || (now?.modified === modified && now.way === way)) return;
        const draw = kind === 'picture' || kind === 'pdf' || kind === 'video'
          ? import('./file-cover').then((m) => m.drawFile(kind, path, Number(from) || 0))
          : kind === 'own' ? import('./app-covers').then((m) => m.drawOwn(path))
          : import('./work-cover-draw').then((m) => m.drawCover(kind, path));
        keep(key, { modified, way, url: await draw.catch(() => null) });
      }).then(() => { if (live) again((n) => n + 1); });
    }, had && had.way === way ? REST_MS : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [seen, kind, key, path, modified, way, from]);
  return { ref, url: drawn.get(key)?.url };
}
