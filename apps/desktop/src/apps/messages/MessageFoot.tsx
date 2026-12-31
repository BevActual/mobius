import { useLayoutEffect, useRef, type ReactNode } from 'react';

/**
 * What stands at the foot of a conversation: a line about something done, and the box to write in. On the Desk it floats
 * over the messages, and says how tall it is (`--messages-foot`), so the newest one ends above it.
 */
export function MessageFoot({ floats, children }: { floats: boolean; children: ReactNode }) {
  const foot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = foot.current;
    const page = el?.parentElement;
    if (!el || !page) return undefined;
    const tell = () => page.style.setProperty('--messages-foot', `${el.offsetHeight}px`);
    tell();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(tell);
    watch.observe(el);
    return () => watch.disconnect();
  }, [floats]);
  return floats ? <div ref={foot} className="messages-foot">{children}</div> : <>{children}</>;
}
