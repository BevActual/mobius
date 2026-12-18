import { useEffect, useRef, useState } from 'react';
import type { LiveBarAction, LiveBarView } from '@mobius/shared';
import type { Activity } from './activity';
import { endLive, lastWords, useLive, type LiveState } from './live-state';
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
  /** Drawn over the app (the panel is closed). Without it the bar is drawn only over other programs, when Mobius is not in front. */
  inApp?: boolean;
}

function secondsLeft(until: number): number {
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

/** What the bar says, from Live, the turn and the voice: plain data, so its own window over other programs can draw it too. */
export function liveBarView(live: LiveState, { activity, speaking, control, countdown, canTakeOver, canHandBack }: {
  activity: Activity | null; speaking: boolean; control: { step: number; of?: number } | null; countdown: { what: string; until: number } | null; canTakeOver: boolean; canHandBack: boolean;
}): LiveBarView {
  const working = !!activity && !control;
  const state = control ? 'You have control'
    : activity?.needsYou ? 'Needs you'
    : live.status === 'hearing' ? 'Hearing you'
    : speaking ? 'Speaking'
    : working ? 'Working'
    : 'Listening';
  const step = control
    ? `paused at step ${control.step}${control.of ? ` of ${control.of}` : ''}`
    : working && activity && !activity.needsYou
      ? [activity.label, activity.step && activity.step.total > 1 ? `${Math.min(activity.step.done + 1, activity.step.total)} of ${activity.step.total}` : ''].filter(Boolean).join(' · ')
      : '';
  const mode = live.status === 'hearing' || (!working && !speaking) ? 'listening' : activity?.needsYou ? 'waiting' : control ? 'stopped' : 'working';
  // The last thing said, by whoever spoke last: Mobius while it speaks, else you.
  const line = live.saying && (speaking || !live.heard) ? { who: 'Mobius' as const, text: lastWords(live.saying) } : live.heard ? { who: 'You' as const, text: lastWords(live.heard) } : null;
  return {
    state, step, mode, voice: live.status === 'hearing' ? Math.round(live.level * 20) / 20 : 0, line,
    countdown: countdown ? { what: countdown.what, until: countdown.until } : null,
    canTakeOver: working && canTakeOver, canHandBack: !!control && canHandBack, canStop: working || !!control,
  };
}

/** The bar itself, drawn from its view; every button says what it does through `act`. */
export function LiveBarFace({ view, act }: { view: LiveBarView; act: (action: LiveBarAction) => void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!view.countdown) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(timer);
  }, [view.countdown]);
  return (
    <div className="live-bar" role="region" aria-label="Mobius Live" data-state={view.state.toLowerCase().replace(/ /g, '-')}>
      <button type="button" className="live-bar-mark" onClick={() => act('open')} title="Show the conversation">
        <LivingTrefoil className="live-bar-trefoil" mode={view.mode} voice={view.voice} />
      </button>
      <div className="live-bar-text" aria-live="polite">
        <p className="live-bar-state"><span className="live-bar-name">Mobius Live</span><span className="live-bar-now">{view.state}</span>{view.step && <span className="live-bar-step">{view.step}</span>}</p>
        {view.countdown ? (
          <p className="live-bar-line live-bar-countdown">Will {view.countdown.what} in <span className="live-bar-n">{secondsLeft(view.countdown.until)}</span> s</p>
        ) : view.line ? (
          <p className="live-bar-line"><span className="live-bar-who">{view.line.who}</span>{view.line.who === 'You' ? `“${view.line.text}”` : view.line.text}</p>
        ) : (
          <p className="live-bar-line live-bar-hint">Talk any time, even while it works. Esc twice stops it.</p>
        )}
      </div>
      <div className="live-bar-actions">
        {view.countdown && <><button type="button" className="btn" onClick={() => act('countdownStop')}>Stop</button><button type="button" className="btn primary" onClick={() => act('countdownGo')}>Go now</button></>}
        {!view.countdown && view.canHandBack && <button type="button" className="btn primary" onClick={() => act('handBack')}>Hand back</button>}
        {!view.countdown && view.canTakeOver && <button type="button" className="btn" onClick={() => act('takeOver')} title="Pause Mobius where it is and do it yourself">Take over</button>}
        {!view.countdown && view.canStop && (
          <button type="button" className="live-bar-icon" aria-label="Stop Mobius" title="Stop (Esc twice)" onClick={() => act('stop')}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="4.5" width="7" height="7" rx="1.5" /></svg>
          </button>
        )}
        <button type="button" className="live-bar-icon" aria-label="End Mobius Live" title="Stop listening" onClick={() => act('end')}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
        </button>
      </div>
    </div>
  );
}

