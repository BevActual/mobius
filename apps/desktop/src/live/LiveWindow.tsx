import { useEffect, useRef, useState } from 'react';
import type { LiveBarView } from '@mobius/shared';
import { LiveBarFace, LiveMarkFace } from './LiveBar';
import { useAppearance } from '../common/basics/useAppearance';

/** True in the Live bar's own window. The shell gives it the label `live-bar`; `?view=live-bar` shows it in a plain browser. */
export function isLiveBarWindow(): boolean {
  const meta = (window as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__?.metadata;
  if (meta?.currentWindow?.label === 'live-bar') return true;
  try { return new URLSearchParams(window.location.search).get('view') === 'live-bar'; } catch { return false; }
}

/**
 * Mobius Live over other programs: the bar the main window works out, drawn in a small window at the top of the screen
 * while Mobius is not in front. What is pressed goes back to the main window, which does it.
 */
export function LiveWindow() {
  useAppearance();
  const [view, setView] = useState<LiveBarView | null>(null);
  const asking = useRef(false);
  asking.current = !!view?.ask;
  useEffect(() => {
    const bar = window.mobius?.liveBar;
    if (!bar) return;
    const stop = bar.onState((next) => { if (next) setView(next); });
    void bar.last().then((last) => setView((now) => now ?? last));
    return stop;
  }, []);
  useEffect(() => {
    document.documentElement.classList.add('live-window');
    return () => document.documentElement.classList.remove('live-window');
  }, []);
  if (!view) return null;
  if (view.rest) return <LiveMarkFace view={view} act={(action) => void window.mobius?.liveBar?.act(action)} />;
  return <LiveBarFace view={view} act={(action, ask) => void window.mobius?.liveBar?.act(action, ask)} mark={{ action: 'card', title: 'Show the conversation here' }}
    onSize={(width, height) => void window.mobius?.liveBar?.fit?.(width, height, !!asking.current)} />;
}
