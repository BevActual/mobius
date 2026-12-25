import { useEffect, useRef, useState } from 'react';
import type { RecorderBarView } from '@mobius/shared';
import { lengthWords } from './recorder-film';
import { longWords } from './recorder-long';
import { PAUSE, RECORD, STOP, TICK } from './recorder-icons';
import { BAR_ICONS } from '../../ui';
import './recorder-app.css';

/** True in Recorder's bar's own window. The shell gives it the label `recorder-bar`; `?view=recorder-bar` shows it in a plain browser. */
export function isRecorderBarWindow(): boolean {
  const meta = (window as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__?.metadata;
  if (meta?.currentWindow?.label === 'recorder-bar') return true;
  try { return new URLSearchParams(window.location.search).get('view') === 'recorder-bar'; } catch { return false; }
}

/** Over other programs while the screen is recorded: that it runs, for how long, your own face when the camera is on, and a way to stop. */
export function RecorderBar() {
  const [view, setView] = useState<RecorderBarView | null>(null);
  const [, tick] = useState(0);
  const face = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    document.documentElement.classList.add('recorder-window');
    const bar = window.mobius?.recording;
    if (!bar) return undefined;
    const stop = bar.onView((v) => { if (v) setView(v); });
    void bar.last().then((v) => setView((now) => now ?? v));
    const clock = window.setInterval(() => tick((n) => n + 1), 250);
    return () => { stop(); window.clearInterval(clock); };
  }, []);
  const camera = view?.camera ?? null;
  useEffect(() => {
    if (camera === null) return undefined;
    let own: MediaStream | null = null, live = true;
    void navigator.mediaDevices?.getUserMedia({ video: { ...(camera ? { deviceId: { exact: camera } } : {}), width: { ideal: 320 }, height: { ideal: 240 } } })
      .then((s) => { if (!live) { s.getTracks().forEach((t) => t.stop()); return; } own = s; if (face.current) face.current.srcObject = s; }).catch(() => undefined);
    return () => { live = false; own?.getTracks().forEach((t) => t.stop()); };
  }, [camera]);
  const act = (a: 'stop' | 'pause' | 'resume' | 'discard') => void window.mobius?.recording?.act(a);
  const paused = view ? view.since === null : false;
  if (view?.page) return (
    <div className="rec-bar" role="group" aria-label="Taking a long page" data-lost={view.page.lost || undefined}>
      <p className="rec-bar-says" role="status">{longWords(view.page)}</p>
      <button type="button" aria-label="Discard" title="Discard" onClick={() => act('discard')}>{BAR_ICONS.trash}</button>
      <button type="button" data-stop onClick={() => act('stop')}>{TICK}Done</button>
    </div>
  );
  const seconds = view ? view.seconds + (view.since === null ? 0 : Math.max(0, Date.now() - view.since) / 1000) : 0;
  return (
    <div className="rec-bar" role="group" aria-label="Recording" data-paused={paused || undefined}>
      {camera !== null && <video ref={face} muted autoPlay playsInline aria-label="Your camera" />}
      <p className="rec-clock" role="timer" aria-label={paused ? 'Paused' : 'Recording'}><i aria-hidden="true" />{lengthWords(seconds)}</p>
      <button type="button" aria-label={paused ? 'Go on' : 'Pause'} title={paused ? 'Go on' : 'Pause'} onClick={() => act(paused ? 'resume' : 'pause')}>{paused ? RECORD : PAUSE}</button>
      <button type="button" aria-label="Discard" title="Discard" onClick={() => act('discard')}>{BAR_ICONS.trash}</button>
      <button type="button" data-stop onClick={() => act('stop')}>{STOP}Stop</button>
    </div>
  );
}
