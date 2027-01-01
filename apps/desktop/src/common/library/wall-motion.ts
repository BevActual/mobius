/**
 * A card on the wall opens into its note, and the note goes back into its card: a sheet goes between the two places, on
 * the motion tokens, and the note's own words come in on it. With Reduce Motion nothing goes anywhere.
 */
interface Place { left: number; top: number; width: number; height: number }
export const calm = () => typeof Element.prototype.animate !== 'function' || document.visibilityState === 'hidden' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const ms = (name: string, or: number) => { const v = token(name); return (v.endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000) || or; };

let left: { key: string; from: Place; at: number } | null = null;
let sheet: HTMLElement | null = null;

/** The card or the note `key` is about to give way: where it stands is where the other one starts. */
export function leaving(key: string, el: Element | null): void {
  const r = el?.getBoundingClientRect();
  left = r?.width ? { key, from: { left: r.left, top: r.top, width: r.width, height: r.height }, at: performance.now() } : null;
}

/** What `key` became has been drawn in `el`: the sheet goes there from where it was. `opening`: a card becomes the page. */
export function arrived(key: string, el: HTMLElement | null, opening: boolean): boolean {
  const was = left;
  if (!was || was.key !== key || !el) return false;
  left = null;
  const to = el.getBoundingClientRect();
  // Out of sight (scrolled away, or further down than what is drawn yet), it only shows.
  if (calm() || performance.now() - was.at > 1500 || !to.width || to.bottom < 0 || to.top > window.innerHeight) return false;
  sheet?.remove();
  const s = document.createElement('div');
  sheet = s;
  s.className = 'nwall-sheet';
  s.setAttribute('aria-hidden', 'true');
  Object.assign(s.style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px` });
  document.body.append(s);
  const { from } = was, time = { duration: ms('--dur-glide', 360), easing: token('--ease') || 'ease' };
  const clip = (p: Place, r: number) => `inset(${p.top - to.top}px ${to.left + to.width - p.left - p.width}px ${to.top + to.height - p.top - p.height}px ${p.left - to.left}px round ${r}px)`;
  if (opening) {
    // The page is as large as it will be; what shows of it grows out of the card.
    s.remove();
    sheet = null;
    // Around it is the page's own ground, as the wall was, not the window's frame.
    el.parentElement?.animate([{ backgroundColor: 'var(--page)' }, { backgroundColor: 'var(--page)' }], time);
    el.animate([{ clipPath: clip(from, 16) }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], time);
    return true;
  }
  const size = (p: Place) => ({ left: `${p.left}px`, top: `${p.top}px`, width: `${p.width}px`, height: `${p.height}px` });
  s.animate([{ ...size(from), borderRadius: '0px', opacity: 1 }, { opacity: 1, offset: 0.6 }, { ...size(to), borderRadius: '16px', opacity: 0 }], time).onfinish = () => { s.remove(); if (sheet === s) sheet = null; };
  return true;
}
