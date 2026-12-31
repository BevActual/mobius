import { useState } from 'react';

/**
 * A number to type or step in Music's bar (tempo, beats in a bar). What is typed is taken as it is and checked on Enter or
 * when the box is left, so 1, 14 and 140 can all be typed on the way to 140; the arrow keys step it at once, Escape puts
 * back what was there.
 */
export function TypedNumber({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const put = (v: number) => { const to = Math.min(max, Math.max(min, Math.round(v))); if (to !== value) onChange(to); };
  const take = () => { if (draft === null) return; setDraft(null); if (draft.trim() !== '' && Number.isFinite(Number(draft))) put(Number(draft)); };
  return (
    <input aria-label={label} type="number" min={min} max={max} value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.currentTarget.select()} onBlur={take}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); take(); }
        else if (e.key === 'Escape' && draft !== null) { e.preventDefault(); e.stopPropagation(); setDraft(null); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const from = draft !== null && draft.trim() !== '' ? Number(draft) : value;
          setDraft(null);
          put(from + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1));
        }
      }} />
  );
}
