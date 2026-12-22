import type { MenuEntry } from './Menu';

/**
 * Fitting an app's controls into the toolbar (Instrument: one ⋯ per toolbar). When the title has given way and the
 * controls still don't fit, controls drop out whole, lowest priority first and the last first within a priority, and
 * each one dropped shows as a row in the ⋯ menu, first, above the app's own commands. A control marked "keep" (the
 * view switch) never drops.
 */
export type ToolbarPriority = 'low' | 'normal' | 'keep';

const RANK: Record<ToolbarPriority, number> = { low: 0, normal: 1, keep: 2 };

/** The order controls drop in: indexes of the given priorities, low before normal, the last first; never "keep". */
export function dropOrder(priorities: readonly ToolbarPriority[]): number[] {
  return priorities
    .map((p, i) => ({ p, i }))
    .filter((c) => c.p !== 'keep')
    .sort((a, b) => RANK[a.p] - RANK[b.p] || b.i - a.i)
    .map((c) => c.i);
}

/** A divider (an empty aria-hidden span between controls) goes when nothing after it in its group is still shown. */
const isDivider = (el: Element) => el.getAttribute('aria-hidden') === 'true' && !el.querySelector('button, input, select, [role]');

/** A control's own priority, else its first child's, else its group's (a view group keeps all its controls). */
const priorityOf = (el: Element): ToolbarPriority => {
  const p = el.getAttribute('data-priority') ?? el.querySelector(':scope > [data-priority]')?.getAttribute('data-priority') ?? el.parentElement?.getAttribute('data-priority');
  return p === 'low' || p === 'keep' ? p : 'normal';
};

/** Where a control ends on screen (a ToolbarItem draws no box of its own: its children's). */
function rightOf(el: Element): number {
  const box = el.getBoundingClientRect();
  if (box.width > 0 || box.height > 0) return box.right;
  return Math.max(0, ...[...el.children].map(rightOf));
}

/** A group inside the View tab's group (Window, Preview) that may give up its controls one by one. */
const isInnerGroup = (el: Element) => el.classList.contains('bar-view-group') && el.getAttribute('data-priority') !== 'keep';

/** A bar of its own inside a group (the format bar of Docs and Notes) gives its controls one by one, not itself whole. */
const isBar = (el: Element) => el.matches('[role="toolbar"], .doc-bar-group');
const outOfBars = (el: HTMLElement): HTMLElement[] => (isBar(el) ? ([...el.children] as HTMLElement[]).flatMap(outOfBars) : [el]);

/** The controls of the slot that can drop: the children of each group, dividers aside; a View group that is not kept
 * gives its own buttons, so each drops as its own row in the ⋯ menu. */
function controlsOf(slot: HTMLElement): HTMLElement[] {
  return [...slot.querySelectorAll<HTMLElement>(':scope > .ui-toolbar-group:not([hidden]) > *')]
    .flatMap((el) => (isInnerGroup(el) ? [...el.children] as HTMLElement[] : outOfBars(el)))
    .filter((el) => !isDivider(el));
}

const nameOf = (el: Element): string =>
  (el.getAttribute('aria-label') ?? el.getAttribute('title') ?? el.textContent ?? '').trim();

/**
 * A dropped control as menu rows: what it says it is (`data-menu`, set by ToolbarItem), else a button as one row that
 * presses it, or a radio group (the view switch) as one ticked row per choice. Anything else has no row.
 */
