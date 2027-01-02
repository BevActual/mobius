import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { drawAllRows } from '../../common/library/LongRows';
import { lookAsked, lookShown, useLooks } from '../../common/work/look';
import { afterPaint } from '../../ui/frame';

/*
 * Where a list stands when it opens (docs/design/tasks.md): at the first task of a change that waits for Keep, once, and
 * after that where it was left, or at the change again for Look (common/work/look.ts). Kept while Mobius runs.
 */
const places = new Map<string, number>();
const shown = new Set<string>();
/** Rows and the goal above them may still be coming in, so the change is held in view this long. */
const SETTLE_MS = 1500;

/**
 * How far to scroll so that a change from `top` to `bottom` is in view, in a page whose clear part goes from 0 to `room`:
 * nothing when all of it shows already; else its start a quarter down, or nearer the top when its end would not fit.
 */
export function scrollToShow(top: number, bottom: number, room: number): number {
  if (top >= 0 && bottom <= room) return 0;
  const lead = Math.min(160, room / 4);
  return top - Math.max(16, Math.min(lead, room - (bottom - top)));
}

/** `list`: the list on the page, null for anything else. `change`: names what waits for Keep in it, empty when nothing does. */
export function useListPlace(page: RefObject<HTMLElement | null>, list: string | null, loaded: boolean, change: string): void {
  const opening = useRef<string | null>(null), looks = useLooks();
  useLayoutEffect(() => {
    const el = page.current;
    if (!el || !loaded) return undefined;
    opening.current = list;
    el.scrollTop = (list !== null && places.get(list)) || 0;
    if (list === null) return undefined;
    const keep = () => { places.set(list, el.scrollTop); };
    // Once the person does something on the page it stays where they have it.
    const stay = () => { opening.current = null; };
    const on = ['pointerdown', 'wheel', 'keydown'] as const;
    el.addEventListener('scroll', keep, { passive: true });
    on.forEach((e) => el.addEventListener(e, stay, { passive: true }));
    return () => { el.removeEventListener('scroll', keep); on.forEach((e) => el.removeEventListener(e, stay)); };
  }, [page, list, loaded]);
  useEffect(() => {
    const el = page.current;
    if (!el || !loaded || list === null || !change) return undefined;
    const file = `tasks/${list}.md`, asked = lookAsked(file);
    if (asked) opening.current = list;
    if (opening.current !== list) return undefined;
    const name = `${list}\n${change}`;
    if (shown.has(name) && !asked) { opening.current = null; return undefined; }
    let sized: ResizeObserver | undefined, timer = 0;
    const show = () => {
      // Opened for one of its tasks (from a search, an event): that one has the keyboard, and is what to show.
      if (document.activeElement?.closest('.task') && el.contains(document.activeElement)) opening.current = null;
      if (opening.current !== list) return;
      const first = el.querySelector('.task[data-proposed]'), bar = el.querySelector('.task-change .change-float-bar');
      // A change to tasks that were there is said at the head of the list.
      if (!first && el.querySelector('.note-review')) { shown.add(name); lookShown(file); el.scrollTop = 0; return; }
      if (!first || !bar) return;
      shown.add(name);
      lookShown(file);
      const box = el.getBoundingClientRect(), room = el.clientHeight - parseFloat(getComputedStyle(el).paddingBottom);
      const by = scrollToShow(first.getBoundingClientRect().top - box.top, bar.getBoundingClientRect().bottom - box.top, room);
      if (by) el.scrollTop += by;
    };
    const cancel = afterPaint(() => {
      // In a list of hundreds the change may be among the rows that are not drawn yet.
      if (!el.querySelector('.task-change, .note-review')) drawAllRows();
      show();
      sized = new ResizeObserver(show);
      for (const part of el.children) sized.observe(part);
      timer = window.setTimeout(() => { sized?.disconnect(); if (opening.current === list) opening.current = null; }, SETTLE_MS);
    });
    return () => { cancel(); sized?.disconnect(); window.clearTimeout(timer); };
  }, [page, list, loaded, change, looks]);
}
