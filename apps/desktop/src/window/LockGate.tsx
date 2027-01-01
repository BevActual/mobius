import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { EmptyState } from '../common/basics/EmptyState';
import { MobiusMark } from '../common/basics/MobiusMark';
import { WindowButtons } from '../ui/WindowButtons';

/** The cover, while there is one. */
let covering: HTMLElement | null = null;

// Shortcuts are heard by the window itself, wherever the keyboard is, and the first to listen hears first. This listens from
// the moment the page is read, before anything in the app does, so none of them gets past the cover.
function hold(e: KeyboardEvent): void {
  if (!covering) return;
  e.stopImmediatePropagation();
  const own = e.target instanceof Node && covering.contains(e.target) && !e.ctrlKey && !e.altKey && !e.metaKey && ['Enter', ' ', 'Tab'].includes(e.key);
  if (!own) e.preventDefault();
}
if (typeof window !== 'undefined') for (const kind of ['keydown', 'keyup', 'keypress'] as const) window.addEventListener(kind, hold, true);

/**
 * Mobius locked while the person is away (Settings, Privacy): a cover over the whole window, and nothing under it can be
 * seen, pressed, typed into or read out. What is under it stays as it is and goes on. Web pages, which lie over the
 * window, are taken away by the host.
 */
export function LockGate({ locked: first, small = false }: { locked: boolean; /** The floating windows: one button, no title row. */ small?: boolean }) {
  const [locked, setLocked] = useState(first);
  useEffect(() => {
    void window.mobius.lock?.state().then((s) => setLocked(s.locked), () => undefined);
    return window.mobius.lock?.onChange(setLocked);
  }, []);
  return locked ? <Cover small={small} /> : null;
}

function Cover({ small }: { small: boolean }) {
  const cover = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState('');

  useEffect(() => {
    const mine = cover.current;
    if (!mine) return;
    // Everything else in the window, and what is added to it while it is locked (a toast, a question of Mobius's).
    const shut = new Set<HTMLElement>();
    const close = () => {
      for (const el of document.body.children) if (el !== mine && el instanceof HTMLElement && !el.inert) { el.inert = true; shut.add(el); }
    };
    close();
    const added = new MutationObserver(close);
    added.observe(document.body, { childList: true });
    covering = mine;
    const before = document.activeElement;
    mine.querySelector<HTMLElement>('.empty-state button, .lock-small')?.focus();
    return () => {
      added.disconnect();
      covering = null;
      for (const el of shut) el.inert = false;
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);

  const open = useCallback(async () => {
    setAsking(true);
    setSaid('');
    const answer = await window.mobius.lock?.open().catch(() => null);
    setAsking(false);
    if (!answer?.open) setSaid(answer && !answer.busy ? 'Still locked. Try again.' : 'Windows Hello is busy. Try again in a moment.');
  }, []);

  return createPortal(
    <div ref={cover} className="lock-cover" role="dialog" aria-modal="true" aria-label="Mobius is locked" data-small={small || undefined}>
      {small ? <button type="button" className="lock-small" disabled={asking} onClick={() => void open()}><MobiusMark size={18} /> Mobius is locked. Open</button> : (
        <>
          <div className="window-stopped-bar" data-tauri-drag-region><WindowButtons /></div>
          <EmptyState icon={<MobiusMark size={40} />} title="Mobius is locked" line="What it is working on goes on." action={{ label: asking ? 'Asking…' : 'Open', run: () => { if (!asking) void open(); } }} />
          <p className="lock-said" role="status">{said}</p>
        </>
      )}
    </div>, document.body);
}
