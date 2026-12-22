import { useEffect, useRef, useState } from 'react';
import type { AnswerFor, BorrowNotice, LiveAsk, LiveBarAction, LiveBarView } from '@mobius/shared';
import type { Activity } from './activity';
import { endLive, lastWords, toggleLiveMute, useLive, type LiveState } from './live-state';
import { SpeakerIcon } from './ui/SpeakerIcon';
import { LivingTrefoil } from './ui/DotMatrix';

/** A step that goes ahead by itself unless stopped (Auto's countdown before send or delete). */
export interface LiveCountdown { until: number; what: string; onStop: () => void; onGo: () => void }

/** What Mobius waits on you for, and how to answer it: a step's OK, or a question (answered in the conversation). */
export interface LiveAskHandle { view: LiveAsk; answer?: (approve: boolean, duration: AnswerFor) => void }

interface Props {
  activity: Activity | null;
  /** Mobius is reading its answer aloud now. */
  speaking: boolean;
  /** You took over: Mobius waits at this step until you hand back. */
  control: { step: number; of?: number } | null;
  countdown: LiveCountdown | null;
  ask?: LiveAskHandle | null;
  /** Mobius answers in writing only (the speaker is off, or a meeting is being recorded). */
  silent?: boolean;
  onVoice?: () => void;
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
export function liveBarView(live: LiveState, { activity, speaking, control, countdown, canTakeOver, canHandBack, borrow = null, ask = null, silent = false }: {
  activity: Activity | null; speaking: boolean; control: { step: number; of?: number } | null; countdown: { what: string; until: number } | null; canTakeOver: boolean; canHandBack: boolean;
  borrow?: BorrowNotice | null;
  ask?: LiveAsk | null;
  silent?: boolean;
}): LiveBarView {
  const working = !!activity && !control;
  // Asking for or using your mouse or keyboard comes first: you should never be surprised by your own pointer moving.
  const state = borrow && borrow.state !== 'given' ? borrow.text
    : control ? 'You have control'
    : activity?.needsYou ? 'Needs you'
    : live.status === 'hearing' ? 'Hearing you'
    : live.status === 'muted' && !working && !speaking ? 'Muted'
    : speaking ? 'Speaking'
    : working ? 'Working'
    : 'Listening';
  const step = control
    ? `paused at step ${control.step}${control.of ? ` of ${control.of}` : ''}`
    : working && activity && !activity.needsYou
      ? [activity.label, activity.step && activity.step.total > 1 ? `${Math.min(activity.step.done + 1, activity.step.total)} of ${activity.step.total}` : ''].filter(Boolean).join(' · ')
      : '';
  const mode = borrow?.state === 'asking' ? 'waiting' : live.status === 'muted' && !working && !speaking ? 'stopped' : live.status === 'hearing' || (!working && !speaking) ? 'listening' : activity?.needsYou ? 'waiting' : control ? 'stopped' : 'working';
  // The last thing said, by whoever spoke last: Mobius while it speaks, or while its words are only written; else you.
  const line = live.saying && (speaking || silent || !live.heard) ? { who: 'Mobius' as const, text: lastWords(live.saying) } : live.heard ? { who: 'You' as const, text: lastWords(live.heard) } : null;
  return {
    state, step, mode, voice: live.status === 'hearing' ? Math.round(live.level * 20) / 20 : 0, line,
    countdown: countdown ? { what: countdown.what, until: countdown.until } : null,
    canTakeOver: working && canTakeOver && borrow?.state !== 'asking', canHandBack: !!control && canHandBack, canStop: working || !!control,
    borrow,
    // Only while nothing else holds the bar: a countdown goes ahead on its own, and a borrow is said first.
    ask: ask && !countdown && !control && borrow?.state !== 'asking' ? ask : null,
    needsYou: !!ask || !!countdown || borrow?.state === 'asking' || borrow?.state === 'using',
    muted: live.status === 'muted',
    silent,
  };
}

/** Nothing on the bar wants looking at: Mobius only listens, says nothing and waits on nothing. */
export function quietBar(view: LiveBarView): boolean {
  return ((view.mode === 'listening' && view.state === 'Listening') || view.state === 'Muted') && !view.needsYou && !view.ask && !view.countdown && !view.borrow && !view.canStop && !view.canHandBack;
}

/** How long the bar over other programs stays quiet before it rests as a mark at the edge of the screen. */
export const REST_AFTER_MS = 8000;

/** Whether the bar over other programs rests: after REST_AFTER_MS of quiet, until something happens or the mark is pressed. */
function useRest(quiet: boolean): [boolean, () => void] {
  const [rest, setRest] = useState(false);
  const [woken, setWoken] = useState(0);
  useEffect(() => {
    setRest(false);
    if (!quiet) return;
    const timer = window.setTimeout(() => setRest(true), REST_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [quiet, woken]);
  return [rest && quiet, () => setWoken((n) => n + 1)];
}

/** The bar itself, drawn from its view; every button says what it does through `act`. */
export function LiveBarFace({ view, act, mark = { action: 'open', title: 'Show the conversation' } }: {
  view: LiveBarView; act: (action: LiveBarAction, ask?: number) => void;
  /** What pressing the mark does: here, the conversation in Mobius; over other programs, the card; on the card, back to the bar. */
  mark?: { action: LiveBarAction; title: string };
}) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!view.countdown) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(timer);
  }, [view.countdown]);
  return (
    <div className="live-bar" role="region" aria-label="Mobius Live" data-state={view.state.toLowerCase().replace(/ /g, '-')} data-asking={view.ask ? 'true' : undefined}>
      <button type="button" className="live-bar-mark" onClick={() => act(mark.action)} title={mark.title} aria-label={mark.title}>
        <LivingTrefoil className="live-bar-trefoil" mode={view.mode} voice={view.voice} />
      </button>
      <div className="live-bar-text" aria-live="polite">
        <p className="live-bar-state"><span className="live-bar-name">Mobius Live</span><span className="live-bar-now">{view.state}</span>{view.step && <span className="live-bar-step">{view.step}</span>}</p>
        {view.borrow?.state === 'given' ? (
          <p className="live-bar-line live-bar-hint">{view.borrow.text}</p>
        ) : view.borrow?.state === 'asking' ? (
          <p className="live-bar-line live-bar-hint">Let go of the {view.borrow.needs === 'keys' ? 'keyboard' : view.borrow.needs === 'mouse' ? 'mouse' : 'mouse and keyboard'} and it goes ahead.</p>
        ) : view.ask ? (
          <>
            <p className="live-bar-line live-bar-ask" title={view.ask.text}>{view.ask.text}</p>
            {view.ask.preview && <p className="live-bar-preview" title={view.ask.preview}>{view.ask.preview}</p>}
            {view.ask.note && <p className="live-bar-line live-bar-hint">{view.ask.note}</p>}
          </>
        ) : view.countdown ? (
          <p className="live-bar-line live-bar-countdown">Will {view.countdown.what} in <span className="live-bar-n">{secondsLeft(view.countdown.until)}</span> s</p>
        ) : view.line ? (
          <p className="live-bar-line"><span className="live-bar-who">{view.line.who}</span>{view.line.who === 'You' ? `“${view.line.text}”` : view.line.text}</p>
        ) : (
          <p className="live-bar-line live-bar-hint">Talk any time, even while it works. Esc twice stops it.</p>
        )}
      </div>
      <div className="live-bar-actions">
        {view.borrow?.state === 'asking' && <><button type="button" className="btn" onClick={() => act('borrowLater')} title="Keep using it; Mobius waits">Not now</button><button type="button" className="btn" onClick={() => act('borrowSkip')} title="Mobius leaves this step out">Skip this step</button></>}
        {view.ask?.kind === 'approval' && (() => {
          const id = view.ask.id;
          return <>
            <button type="button" className="btn" onClick={() => act('askDecline', id)}>Decline</button>
            {view.ask.canAlways && <button type="button" className="btn" onClick={() => act('askAlways', id)} title="Allow this kind of step from now on">Always allow</button>}
            <button type="button" className="btn primary" onClick={() => act('askAllow', id)}>{view.ask.go}</button>
          </>;
        })()}
        {view.ask?.kind === 'question' && <button type="button" className="btn primary" onClick={() => act('open')}>Answer</button>}
        {view.countdown && <><button type="button" className="btn" onClick={() => act('countdownStop')}>Stop</button><button type="button" className="btn primary" onClick={() => act('countdownGo')}>Go now</button></>}
        {!view.countdown && view.canHandBack && <button type="button" className="btn primary" onClick={() => act('handBack')}>Hand back</button>}
        {!view.countdown && view.canTakeOver && <button type="button" className="btn" onClick={() => act('takeOver')} title="Pause Mobius where it is and do it yourself">Take over</button>}
        {!view.countdown && view.canStop && (
          <button type="button" className="live-bar-icon" aria-label="Stop Mobius" title="Stop (Esc twice)" onClick={() => act('stop')}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="4.5" width="7" height="7" rx="1.5" /></svg>
          </button>
        )}
        <button type="button" className="live-bar-icon" aria-pressed={!!view.muted} aria-label={view.muted ? 'Unmute Mobius Live' : 'Mute Mobius Live'} title={view.muted ? 'Unmute: Mobius hears you again' : 'Mute: Live stays on, hearing nothing'} onClick={() => act('mute')}>
          {view.muted
            ? <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="6" y="1.5" width="4" height="8" rx="2" /><path d="M4 7.5a4 4 0 0 0 8 0M8 11.5V14M2.5 2.5l11 11" /></svg>
            : <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="6" y="1.5" width="4" height="8" rx="2" /><path d="M4 7.5a4 4 0 0 0 8 0M8 11.5V14" /></svg>}
        </button>
        <button type="button" className="live-bar-icon" aria-pressed={!view.silent} aria-label="Speak replies" title={view.silent ? 'Mobius answers in writing. Press to hear it' : 'Mobius answers aloud. Press to keep it quiet'} onClick={() => act('voice')}>
          <SpeakerIcon state={view.silent ? 'never' : 'always'} />
        </button>
        <button type="button" className="live-bar-icon" aria-label="End Mobius Live" title="Stop listening" onClick={() => act('end')}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
        </button>
      </div>
    </div>
  );
}

