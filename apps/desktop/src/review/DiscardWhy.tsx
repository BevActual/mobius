import { useEffect, useRef, useState } from 'react';
import { DISCARDED, lessonSource, lessonText, setAskWhy } from './review-learn';

/** How long the note waits, untouched, before it goes away by itself. */
const WAIT_MS = 12_000;

/**
 * After a Discard: one quiet line at the bottom asking why, so Mobius can do better next time. What is written is kept
 * as something Mobius learned (Settings > Memory shows it, to keep, change or forget); nothing is kept otherwise.
 */
export function DiscardWhy() {
  const [app, setApp] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const open = (e: Event) => {
      setApp((e as CustomEvent<{ app?: string }>).detail?.app ?? '');
      setWhy('');
      setSaid(null);
      setTouched(false);
    };
    window.addEventListener(DISCARDED, open);
    return () => window.removeEventListener(DISCARDED, open);
  }, []);

  // Away by itself unless the person started on it; a "Remembered" line goes sooner.
  useEffect(() => {
    window.clearTimeout(timer.current);
    if (app === null || (touched && said === null)) return undefined;
    timer.current = window.setTimeout(() => setApp(null), said === null ? WAIT_MS : 3_000);
    return () => window.clearTimeout(timer.current);
  }, [app, touched, said]);

  if (app === null || !window.mobius.memory) return null;
  const close = () => setApp(null);
  const remember = async () => {
    const line = lessonText(app, why);
    if (!line) return;
    const learn = window.mobius.memory?.learn ?? window.mobius.memory?.restore;
    const done = await learn?.(line, 'prefs', lessonSource(app));
    setSaid(!done || done.ok ? 'Remembered. You can keep, change or forget it in Settings > Memory.' : `Mobius could not remember that: ${done.error}`);
  };

  if (said !== null) {
    return (
      <div className="ui-undo discard-why" role="status">
        <span className="ui-undo-text">{said}</span>
        <button type="button" className="ui-undo-x" aria-label="Dismiss" onClick={close}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg></button>
      </div>
    );
  }
  return (
    <form className="ui-undo discard-why" role="group" aria-label="Tell Mobius why you discarded it" onSubmit={(e) => { e.preventDefault(); void remember(); }}>
      <label className="ui-undo-text" htmlFor="discard-why">Discarded. Why?</label>
      <input id="discard-why" className="discard-why-field" value={why} maxLength={240} placeholder="Too formal, keep my headings…" autoComplete="off"
        onFocus={() => setTouched(true)} onChange={(e) => { setTouched(true); setWhy(e.target.value); }}
        onKeyDown={(e) => { if (e.key === 'Escape') close(); }} />
      <button type="submit" className="ui-undo-btn" disabled={!why.trim()}>Remember</button>
      <button type="button" className="ui-undo-btn discard-why-off" title="Stop asking after a Discard (turn it back on in Settings > Memory)" onClick={() => { setAskWhy(false); close(); }}>Don't ask</button>
      <button type="button" className="ui-undo-x" aria-label="Dismiss" onClick={close}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg></button>
    </form>
  );
}
