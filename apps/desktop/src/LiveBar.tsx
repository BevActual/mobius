import { useEffect, useState } from 'react';
import type { Activity } from './activity';
import { endLive, lastWords, useLive } from './live-state';
import { LivingTrefoil } from './ui/DotMatrix';

/** A step that goes ahead by itself unless stopped (Auto's countdown before send or delete). */
export interface LiveCountdown { until: number; what: string; onStop: () => void; onGo: () => void }

interface Props {
  activity: Activity | null;
  /** Mobius is reading its answer aloud now. */
  speaking: boolean;
  /** You took over: Mobius waits at this step until you hand back. */
  control: { step: number; of?: number } | null;
  countdown: LiveCountdown | null;
  onOpen: () => void;
  onStop: () => void;
  onTakeOver?: () => void;
  onHandBack?: () => void;
}

function secondsLeft(until: number): number {
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

/**
 * Mobius Live (docs/design/mobius-live.md): while you talk with Mobius and its panel is closed, one small bar over the
 * app shows that it hears you, what it is doing now, the last thing said either way, and the few things you may want
 * at once: take over, stop, end. Nothing on it is new state: the composer listens, the panel speaks, the turn works.
 */
export function LiveBar({ activity, speaking, control, countdown, onOpen, onStop, onTakeOver, onHandBack }: Props) {
  const live = useLive();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!countdown) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(timer);
  }, [countdown]);
  if (live.status === 'off') return null;
  const working = !!activity && !control;
  const state = control ? 'You have control'
    : activity?.needsYou ? 'Needs you'
    : live.status === 'hearing' ? 'Hearing you'
    : speaking ? 'Speaking'
    : working ? 'Working'
    : 'Listening';
  const step = control
    ? `paused at step ${control.step}${control.of ? ` of ${control.of}` : ''}`
    : working && !activity.needsYou
      ? [activity.label, activity.step && activity.step.total > 1 ? `${Math.min(activity.step.done + 1, activity.step.total)} of ${activity.step.total}` : ''].filter(Boolean).join(' · ')
      : '';
  const mode = live.status === 'hearing' || (!working && !speaking) ? 'listening' : activity?.needsYou ? 'waiting' : control ? 'stopped' : 'working';
  // The last thing said, by whoever spoke last: Mobius while it speaks, else you.
  const line = live.saying && (speaking || !live.heard) ? { who: 'Mobius', text: live.saying } : live.heard ? { who: 'You', text: live.heard } : null;
  return (
    <div className="live-bar" role="region" aria-label="Mobius Live" data-state={state.toLowerCase().replace(/ /g, '-')}>
      <button type="button" className="live-bar-mark" onClick={onOpen} title="Show the conversation">
        <LivingTrefoil className="live-bar-trefoil" mode={mode} voice={live.status === 'hearing' ? live.level : 0} />
      </button>
      <div className="live-bar-text" aria-live="polite">
        <p className="live-bar-state"><span className="live-bar-name">Mobius Live</span><span className="live-bar-now">{state}</span>{step && <span className="live-bar-step">{step}</span>}</p>
        {countdown ? (
          <p className="live-bar-line live-bar-countdown">Will {countdown.what} in <span className="live-bar-n">{secondsLeft(countdown.until)}</span> s</p>
        ) : line ? (
          <p className="live-bar-line"><span className="live-bar-who">{line.who}</span>{line.who === 'You' ? `“${lastWords(line.text)}”` : lastWords(line.text)}</p>
        ) : (
          <p className="live-bar-line live-bar-hint">Talk any time, even while it works. Esc twice stops it.</p>
        )}
      </div>
      <div className="live-bar-actions">
        {countdown && <><button type="button" className="btn" onClick={countdown.onStop}>Stop</button><button type="button" className="btn primary" onClick={countdown.onGo}>Go now</button></>}
        {!countdown && control && onHandBack && <button type="button" className="btn primary" onClick={onHandBack}>Hand back</button>}
        {!countdown && working && onTakeOver && <button type="button" className="btn" onClick={onTakeOver} title="Pause Mobius where it is and do it yourself">Take over</button>}
        {!countdown && (working || control) && (
          <button type="button" className="live-bar-icon" aria-label="Stop Mobius" title="Stop (Esc twice)" onClick={onStop}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="4.5" width="7" height="7" rx="1.5" /></svg>
          </button>
        )}
        <button type="button" className="live-bar-icon" aria-label="End Mobius Live" title="Stop listening" onClick={endLive}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
        </button>
      </div>
    </div>
  );
}
