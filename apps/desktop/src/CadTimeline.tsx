/**
 * CAD's timeline (Fusion's and Onshape's feature history): the part's shapes as steps, in the order they are built, with
 * a marker after the last one built. Drag the marker back (or use its arrows) to see the part as it was at an earlier
 * step and change that step; new shapes go in at the marker, and the steps after it come back when it is moved to the
 * end. Only the view rolls back: the file, export and Mobius always have the whole part.
 */
import { Fragment, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { Shape } from './cad-format';

export function CadTimeline({ shapes, at, selected, markOf, sayOf, onSelect, onRoll }: {
  shapes: readonly Shape[];
  /** How many steps are built: the marker sits after step `at` (all of them when it equals the count). */
  at: number;
  selected: string | null;
  markOf: (s: Shape) => ReactNode;
  sayOf: (s: Shape) => string;
  onSelect: (id: string) => void;
  onRoll: (at: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  // The marker is drawn where it now sits among the steps, so a marker that had the focus gets it back after a move.
  const keepFocus = useRef(false);
  useLayoutEffect(() => {
    if (!keepFocus.current) return;
    keepFocus.current = false;
    list.current?.querySelector<HTMLElement>('.cad-roll')?.focus();
  }, [at]);
  const n = shapes.length;
  const roll = (to: number) => onRoll(Math.max(0, Math.min(n, to)));
  /** Where the marker lands for a pointer at `x`: after every step whose middle is to its left. */
  const gapAt = (x: number) => {
    const steps = [...(list.current?.querySelectorAll<HTMLElement>('.cad-step') ?? [])];
    return steps.filter((el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2 < x; }).length;
  };
  const drag = (e: ReactPointerEvent<HTMLLIElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).focus();
    const move = (ev: PointerEvent) => { keepFocus.current = true; roll(gapAt(ev.clientX)); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const keys = (e: KeyboardEvent) => {
    const to = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? at - 1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? at + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n : null;
    if (to === null) return;
    e.preventDefault();
    e.stopPropagation();
    keepFocus.current = true;
    roll(to);
  };
  const marker = (
    <li className="cad-roll" role="slider" tabIndex={0} aria-label="Built up to" aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={n} aria-valuenow={at}
      aria-valuetext={at === n ? `All ${n} steps` : `${at} of ${n} steps`} title="Drag back to see and change the part as it was at that step"
      onPointerDown={drag} onKeyDown={keys}>
      <span aria-hidden="true" />
    </li>
  );
  return (
    <div className="cad-timeline" role="group" aria-label="Timeline">
      <button type="button" className="cad-tl-btn" aria-label="Back one step" title="Back one step" disabled={at === 0} onClick={() => roll(at - 1)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 4 6 8l4 4" /></svg>
      </button>
      <ol ref={list} className="cad-steps" aria-label="Steps">
        {shapes.map((s, i) => (
          <Fragment key={s.id}>
            {i === at && marker}
            <li className="cad-step-item">
              <button type="button" className="cad-step" data-after={i >= at || undefined} data-hidden={s.hidden || undefined} aria-pressed={s.id === selected}
                aria-label={`Step ${i + 1}, ${s.name}: ${sayOf(s)}${i >= at ? ', not built now' : ''}`} title={`${i + 1}. ${s.name} · double-click to build up to here`}
                onClick={() => onSelect(s.id)} onDoubleClick={() => roll(i + 1)}>
                {markOf(s)}<span>{s.name}</span>
              </button>
            </li>
          </Fragment>
        ))}
        {at === n && marker}
      </ol>
      <button type="button" className="cad-tl-btn" aria-label="Forward one step" title="Forward one step" disabled={at === n} onClick={() => roll(at + 1)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>
      </button>
      {at < n && <button type="button" className="cad-tl-end" onClick={() => roll(n)}>Build all</button>}
    </div>
  );
}
