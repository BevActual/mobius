import { useEffect, useState } from 'react';

/** What floats at the foot of an app's page or of the Desk, where the Live bar stands too (ui/Foot.tsx, and the few that are their app's own). */
const FOOT = '.ui-foot-tools, .ui-foot-field, .dk-bar, .paint-now, .maps-foot, .media-player, .rooms-day, .past-bar';
/** The bar's own distance from the foot of the window, and the least between it and what it stands above. */
const OWN = 20;
const GAP = 12;
/** An app is opened, or its tools come and go, without a word to Live: it looks this often while its bar is up. */
const LOOK_MS = 500;

/** How much higher than usual the bar stands, to clear these, in a window this big. Each is a place on the screen. */
export function standsAbove(feet: readonly Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>[], width: number, height: number): number {
  const half = Math.min(300, width / 2);
  const inTheWay = feet.filter((f) => f.right > f.left && f.bottom > f.top && f.bottom > height - OWN - 60 && f.top < height && f.right > width / 2 - half && f.left < width / 2 + half);
  // One that grew tall (what a field found, over it) is work in hand: the bar goes as high as half the window, no more.
  return Math.round(Math.max(0, ...inTheWay.map((f) => Math.min(height / 2, height - f.top) + GAP - OWN)));
}

/** The same for the window now, kept up to date while the bar is up. */
export function useStandsAbove(up: boolean): number {
  const [above, setAbove] = useState(0);
  useEffect(() => {
    if (!up) return;
    const look = () => setAbove(standsAbove([...document.querySelectorAll(FOOT)].map((el) => el.getBoundingClientRect()), window.innerWidth, window.innerHeight));
    look();
    const timer = window.setInterval(look, LOOK_MS);
    window.addEventListener('resize', look);
    return () => { window.clearInterval(timer); window.removeEventListener('resize', look); };
  }, [up]);
  return above;
}
