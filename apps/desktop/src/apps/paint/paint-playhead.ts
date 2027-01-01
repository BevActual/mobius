/**
 * Where Paint's animation is: the frame showing, and whether it is playing. It is kept outside React's state, so while
 * it plays only what shows the frame draws again, not all of Paint. It plays by the clock: a slow frame is skipped
 * over rather than making everything after it late.
 */
import { useSyncExternalStore } from 'react';

/** How it plays now, read on every tick so a change of speed or length shows at once; null stops it. */
export type Playing = () => { fps: number; length: number; loop: boolean } | null;

export function createPlayhead(raf: (run: (now: number) => void) => number = (run) => requestAnimationFrame(run), cancel: (id: number) => void = (id) => cancelAnimationFrame(id)) {
  let frame = 1, tick = 0, playing = false;
  let ended: (() => void) | null = null;
  const heard = new Set<() => void>();
  const tell = () => { for (const f of [...heard]) f(); };
  const set = (to: number) => { if (to !== frame) { frame = to; tell(); } };
  const stop = () => {
    if (!playing) return;
    playing = false;
    cancel(tick);
    tell();
    ended?.();
  };
  return {
    get frame() { return frame; },
    get playing() { return playing; },
    subscribe: (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; },
    set,
    stop,
    /** Plays from the frame showing, or from the start when it is on the last one; `onEnd` is told when it stops. */
    play(how: Playing, onEnd: () => void) {
      const first = how();
      if (playing || !first) return;
      playing = true;
      ended = onEnd;
      if (frame >= first.length) frame = 1;
      tell();
      let last: number | null = null, part = 0;
      const step = (now: number) => {
        const h = how();
        if (!playing) return;
        if (!h) { stop(); return; }
        if (last !== null) part += ((now - last) * h.fps) / 1000;
        last = now;
        // A little over, so a screen refresh that lands a hair early does not hold a frame for one refresh more.
        const by = Math.floor(part + 1e-3);
        if (by > 0) {
          part = Math.max(0, part - by);
          const to = frame + by;
          if (to > h.length && !h.loop) { set(h.length); stop(); return; }
          set(to > h.length ? ((to - 1) % h.length) + 1 : to);
        }
        tick = raf(step);
      };
      tick = raf(step);
    },
  };
}
export type Playhead = ReturnType<typeof createPlayhead>;

/** The frame showing, or what `of` makes of it: drawn again only when that changes. */
export const useFrame = (p: Playhead, of: (frame: number) => number = (f) => f) => useSyncExternalStore(p.subscribe, () => of(p.frame));
export const usePlaying = (p: Playhead) => useSyncExternalStore(p.subscribe, () => p.playing);
