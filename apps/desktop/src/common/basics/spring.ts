/** The one spring things in Mobius go from place to place on (docs/design/desk.md, "How it moves"). */

/** How firmly the spring pulls (1/s): about half a second to rest, with no bounce. */
const PULL = 16;
export const REST_MS = 520;

/** How far off its place a thing is after `t` seconds, begun `x` off at speed `v`; and how fast it goes then. */
export const springAt = (x: number, v: number, t: number): { x: number; v: number } => {
  const b = v + PULL * x, e = Math.exp(-PULL * t);
  return { x: (x + b * t) * e, v: (b - PULL * (x + b * t)) * e };
};

export const canMove = (): boolean => typeof Element.prototype.animate === 'function' && document.visibilityState !== 'hidden';
export const calm = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The spring as an easing, for what only changes size. */
export const EASE_SPRING = `linear(${Array.from({ length: 25 }, (_, i) => (i === 24 ? 1 : 1 - springAt(1, 0, (i / 24) * (REST_MS / 1000)).x).toFixed(4)).join(', ')})`;
