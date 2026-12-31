import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';

/**
 * What the card beside the work is made of, in every app (docs/design/apps-and-the-desk.md): small pictures to press, the
 * settings used most as sliders (`Slider`, laid out by the card), a field to say what to change, and the way to the rest.
 */
export interface PictureChoice {
  id: string;
  name: string;
  /** What is drawn in its small picture: a drawing, or nothing where `style` paints it. */
  picture?: ReactNode;
  style?: CSSProperties | undefined;
  title?: string;
}

/** Moves the choice, and the focus with it, along a row of radio buttons. */
const goAlong = (e: KeyboardEvent<HTMLElement>, ids: readonly string[], i: number, onPick: (id: string) => void) => {
  const by = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
  if (!by) return;
  e.preventDefault();
  const next = (i + by + ids.length) % ids.length;
  onPick(ids[next]!);
  e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
};

/** Small pictures to choose one of, four to a row and the rest a scroll away. Arrows go from one to the next. */
export function Pictures({ label, choices, value, onPick }: { label: string; choices: readonly PictureChoice[]; value: string | null; onPick: (id: string) => void }) {
  const row = useRef<HTMLDivElement>(null);
  // The chosen one is in sight, without moving anything but the row.
  useEffect(() => {
    const at = row.current, on = at?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (at && on && (on.offsetLeft < at.scrollLeft || on.offsetLeft + on.offsetWidth > at.scrollLeft + at.clientWidth)) at.scrollLeft = on.offsetLeft - (at.clientWidth - on.offsetWidth) / 2;
  }, [value]);
  const ids = choices.map((c) => c.id);
  const at = Math.max(0, choices.findIndex((c) => c.id === value));
  return (
    <div ref={row} className="beside-pictures" role="radiogroup" aria-label={label}>
      {choices.map((c, i) => (
        <button key={c.id} type="button" role="radio" aria-checked={c.id === value} tabIndex={i === at ? 0 : -1} title={c.title ?? c.name} onClick={() => onPick(c.id)} onKeyDown={(e) => goAlong(e, ids, i, onPick)}>
          <i aria-hidden="true" style={c.style}>{c.picture}</i><span>{c.name}</span>
        </button>
      ))}
    </div>
  );
}

/** Colors to choose one of, in one row across the card. */
export function Colors({ label, choices, value, onPick }: { label: string; choices: readonly { id: string; name: string; fill: string }[]; value: string | null; onPick: (id: string) => void }) {
  const ids = choices.map((c) => c.id), at = Math.max(0, ids.indexOf(value ?? ''));
  return (
    <div className="beside-colors" role="radiogroup" aria-label={label}>
      {choices.map((c, i) => <button key={c.id} type="button" role="radio" aria-checked={c.id === value} aria-label={c.name} title={c.name} tabIndex={i === at ? 0 : -1} style={{ background: c.fill }} onClick={() => onPick(c.id)} onKeyDown={(e) => goAlong(e, ids, i, onPick)} />)}
    </div>
  );
}

/** What to change, in words, for Mobius: its change comes back marked, to keep or discard. */
export function SayWhat({ onAsk, busy = false, label = 'Say what to change', hint = 'Say what to change' }: { hint?: string; onAsk: (words: string) => void; busy?: boolean; /** What a screen reader hears, where it says which thing. */ label?: string }) {
  const [words, setWords] = useState('');
  const send = (e: FormEvent) => { e.preventDefault(); const said = words.trim(); if (!said || busy) return; setWords(''); onAsk(said); };
  return (
    <form className="beside-say" aria-label="Ask Mobius for a change" onSubmit={send}>
      <input type="text" className="bare" aria-label={label} placeholder={hint} value={words} maxLength={2000} onChange={(e) => setWords(e.target.value)} />
      <button type="submit" aria-label="Ask Mobius" title={busy ? 'Mobius is working' : 'Ask Mobius (Enter)'} disabled={!words.trim() || busy}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 15.5V5M5.500 9 10 4.500 14.500 9" /></svg></button>
    </form>
  );
}

/** The card's last row: every setting there is, or back to the few. `note` says something short at its other end. */
export function AllSettings({ all, onAll, note }: { all: boolean; onAll: (all: boolean) => void; note?: ReactNode }) {
  return <p className="beside-foot"><button type="button" aria-expanded={all} onClick={() => onAll(!all)}>{all ? 'Fewer settings' : 'All settings'}</button>{note !== undefined && <span>{note}</span>}</p>;
}
