import { useEffect, useState, type RefObject } from 'react';

/**
 * How much of the view's right side a panel lies over, in pixels. In a smaller window the thread, and settings kept at
 * the side, slide over the page instead of taking a column from it; the plan and its tools then keep to what is left.
 * The settings that stand beside a chosen piece are not counted: they come and go with the choice.
 */
export function useCovered(view: RefObject<HTMLElement | null>, on: boolean, again: unknown): number {
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    const body = on ? view.current?.closest<HTMLElement>('.body') : null;
    if (!body) { setCovered(0); return undefined; }
    const read = () => setCovered(Math.max(0, ...[...body.querySelectorAll<HTMLElement>(':scope > .dock:is(.right, .inspector):not([data-beside])')].map((d) => (getComputedStyle(d).position === 'absolute' ? d.offsetWidth : 0))));
    const sizes = new ResizeObserver(read);
    const watch = () => { sizes.disconnect(); sizes.observe(body); for (const d of body.querySelectorAll(':scope > .dock')) sizes.observe(d); read(); };
    const panels = new MutationObserver(watch);
    panels.observe(body, { childList: true });
    watch();
    return () => { sizes.disconnect(); panels.disconnect(); };
  }, [view, on, again]);
  return covered;
}
