import { useEffect, useState, type RefObject } from 'react';
import type { Moved } from './Slider';
import { splitTitle } from './Tooltip';

/**
 * A strip that says what the control under the pointer (or with focus) is and what it does, as Live's Info View does in
 * its corner (Live 12 manual, "The Info View"). It reads what the controls already carry: a Knob's or ParamCell's
 * name, `help` and `moved`, or any other control's `title`, with `data-help` for a sentence more. Screen readers hear the
 * same words from the controls themselves, so the strip is for the eye only.
 */

export interface InfoAbout { name: string; help?: string; moved?: Moved }

/** What moves it, short enough to leave room for the help (screen readers hear `MOVED_WORDS` from the control). */
const MOVED_SHORT: Record<Moved, string> = { automation: 'Automated', overridden: 'Automation overridden', modulator: 'Modulated', macro: 'On a macro' };
const MOVED = new Set<string>(Object.keys(MOVED_SHORT));

/** What the strip says for an element in it: the nearest control with a name, or nothing. */
export function infoAbout(start: Element | null, scope: Element): InfoAbout | null {
  const el = start?.closest('[data-info], [data-tip], [title]');
  if (!el || !scope.contains(el)) return null;
  const help = el.getAttribute('data-help') ?? undefined;
  const info = el.getAttribute('data-info');
  if (info) {
    const moved = el.getAttribute('data-moved') ?? '';
    return { name: info, help, moved: MOVED.has(moved) ? (moved as Moved) : undefined };
  }
  const title = (el as HTMLElement).dataset.tip ?? el.getAttribute('title') ?? '';
  const name = splitTitle(title).name;
  return name ? { name, help } : null;
}

export function InfoCorner({ scope, idle, className }: {
  /** The part of the window it speaks for. */
  scope: RefObject<HTMLElement | null>;
  /** What it says while nothing there is pointed at. */
  idle?: string;
  className?: string;
}) {
  // The control it speaks for, read again when its attributes change (a hand overriding automation turns its ring grey).
  const [el, setEl] = useState<Element | null>(null);
  const [, setSeen] = useState(0);
  useEffect(() => {
    const root = scope.current;
    if (!root) return;
    const pick = (start: Element | null) => start?.closest('[data-info], [data-tip], [title]') ?? null;
    const focused = () => (root.contains(document.activeElement) ? pick(document.activeElement) : null);
    const over = (e: Event) => { const next = pick(e.target as Element); if (next && infoAbout(next, root)) setEl(next); };
    const leave = () => setEl(focused());
    const out = (e: FocusEvent) => { if (!root.contains(e.relatedTarget as Node | null)) setEl(null); };
    root.addEventListener('pointerover', over);
    root.addEventListener('focusin', over);
    root.addEventListener('pointerleave', leave);
    root.addEventListener('focusout', out);
    return () => {
      root.removeEventListener('pointerover', over);
      root.removeEventListener('focusin', over);
      root.removeEventListener('pointerleave', leave);
      root.removeEventListener('focusout', out);
    };
  }, [scope]);
  useEffect(() => {
    if (!el) return;
    const watch = new MutationObserver(() => setSeen((n) => n + 1));
    watch.observe(el, { attributes: true, attributeFilter: ['data-info', 'data-help', 'data-moved', 'title'] });
    return () => watch.disconnect();
  }, [el]);
  const about = el && scope.current && el.isConnected ? infoAbout(el, scope.current) : null;
  return (
    <div className={className ? `ui-info ${className}` : 'ui-info'} aria-hidden="true" data-idle={!about || undefined} data-moved={about?.moved}>
      {about ? (
        <>
          <span className="ui-info-name">{about.name}</span>
          {about.help && <span className="ui-info-help">{about.help}</span>}
          {about.moved && <span className="ui-info-moved"><span className="ui-moved-dot" />{MOVED_SHORT[about.moved]}</span>}
        </>
      ) : idle && <span className="ui-info-help">{idle}</span>}
    </div>
  );
}
