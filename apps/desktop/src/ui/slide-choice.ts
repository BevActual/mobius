/**
 * In a row of choices (a view switch, a segmented control, an app's ways of working) the ground under the chosen one
 * slides from the last choice to the new one, so the eye follows where it went. One listener serves every such row; the
 * choice itself has already changed, so nothing waits. Still with Reduce Motion.
 */
const ROWS = '.ui-segmented, .ui-views, .one-modes';
const CHOSEN = '[role="radio"][aria-checked="true"]';
/** A duration token in milliseconds: a built sheet writes 200ms as .2s. */
const ms = (v: string) => (v.trim().endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000) || 200;
const still = () => document.visibilityState === 'hidden' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Slides the ground from `was` (where the last choice stood in the row) to the one chosen now. */
function slide(row: HTMLElement, was: { left: number; top: number; width: number }, old: Element): void {
  const now = row.querySelector<HTMLElement>(CHOSEN);
  if (!now || now === old || !row.isConnected || now.offsetTop !== was.top || !now.offsetWidth || typeof now.animate !== 'function') return;
  const look = getComputedStyle(now), css = getComputedStyle(document.documentElement);
  const time = { duration: ms(css.getPropertyValue('--dur-med')), easing: css.getPropertyValue('--ease').trim() || 'ease' };
  row.querySelector('.ui-choice-ground')?.remove();
  const ground = document.createElement('span');
  ground.className = 'ui-choice-ground';
  ground.setAttribute('aria-hidden', 'true');
  Object.assign(ground.style, { top: `${now.offsetTop}px`, height: `${now.offsetHeight}px`, background: look.backgroundColor, boxShadow: look.boxShadow, borderRadius: look.borderRadius });
  row.dataset.sliding = '';
  row.append(ground);
  const run = ground.animate([{ left: `${was.left}px`, width: `${was.width}px` }, { left: `${now.offsetLeft}px`, width: `${now.offsetWidth}px` }], time);
  // The ground is drawn once, by the one that moves.
  for (const one of [now, old]) one.animate([{ background: 'transparent', boxShadow: 'none' }, { background: 'transparent', boxShadow: 'none' }], time);
  run.onfinish = run.oncancel = () => { ground.remove(); if (!row.querySelector('.ui-choice-ground')) delete row.dataset.sliding; };
}

function watch(event: Event): void {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>(ROWS) : null, old = row?.querySelector<HTMLElement>(CHOSEN);
  if (!row || !old || still()) return;
  const was = { left: old.offsetLeft, top: old.offsetTop, width: old.offsetWidth };
  requestAnimationFrame(() => slide(row, was, old));
}

/** Once, as the window starts. */
export function slideChoices(): void {
  document.addEventListener('click', watch, { capture: true });
  document.addEventListener('keydown', (e) => { if (e.key.startsWith('Arrow')) watch(e); }, { capture: true });
}
