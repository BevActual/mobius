/** Whether a photo shown at its full size is dark where the window's bar lies over it. */
import { useEffect, useState, type RefObject } from 'react';
import { DARK_UNDER, lightOf } from '../photo-parts';

export function useUnder(shown: RefObject<HTMLCanvasElement | null>, on: boolean, redrawn: unknown): boolean {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const stage = shown.current?.closest<HTMLElement>('.photo-stage');
    if (!on || !stage) { setDark(false); return undefined; }
    let frame = 0;
    const small = document.createElement('canvas');
    small.width = 32; small.height = 4;
    const ctx = small.getContext('2d', { willReadFrequently: true })!;
    const read = () => {
      frame = 0;
      const c = shown.current;
      if (!c || c.width < 2) return;
      const box = c.getBoundingClientRect(), room = stage.getBoundingClientRect(), k = c.width / box.width;
      const x = Math.max(box.left, room.left), right = Math.min(box.right, room.right), y = Math.max(box.top, room.top), foot = Math.min(box.bottom, room.top + 56);
      // The surround shows there, not the photo: the theme's own glass.
      if (right - x < room.width / 2 || foot - y < 28) { setDark(false); return; }
      ctx.drawImage(c, (x - box.left) * k, (y - box.top) * k, (right - x) * k, (foot - y) * k, 0, 0, 32, 4);
      setDark(lightOf(ctx.getImageData(0, 0, 32, 4).data) < DARK_UNDER);
    };
    const soon = () => { frame ||= requestAnimationFrame(read); };
    // After the photo is drawn again, which waits for a frame of its own.
    const later = window.setTimeout(soon, 60);
    stage.addEventListener('scroll', soon, { passive: true });
    window.addEventListener('resize', soon);
    return () => { window.clearTimeout(later); if (frame) cancelAnimationFrame(frame); stage.removeEventListener('scroll', soon); window.removeEventListener('resize', soon); };
  }, [shown, on, redrawn]);
  return dark;
}