/** The bar at rest over other programs: only the mark, at the edge of the screen. Pressing it opens the card. */
export function LiveMarkFace({ view, act }: { view: LiveBarView; act: (action: LiveBarAction) => void }) {
  return (
    <button type="button" className="live-mark" aria-label="Mobius Live is listening. Open the conversation" title="Mobius Live is listening. Talk any time, or press to see the conversation" onClick={() => act('card')}>
      <LivingTrefoil className="live-mark-trefoil" mode={view.mode} voice={view.voice} />
    </button>
  );
}

/** How long "It's yours again" stays on the bar after Mobius gives the mouse or keyboard back. */
const GIVEN_SHOWS_MS = 2000;

/** Mobius asking for, using or giving back your mouse or keyboard, as the shell says (Windows computer control). */
function useBorrow(): BorrowNotice | null {
  const [notice, setNotice] = useState<BorrowNotice | null>(null);
  useEffect(() => {
    const bar = window.mobius?.liveBar;
    if (!bar?.onBorrow) return;
    return bar.onBorrow(setNotice);
  }, []);
  useEffect(() => {
    if (notice?.state !== 'given') return;
    const timer = window.setTimeout(() => setNotice(null), GIVEN_SHOWS_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return notice;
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
export function LiveBar({ activity, speaking, control, countdown, ask = null, silent = false, onVoice, onOpen, onStop, onTakeOver, onHandBack, inApp = true }: Props) {
  const live = useLive();
  const inFront = useInFront();
  const borrow = useBorrow();
  // A borrow shows the bar even with Live off: Mobius always says before it uses your mouse or keyboard.
  const view = live.status === 'off' && !borrow ? null : liveBarView(live, { activity, speaking, control, countdown, canTakeOver: !!onTakeOver, canHandBack: !!onHandBack, borrow, ask: ask?.view ?? null, silent });
  const [rest, wake] = useRest(!!view && quietBar(view));
  const act = (action: LiveBarAction, asked?: number) => {
    if (action === 'wake') { wake(); return; }
    // An answer counts only for the ask it was pressed on: one drawn a moment ago never answers a newer one.
    if (action === 'askAllow' || action === 'askAlways' || action === 'askDecline') {
      if (ask?.answer && view?.ask && asked === ask.view.id) ask.answer(action !== 'askDecline', action === 'askAlways' ? 'always' : 'once');
      return;
    }
    if (action === 'open') onOpen();
    else if (action === 'stop') onStop();
    else if (action === 'takeOver') onTakeOver?.();
    else if (action === 'handBack') onHandBack?.();
    else if (action === 'end') endLive();
    else if (action === 'mute') toggleLiveMute();
    else if (action === 'voice') onVoice?.();
    else if (action === 'countdownStop') countdown?.onStop();
    else if (action === 'countdownGo') countdown?.onGo();
    else if (action === 'borrowLater') void window.mobius?.liveBar?.answerBorrow?.('later');
    else if (action === 'borrowSkip') void window.mobius?.liveBar?.answerBorrow?.('skip');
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
    return bar.onAct((action, asked) => acts.current(action, asked));
  }, [on]);
  useEffect(() => {
    const bar = window.mobius?.liveBar;
    if (!bar || !away) return;
    void bar.show();
    return () => { void bar.hide(); };
  }, [away]);
  // Hand the bar over as it changes; the voice level is rounded, so it is sent only as often as it shows.
  const sent = JSON.stringify(view && { ...view, rest });
  useEffect(() => {
    if (away && view) void window.mobius?.liveBar?.push({ ...view, rest });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sent` is the view, compared by what it says.
  }, [away, sent]);
  if (!view || !inApp) return null;
  return <LiveBarFace view={view} act={act} />;
}
