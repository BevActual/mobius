import { useEffect, useState } from 'react';
import './recorder-pin.css';

/** True in a pinned screenshot's own window. The shell labels it `recorder-pin-<n>`; `?view=recorder-pin` shows one in a plain browser. */
export function isRecorderPinWindow(): boolean {
  const meta = (window as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__?.metadata;
  if (meta?.currentWindow?.label?.startsWith('recorder-pin-')) return true;
  try { return new URLSearchParams(window.location.search).get('view') === 'recorder-pin'; } catch { return false; }
}

const LESS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h10" /></svg>;
const MORE = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h10M10 5v10" /></svg>;
const CLOSE = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.500 5.500 9 9M14.500 5.500l-9 9" /></svg>;

/** A screenshot on top of everything: drag it anywhere, make it bigger or smaller, and close it. A long one scrolls. */
export function RecorderPin() {
  const [pin, setPin] = useState<{ name: string; picture: string } | null>(null);
  const bridge = window.mobius?.recording;
  useEffect(() => {
    void bridge?.pinned().then((p) => { if (p) { document.title = p.name; setPin(p); } else void bridge.closePin(); }).catch(() => undefined);
  }, [bridge]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void bridge?.closePin();
      else if (e.key === '+' || e.key === '=') void bridge?.sizePin(1);
      else if (e.key === '-') void bridge?.sizePin(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [bridge]);
  return (
    <main className="rec-pin" aria-label={pin?.name ?? 'Pinned screenshot'}>
      <div className="rec-pin-view" tabIndex={-1}>
        {pin && <div className="rec-pin-picture"><img src={pin.picture} alt={pin.name} draggable={false} /><i data-tauri-drag-region /></div>}
      </div>
      <div className="rec-pin-tools">
        <button type="button" aria-label="Smaller" title="Smaller (-)" onClick={() => void bridge?.sizePin(-1)}>{LESS}</button>
        <button type="button" aria-label="Bigger" title="Bigger (+)" onClick={() => void bridge?.sizePin(1)}>{MORE}</button>
        <button type="button" aria-label="Close" title="Close (Esc)" onClick={() => void bridge?.closePin()}>{CLOSE}</button>
      </div>
    </main>
  );
}
