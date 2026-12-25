import { useEffect, useRef } from 'react';

/** How many rows of a long list are drawn at first, and how many more each time it is scrolled near its end. A list of
 *  thousands (a notebook's pages, saved chats) then opens as fast as a short one (docs/developers/speed.md). */
export const FIRST_ROWS = 100;
export const MORE_ROWS = 200;

/** The end of a list drawn in part: when it scrolls into view, more rows are drawn. */
export function MoreRows({ onMore }: { onMore: () => void }) {
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const el = end.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const seen = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) onMore(); }, { rootMargin: '400px 0px' });
    seen.observe(el);
    return () => seen.disconnect();
  }, [onMore]);
  return <li ref={end} className="side-more" aria-hidden="true" />;
}
