import { useLayoutEffect } from 'react';
import { arrived, leaving } from './wall-motion';

/** What a picture of a file becomes, and what it came from, while one gives way to the other. */
const OPENING = 'opening';
const page = () => document.querySelector<HTMLElement>('.stage .ui-panels-content') ?? document.querySelector<HTMLElement>('.stage');

/** The file behind this picture was chosen: its page opens out of it once it is there. */
export const opensFrom = (picture: Element | null): void => leaving(OPENING, picture);
/** The open file is about to give way to the wall it is on: it goes back into its picture there. */
export const goesBack = (): void => leaving(OPENING, page());

/**
 * For a place of pictures that opens files in its own stead. When it goes because one was chosen, the page opens out of
 * that picture; when it comes back over an open file (`current`, its picture), the page goes back into it.
 */
export function useOpens(current: () => HTMLElement | null): void {
  useLayoutEffect(() => {
    arrived(OPENING, current(), false);
    return () => { requestAnimationFrame(() => arrived(OPENING, page(), true)); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