export function menuRowsOf(el: HTMLElement, given?: MenuEntry[]): MenuEntry[] {
  if (given) return given;
  const take = el.querySelector<HTMLElement>(':scope > .mobius-suggest-take');
  if (take) return [{ label: take.textContent ?? '', run: () => take.click() }];
  const radios = el.matches('[role="radiogroup"]') ? [el] : [...el.querySelectorAll<HTMLElement>(':scope > [role="radiogroup"]')];
  if (radios.length > 0) {
    return radios.flatMap((group) => [...group.querySelectorAll<HTMLElement>('[role="radio"]')].map((r) => ({
      label: nameOf(r), checked: r.getAttribute('aria-checked') === 'true', run: () => r.click(),
    })));
  }
  const button = el.matches('button') ? el : el.querySelectorAll('button').length === 1 ? el.querySelector<HTMLElement>('button') : null;
  if (!button) return [];
  const name = nameOf(button);
  if (!name) return [];
  const pressed = button.getAttribute('aria-pressed');
  const keys = button.getAttribute('data-keys');
  return [{
    label: name, run: () => button.click(),
    ...(keys ? { keys } : {}),
    ...(pressed !== null ? { checked: pressed === 'true' } : {}),
    ...((button as HTMLButtonElement).disabled ? { disabled: true } : {}),
  }];
}

/**
 * Shows every control, then drops them in `dropOrder` until the slot's contents fit its width. Mobius's suggestion
 * gives way after the "low" controls and before the app's main ones (Ctrl+Enter still takes it). In a window too
 * narrow even for the kept controls, those go too, the last first, all but Undo and the ⋯ menu itself: nothing is ever
 * drawn over anything else. Returns the dropped controls, in the order they sit in the toolbar.
 */
export function fitToolbar(slot: HTMLElement, strip: HTMLElement | null = slot.parentElement): HTMLElement[] {
  // The shell's own low-priority buttons at the toolbar's end (Comments) drop before any of the app's.
  const trail = strip ? [...strip.querySelectorAll<HTMLElement>(':scope > .strip-right > [data-priority="low"]')] : [];
  const offer = strip?.querySelector<HTMLElement>(':scope > .strip-right > .mobius-suggest') ?? null;
  [...trail, ...(offer ? [offer] : []), ...slot.querySelectorAll<HTMLElement>('[data-dropped]')].forEach((el) => el.removeAttribute('data-dropped'));
  const controls = controlsOf(slot);
  // Measured by where the controls end, not by scroll width: an open popover inside a control is not a control.
  const end = strip?.querySelector<HTMLElement>(':scope > .strip-right');
  const fits = () => {
    const room = slot.getBoundingClientRect().right + 1;
    if (controls.some((el) => !el.hasAttribute('data-dropped') && rightOf(el) > room)) return false;
    return !strip || !end || end.getBoundingClientRect().right <= strip.getBoundingClientRect().right + 1;
  };
  const dropped = new Set<HTMLElement>();
  const priorities = controls.map(priorityOf);
  const inOrder = dropOrder(priorities);
  const low = inOrder.filter((i) => priorities[i] === 'low').map((i) => controls[i]!);
  const normal = inOrder.filter((i) => priorities[i] !== 'low').map((i) => controls[i]!);
  const kept = controls.filter((el, i) => priorities[i] === 'keep' && !el.closest('.bar-pinned, [data-place="menu"], .bar-view-group')).reverse();
  const order = [...trail, ...low, ...(offer ? [offer] : []), ...normal, ...kept];
  for (const el of order) {
    if (fits()) break;
    el.setAttribute('data-dropped', '');
    dropped.add(el);
    // A View group whose controls have all gone goes too (its line with them).
    const inner = el.parentElement;
    if (inner && isInnerGroup(inner) && [...inner.children].every((k) => k.hasAttribute('data-dropped'))) inner.setAttribute('data-dropped', '');
    // A divider with nothing shown after it in its group goes too.
    for (const group of slot.querySelectorAll<HTMLElement>(':scope > .ui-toolbar-group')) {
      const kids = [...group.children] as HTMLElement[];
      kids.forEach((k, at) => {
        if (isDivider(k) && kids.slice(at + 1).every((after) => isDivider(after) || after.hasAttribute('data-dropped'))) k.setAttribute('data-dropped', '');
      });
    }
  }
  return [...trail, ...(offer ? [offer] : []), ...controls].filter((el) => dropped.has(el));
}