/** Whether the Mobius window is in front: the bar over other programs shows only while it is not. */
function useInFront(): boolean {
  // Taken as in front until looked at, and then as the window says (it went to another program, or was put away).
  const [inFront, setInFront] = useState(true);
  useEffect(() => {
    const check = () => setInFront(document.visibilityState === 'visible' && document.hasFocus());
    // Live can start while Mobius is behind another program (the talk-from-anywhere keys never raise it), and then no
    // focus or blur comes to say so: look once now.
    check();
    window.addEventListener('focus', check);
    window.addEventListener('blur', check);
    document.addEventListener('visibilitychange', check);
    return () => { window.removeEventListener('focus', check); window.removeEventListener('blur', check); document.removeEventListener('visibilitychange', check); };
  }, []);
  return inFront;
}

/**
 * Mobius Live (docs/design/mobius-live.md): while you talk with Mobius, one small bar shows that it hears you, what it
 * is doing now, the last thing said either way, and the few things you may want at once: take over, stop, end. Over
 * the app while its panel is closed; over other programs, in a window of its own, while Mobius is not in front. Nothing
 * on it is new state: the composer listens, the panel speaks, the turn works.
 */
export function LiveBar({ activity, speaking, control, countdown, onOpen, onStop, onTakeOver, onHandBack, inApp = true }: Props) {
  const live = useLive();
  const inFront = useInFront();
  const view = live.status === 'off' ? null : liveBarView(live, { activity, speaking, control, countdown, canTakeOver: !!onTakeOver, canHandBack: !!onHandBack });
  const act = (action: LiveBarAction) => {
    if (action === 'open') onOpen();
    else if (action === 'stop') onStop();
    else if (action === 'takeOver') onTakeOver?.();
    else if (action === 'handBack') onHandBack?.();
    else if (action === 'end') endLive();
    else if (action === 'countdownStop') countdown?.onStop();
    else if (action === 'countdownGo') countdown?.onGo();
  };
  // The latest handlers, for what is pressed on the bar over other programs.
  const acts = useRef(act);
  acts.current = act;
  const away = !!view && !inFront && !!window.mobius?.liveBar;
  // What is pressed on the bar over other programs is heard for as long as Live is on, not only while Mobius is away:
  // Open brings Mobius to the front before its press arrives here, and a handler tied to `away` would be gone by then.
  const on = !!view;
  useEffect(() => {
    const bar = window.mobius?.liveBar;
    if (!bar || !on) return;
    return bar.onAct((action) => acts.current(action));
  }, [on]);
  useEffect(() => {
    const bar = window.mobius?.liveBar;
    if (!bar || !away) return;
    void bar.show();
    return () => { void bar.hide(); };
  }, [away]);
  // Hand the bar over as it changes; the voice level is rounded, so it is sent only as often as it shows.
  const sent = JSON.stringify(view);
  useEffect(() => {
    if (away && view) void window.mobius?.liveBar?.push(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sent` is the view, compared by what it says.
  }, [away, sent]);
  if (!view || !inApp) return null;
  return <LiveBarFace view={view} act={act} />;
}
