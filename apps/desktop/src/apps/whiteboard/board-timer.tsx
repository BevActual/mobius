import { useEffect, useRef, useState } from 'react';
import { barIcon, OneTool, PointMenu } from '../../ui';

/** The lengths the timer offers, in minutes: a quick vote, a round of ideas, a longer discussion. */
export const TIMER_MINUTES = [1, 3, 5, 10, 15] as const;

/** Seconds left as the timer shows them: 4:05, or 0:00 once it has run out. */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** A soft two-note chime, made on the spot so no sound file is needed. */
function chime(): void {
  try {
    const ctx = new AudioContext();
    [660, 880].forEach((hz, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      const at = ctx.currentTime + i * 0.28;
      o.type = 'sine';
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.18, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
      o.connect(g).connect(ctx.destination);
      o.start(at);
      o.stop(at + 0.95);
    });
    window.setTimeout(() => void ctx.close(), 1600);
  } catch { /* no sound here: the note still says time is up */ }
}

type Run = { ends: number; left?: undefined } | { ends?: undefined; left: number };

/**
 * A workshop timer for the board, as FigJam's and Miro's: pick the minutes, pause and go on, stop. When it reaches zero
 * it chimes and says so. It is kept with the open board, not in the file.
 */
export function BoardTimer({ onDone, one = false, starts }: { onDone: () => void; /** On the one-row bar: an icon like the others there. */ one?: boolean; /** Started from elsewhere (the tools at the foot): given what starts it, and drawn only while it runs. */ starts?: { current: (minutes: number) => void } }) {
  const [run, setRun] = useState<Run | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!run || run.ends === undefined) return undefined;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      if (t >= run.ends) { setRun(null); chime(); done.current(); }
    };
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [run]);
  const start = (minutes: number) => { setMenuAt(null); const t = Date.now(); setNow(t); setRun({ ends: t + minutes * 60_000 }); };
  if (starts) starts.current = start;
  const left = run ? (run.ends !== undefined ? run.ends - now : run.left) : 0;
  const lengths = TIMER_MINUTES.map((m) => ({ label: m === 1 ? '1 minute' : `${m} minutes`, run: () => start(m) }));
  if (!run && starts) return null;
  if (!run && one) return <OneTool align="end" tool={{ label: 'Timer', title: 'Timer: for everyone at the board', icon: barIcon('M10 8v3l2 1.500M8 3.500h4', <circle cx="10" cy="11" r="5.500" />), menu: lengths }} />;
  if (!run) {
    return (
      <>
        <button type="button" className="strip-btn" aria-label="Timer" aria-haspopup="menu" title="Start a timer for everyone at the board" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenuAt({ x: r.left, y: r.bottom + 4 }); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="11" r="6" /><path d="M10 8v3l2 1.5M8 3.5h4" /></svg>
        </button>
        {menuAt && <PointMenu x={menuAt.x} y={menuAt.y} label="Timer" onClose={() => setMenuAt(null)} entries={lengths} />}
      </>
    );
  }
  const paused = run.ends === undefined;
  return (
    <span className="canvas-timer" role="timer" aria-label={`Timer, ${clockText(left)} left${paused ? ', paused' : ''}`} data-paused={paused || undefined} data-low={left < 10_000 || undefined}>
      <span className="canvas-timer-clock" aria-hidden="true">{clockText(left)}</span>
      <button type="button" className="strip-btn" aria-label={paused ? 'Go on' : 'Pause'} title={paused ? 'Go on' : 'Pause'} onClick={() => { const t = Date.now(); setNow(t); setRun(paused ? { ends: t + run.left } : { left: run.ends - t }); }}>
        <svg viewBox="0 0 20 20" aria-hidden="true">{paused ? <path d="M7 5v10l8-5z" /> : <path d="M7.5 5v10M12.5 5v10" />}</svg>
      </button>
      <button type="button" className="strip-btn" aria-label="Stop timer" title="Stop" onClick={() => setRun(null)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="6" width="8" height="8" rx="1" /></svg>
      </button>
    </span>
  );
}
