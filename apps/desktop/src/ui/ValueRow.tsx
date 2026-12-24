import { useId, useRef, useState, type InputHTMLAttributes, type PointerEvent, type ReactNode } from 'react';

/**
 * A setting in an inspector: its name at the left, its value at the right, and no box round it. The value is a field
 * all the same: a soft fill shows as the pointer or the caret comes to it. The name of a number can be dragged sideways
 * to change it (Shift for fine steps); while it is dragged `onChange` is called with `live` true, then once more
 * without it, so the app shows every step and keeps one undo.
 */

const DRAG_PX = 4;

/** The number a drag of `dx` pixels gives, on whole steps from where it started and within its ends. */
export function dragged(from: number, dx: number, step: number, min: number, max: number, fine = false): number {
  const by = Math.trunc(dx / DRAG_PX) * (fine ? step / 10 : step);
  return Math.min(max, Math.max(min, Number((from + by).toFixed(6))));
}

export interface ValueRowProps {
  label: string;
  value: number;
  onChange: (value: number, live?: boolean) => void;
  min: number;
  max: number;
  step?: number;
  /** After the value: "ft", "°". */
  unit?: ReactNode;
}

export function ValueRow({ label, value, onChange, min, max, step = 1, unit }: ValueRowProps) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  const drag = useRef<{ x: number; from: number; now: number; moved: boolean } | null>(null);
  const down = (e: PointerEvent<HTMLLabelElement>) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, from: value, now: value, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLLabelElement>) => {
    const d = drag.current;
    if (!d) return;
    const next = dragged(d.from, e.clientX - d.x, step, min, max, e.shiftKey);
    if (next === d.now) return;
    d.moved = true; d.now = next;
    onChange(next, true);
  };
  const up = () => {
    const d = drag.current;
    // A press that did not move goes to the field, as on any label; a drag is kept.
    if (d?.moved) onChange(d.now);
    else drag.current = null;
  };
  return (
    <div className="ui-value">
      <label className="ui-value-name" htmlFor={id} data-drag="" onPointerDown={down} onPointerMove={move} onPointerUp={up}
        onPointerCancel={() => { const d = drag.current; drag.current = null; if (d?.moved) onChange(d.from); }}
        onClick={(e) => { if (drag.current?.moved) e.preventDefault(); drag.current = null; }}>{label}</label>
      <span className="ui-value-box">
        <input id={id} type="number" className="ui-value-input" step={step} min={min} max={max} value={text ?? value}
          onChange={(e) => { setText(e.target.value); const n = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n))); }}
          onBlur={() => setText(null)} />
        {unit !== undefined && <span className="ui-value-unit" aria-hidden="true">{unit}</span>}
      </span>
    </div>
  );
}

/** The same row for a name or any other words. */
export function TextRow({ label, onChange, ...rest }: { label: string; onChange: (value: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'>) {
  const id = useId();
  return (
    <div className="ui-value">
      <label className="ui-value-name" htmlFor={id}>{label}</label>
      <span className="ui-value-box" data-words=""><input id={id} className="ui-value-input" onChange={(e) => onChange(e.target.value)} {...rest} /></span>
    </div>
  );
}
