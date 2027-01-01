import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { AnswerFor, BorrowNotice, LiveAsk, LiveBarAction, LiveBarView, LivePlan } from '@mobius/shared';
import type { Activity } from '../mobius/activity';
import type { HubTarget } from '../common/work/search-hub';
import { Icon } from '../common/made/MadeParts';
import { choiceParts, type LivePlanHandle } from './live-plan';
import { useFlow } from './live-flow';
import { useStandsAbove } from './live-foot';
import { endLive, endWatching, lastWords, toggleLiveMute, useLive, type LiveState } from './live-state';
import { useWatching, type Watching } from './live-watch';
import { SpeakerIcon } from '../ui/SpeakerIcon';
import { LivingTrefoil } from '../ui/DotMatrix';
import { APP_ICONS } from '../common/basics/Rail';
import type { AppId } from '../apps';

/** A step that goes ahead by itself unless stopped (Auto's countdown before send or delete). */
export interface LiveCountdown { until: number; what: string; onStop: () => void; onGo: () => void }

/** What Mobius waits on you for, and how to answer it: a step's OK, or a question (by one of its choices, or in the conversation). */
export interface LiveAskHandle { view: LiveAsk; answer?: (approve: boolean, duration: AnswerFor) => void; choose?: (pick: number) => void }

interface Props {
  activity: Activity | null;
  /** Mobius is reading its answer aloud now. */
  speaking: boolean;
  /** You took over: Mobius waits at this step until you hand back. */
  control: { step: number; of?: number } | null;
  countdown: LiveCountdown | null;
  ask?: LiveAskHandle | null;
  /** The running job's steps, which the bar opens to. */
  plan?: LivePlanHandle | null;
  /** Opens what a step is using. */
  onOpenItem?: ((target: HubTarget) => void) | undefined;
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

/** The bar's words while Mobius watches a job being shown (live-watch.ts): every program, or only Mobius itself. */
const WATCHING = 'Watching you';
const WATCHING_MOBIUS = 'Watching you in Mobius';
const isWatching = (view: LiveBarView) => view.state === WATCHING || view.state === WATCHING_MOBIUS;

/** What the bar says, from Live, the turn and the voice: plain data, so its own window over other programs can draw it too. */
export function liveBarView(live: LiveState, { activity, speaking, control, countdown, canTakeOver, canHandBack, borrow = null, ask = null, silent = false, watching = null, plan = null }: {
  activity: Activity | null; speaking: boolean; control: { step: number; of?: number } | null; countdown: { what: string; until: number } | null; canTakeOver: boolean; canHandBack: boolean;
  borrow?: BorrowNotice | null;
  ask?: LiveAsk | null;
  silent?: boolean;
  watching?: Watching | null;
  plan?: LivePlan | null;
}): LiveBarView {
  const working = !!activity && !control;
  // Asking for or using your mouse or keyboard comes first: you should never be surprised by your own pointer moving.
  const state = borrow && borrow.state !== 'given' ? borrow.text
    : control ? 'You have control'
    // Said for as long as it watches, whatever else is going on: nobody should wonder whether it still does.
    : watching ? watching.everywhere ? WATCHING : WATCHING_MOBIUS
    : activity?.needsYou ? 'Needs you'
    : live.status === 'hearing' ? 'Hearing you'
    : live.status === 'muted' && !working && !speaking ? 'Muted'
    : speaking ? 'Speaking'
    : working ? 'Working'
    : 'Listening';
  const step = control
    ? `paused at step ${control.step}${control.of ? ` of ${control.of}` : ''}`
    : watching ? watching.steps > 0 ? `${watching.steps} ${watching.steps === 1 ? 'step' : 'steps'}` : ''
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
    app: working && !activity.needsYou ? activity.app : null,
    // The share of the plan that is done, counting the step it is on: how far the light has come along the bar.
    reach: working && !activity.needsYou && activity.step && activity.step.total > 1 ? Math.min(1, (activity.step.done + 1) / activity.step.total) : null,
    plan: activity ? plan : null,
  };
}

/**
 * How far Mobius's light reaches along the bar, 0 to 1. It says one of two things: how loud you are while you talk, or
 * how far the work is while Mobius works (all the way as it answers). With no plan to measure it stays near the mark; at rest there is none.
 */
export function lightReach(view: LiveBarView): number {
  if (view.ask || view.countdown || view.mode === 'waiting' || view.mode === 'stopped') return 0;
  if (view.state === 'Hearing you') return 0.25 + 0.75 * view.voice;
  // Its answer comes when the work is done: the light has gone all the way.
  if (view.state === 'Speaking') return 1;
  if (view.mode === 'working') return view.reach ?? 0.3;
  return 0;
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

/** What the bar says: one thing at a time, in this order. `words` is speech, yours or Mobius's; `count` is how far along. */
export interface LiveSaying { text: string; count?: string; hint?: string; words?: boolean }

/**
 * The one thing the bar says now. What you must know or answer comes first (your mouse, your control, a countdown); then
 * what you just said, for a moment, so you see it was heard right; then what Mobius says; then the step it is on; then
 * its state. `justHeard` and `justSaid`: those words are new.
 */
export function liveSaying(view: LiveBarView, justHeard = false, justSaid = false): LiveSaying {
  if (view.borrow?.state === 'given') return { text: view.borrow.text };
  if (view.borrow?.state === 'asking') return { text: view.borrow.text, hint: `Let go of the ${view.borrow.needs === 'keys' ? 'keyboard' : view.borrow.needs === 'mouse' ? 'mouse' : 'mouse and keyboard'} and it goes ahead.` };
  if (view.countdown) return { text: `Will ${view.countdown.what}`, count: `in ${secondsLeft(view.countdown.until)} s` };
  const at = /^(?:(.*) · )?(\d+ of \d+)$/.exec(view.step);
  const step = at ? at[1] ?? '' : view.step;
  const count = at?.[2];
  // Your control and your mouse in use are always named, with the step beside them.
  if (view.state === 'You have control' || view.borrow) return { text: view.state, ...(view.step ? { count: view.step } : {}) };
  if (isWatching(view)) return { text: view.state, ...(view.step ? { count: view.step } : { hint: view.state === WATCHING ? 'Do it as you always do, and say “That’s it” when you’re done.' : 'Other programs are not seen: “Let Mobius use this computer” is off.' }) };
  if (view.state === 'Needs you') return { text: view.state };
  if (view.state === 'Hearing you' && !justHeard) return { text: view.state };
  if (view.line?.who === 'You' && justHeard) return { text: `“${view.line.text}”`, words: true };
  if (view.line?.who === 'Mobius' && (view.state === 'Speaking' || (view.silent && (view.state !== 'Working' || justSaid)))) return { text: view.line.text, words: true };
  if (view.state === 'Working' && step) return { text: step, ...(count ? { count } : {}) };
  return { text: view.state, ...(count ? { count } : {}) };
}

/** How long what you said, or what Mobius writes instead of speaking, stays before the step takes its place. */
export const WORDS_SHOW_MS = 3500;

/** Whether `words` came in the last moment. */
function useNew(words: string | null): boolean {
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (!words) return;
    const timer = window.setTimeout(() => setShown(words), WORDS_SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [words]);
  return !!words && shown !== words;
}

/** The bar itself, drawn from its view; every button says what it does through `act`. */
export function LiveBarFace({ view, act, onSize, above = 0, mark = { action: 'open', title: 'Show the conversation' } }: {
  view: LiveBarView; act: (action: LiveBarAction, ask?: number, pick?: number) => void;
  /** What pressing the mark does: here, the conversation in Mobius; over other programs, the card; on the card, back to the bar. */
  mark?: { action: LiveBarAction; title: string };
  /** The bar's size as drawn, for the window around it over other programs. */
  onSize?: (width: number, height: number) => void;
  /** How much higher it stands, to clear what an app has at the foot of its page. */
  above?: number;
}) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!view.countdown) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(timer);
  }, [view.countdown]);
  const justHeard = useNew(view.line?.who === 'You' ? view.line.text : null);
  const justSaid = useNew(view.line?.who === 'Mobius' ? view.line.text : null);
  // Opened by a press on its words, the bar is the job: its steps, with what was asked for in the row.
  const [opened, setOpened] = useState(false);
  const plan = view.plan ?? null;
  const ended = !plan;
  useEffect(() => { if (ended) setOpened(false); }, [ended]);
  const now = liveSaying(view, justHeard, justSaid);
  // A question with choices is answered here. What is said answers it too, unless nothing is heard.
  const choices = view.ask?.choices?.length ? view.ask.choices : null;
  const showsPlan = opened && !!plan && !view.ask;
  const says: LiveSaying = choices ? { text: view.muted ? 'Choose one' : 'Choose one, or say it' }
    : showsPlan && view.state === 'Working' && !now.words && !view.countdown && !view.borrow ? { text: plan.asked, ...(now.count ? { count: now.count } : {}) }
    : now;
  const root = useRef<HTMLDivElement>(null);
  // The bar is as wide as what it says. With the pointer on it, it only grows, so a button never moves in under a press.
  const [held, setHeld] = useState<number | null>(null);
  const sized = useRef(onSize);
  sized.current = onSize;
  useEffect(() => {
    const bar = root.current;
    if (!bar || typeof ResizeObserver === 'undefined') return;
    const tell = () => { const box = bar.getBoundingClientRect(); sized.current?.(Math.ceil(box.width), Math.ceil(box.height)); };
    const watch = new ResizeObserver(tell);
    watch.observe(bar);
    tell();
    return () => watch.disconnect();
  }, []);
  // More: Always allow and the buttons an ask pushes aside. Closed again for each new ask.
  const [more, setMore] = useState<number | null>(null);
  const ask = choices ? null : view.ask;
  const open = !!ask && more === ask.id;
  const logo = (
    <button type="button" className="live-bar-mark" onClick={() => act(mark.action)} title={mark.title} aria-label={mark.title}>
      <LivingTrefoil className="live-bar-trefoil" mode={view.mode} voice={view.voice} />
    </button>
  );
  const stop = view.canStop && (
    <button type="button" className="live-bar-icon" aria-label="Stop Mobius" title="Stop (Esc twice)" onClick={() => act('stop')}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="4.5" y="4.5" width="7" height="7" rx="1.5" /></svg>
    </button>
  );
  const always = (
    <>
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
    </>
  );
  const reach = lightReach(view);
  // What the bar shows and offers. The count and the seconds left change in place, with no movement.
  useFlow(root, [ask ? `ask ${ask.id} ${open}` : says.text, ask ? '' : view.app ?? '', view.borrow?.state === 'asking', !!view.countdown, view.canStop, view.canTakeOver, view.canHandBack, isWatching(view), showsPlan, choices ? `choose ${view.ask?.id}` : ''].join('|'));
  return (
    <div ref={root} className="live-bar" role="region" aria-label="Mobius Live" data-state={view.state.toLowerCase().replace(/ /g, '-')} data-asking={ask ? 'true' : undefined} data-open={showsPlan || choices ? 'true' : undefined}
      onKeyDown={(event) => { if (event.key === 'Escape' && showsPlan) { event.stopPropagation(); setOpened(false); } }}
      style={{ ...(held && !ask && !showsPlan && !choices ? { minWidth: held } : {}), ...(above ? { '--live-above': `${above}px` } : {}) } as CSSProperties}
      onPointerEnter={() => setHeld(root.current?.offsetWidth ?? null)} onPointerLeave={() => setHeld(null)}>
      <span className="live-glass" aria-hidden="true"><span className="live-light" data-on={reach > 0 || undefined} style={{ '--reach': reach } as CSSProperties}><span className="live-light-reach"><span className="live-light-colors" /></span></span></span>
      {logo}
      {ask ? (
        <>
          <div className="live-ask-head">
            <div className="live-ask-text" aria-live="polite">
              <p className="live-ask-what" title={ask.text}>{ask.text}</p>
              {ask.note && <p className="live-ask-note">{ask.note}</p>}
            </div>
            {stop}
            <button type="button" className="live-bar-icon" aria-expanded={open} aria-label="More" title={ask.canAlways ? 'Always allow, Mute and End' : 'Mute and End'} onClick={() => setMore(open ? null : ask.id)}>
              <svg className="live-bar-dots" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.2" /><circle cx="8" cy="8" r="1.2" /><circle cx="12.5" cy="8" r="1.2" /></svg>
            </button>
          </div>
          {ask.preview && <p className="live-ask-preview" title={ask.preview}>{ask.preview}</p>}
          {ask.steps && ask.steps.length > 0 && <ol className="live-ask-steps" tabIndex={0} aria-label="Its steps">{ask.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
          <div className="live-ask-answers">
            {ask.kind === 'approval' ? (
              <>
                <button type="button" className="live-bar-word" onClick={() => act('askDecline', ask.id)}>{ask.refuse ?? 'Decline'}</button>
                <button type="button" className="live-bar-word" data-main onClick={() => act('askAllow', ask.id)}>{ask.go}</button>
              </>
            ) : <button type="button" className="live-bar-word" data-main onClick={() => act('open')}>Answer</button>}
          </div>
          {open && (
            <div className="live-ask-more">
              {ask.kind === 'approval' && ask.canAlways && <button type="button" className="live-bar-word" onClick={() => act('askAlways', ask.id)} title="Allow this kind of step from now on">Always allow</button>}
              <span className="live-ask-gap" />
              {always}
            </div>
          )}
        </>
      ) : (
        <>
          {!showsPlan && !choices && view.app && view.app in APP_ICONS && <svg viewBox="0 0 20 20" className="live-app" data-app={view.app} aria-hidden="true">{APP_ICONS[view.app as AppId]}</svg>}
          <div className="live-bar-text" aria-live="polite">
            <p className="live-bar-says" data-words={says.words || undefined} title={says.text}>{says.text}</p>
            {says.count && <span className="live-bar-count">{says.count}</span>}
            {says.hint && <p className="live-bar-hint">{says.hint}</p>}
            {plan && !choices && <button type="button" className="live-bar-opens" aria-expanded={showsPlan} aria-label="Steps" title={showsPlan ? 'Close the steps' : 'Show the steps'} onClick={() => setOpened(!showsPlan)} />}
          </div>
          <div className="live-bar-actions">
            {view.borrow?.state === 'asking' && <><button type="button" className="live-bar-word" onClick={() => act('borrowLater')} title="Keep using it; Mobius waits">Not now</button><button type="button" className="live-bar-word" onClick={() => act('borrowSkip')} title="Mobius leaves this step out">Skip this step</button></>}
            {view.countdown && <><button type="button" className="live-bar-word" onClick={() => act('countdownStop')}>Stop</button><button type="button" className="live-bar-word" data-main onClick={() => act('countdownGo')}>Go now</button></>}
            {!view.countdown && isWatching(view) && <button type="button" className="live-bar-word" data-main onClick={() => act('watchDone')} title="Stop watching, and write it down">Done</button>}
            {!view.countdown && view.canHandBack && <button type="button" className="live-bar-word" data-main onClick={() => act('handBack')}>Hand back</button>}
            {!view.countdown && view.canTakeOver && <button type="button" className="live-bar-word" onClick={() => act('takeOver')} title="Pause Mobius where it is and do it yourself">Take over</button>}
            <span className="live-bar-icons">{!view.countdown && stop}{always}</span>
          </div>
          {showsPlan && <PlanSteps plan={plan} onUsing={() => act('using')} />}
          {choices && (
            <div className="live-more live-choose" role="group" aria-label={view.ask!.text}>
              <p className="live-choose-what">{view.ask!.text}</p>
              {choices.map((choice, i) => {
                const { name, note } = choiceParts(choice);
                return <button key={i} type="button" onClick={() => act('askChoose', view.ask!.id, i)}><b>{name}</b>{note && <span>{note}</span>}</button>;
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

const STEP_SAYS = { done: 'Done', now: 'Now', failed: 'Did not work', next: 'Next' } as const;

/** The job in the open bar: what is done, the step it is on with the thing in hand, and what comes next. */
function PlanSteps({ plan, onUsing }: { plan: LivePlan; onUsing: () => void }) {
  return (
    <ol className="live-more live-steps" aria-label="Steps">
      {plan.before > 0 && <li data-state="more">{plan.before === 1 ? '1 step before' : `${plan.before} steps before`}</li>}
      {plan.steps.map((step, i) => {
        const using = step.using && <>{step.using.app && step.using.app in APP_ICONS && <Icon app={step.using.app as AppId} />}<span>{step.using.name}</span></>;
        return (
          <li key={plan.before + i} data-state={step.state} aria-current={step.state === 'now' ? 'step' : undefined}>
            <svg viewBox="0 0 20 20" role="img" aria-label={STEP_SAYS[step.state]}>{step.state === 'done' ? <path d="m4.5 10.5 3.5 3.5 7.5-8" /> : step.state === 'failed' ? <path d="m6 6 8 8m0-8-8 8" /> : <circle cx="10" cy="10" r={step.state === 'now' ? 4.5 : 3.5} />}</svg>
            <p title={step.text}>{step.text}</p>
            {using && (step.using!.opens ? <button type="button" className="live-using" title={`Open ${step.using!.name}`} onClick={onUsing}>{using}</button> : <span className="live-using">{using}</span>)}
            {step.asks && <em>Asks you first</em>}
          </li>
        );
      })}
      {plan.after > 0 && <li data-state="more">{plan.after === 1 ? '1 more step' : `${plan.after} more steps`}</li>}
    </ol>
  );
}

/** The bar at rest over other programs: only the mark with a small microphone, at the edge of the screen. Pressing it opens the card. */
export function LiveMarkFace({ view, act }: { view: LiveBarView; act: (action: LiveBarAction) => void }) {
  const now = view.muted ? 'Mobius Live is muted' : 'Mobius Live is listening';
  return (
    <button type="button" className="live-mark" aria-label={`${now}. Open the conversation`} title={view.muted ? `${now}. Press to see the conversation` : `${now}. Talk any time, or press to see the conversation`} onClick={() => act('card')}>
      <LivingTrefoil className="live-mark-trefoil" mode={view.mode} voice={view.voice} />
      {/* What it is doing there: hearing you, or not. */}
      <svg className="live-mark-mic" viewBox="0 0 20 20" aria-hidden="true"><rect x="7.5" y="3.5" width="5" height="8.5" rx="2.5" /><path d="M5 10a5 5 0 0 0 10 0M10 15v2" />{view.muted ? <path d="M4 4l12 12" /> : null}</svg>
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
export function LiveBar({ activity, speaking, control, countdown, ask = null, plan = null, onOpenItem, silent = false, onVoice, onOpen, onStop, onTakeOver, onHandBack, inApp = true }: Props) {
  const live = useLive();
  const inFront = useInFront();
  const borrow = useBorrow();
  const watching = useWatching();
  // A borrow shows the bar even with Live off: Mobius always says before it uses your mouse or keyboard.
  const view = live.status === 'off' && !borrow ? null : liveBarView(live, { activity, speaking, control, countdown, canTakeOver: !!onTakeOver, canHandBack: !!onHandBack, borrow, ask: ask?.view ?? null, plan: plan?.view ?? null, silent, watching });
  const [rest, wake] = useRest(!!view && quietBar(view));
  const act = (action: LiveBarAction, asked?: number, pick?: number) => {
    if (action === 'wake') { wake(); return; }
    // An answer counts only for the ask it was pressed on: one drawn a moment ago never answers a newer one.
    if (action === 'askAllow' || action === 'askAlways' || action === 'askDecline') {
      if (ask?.answer && view?.ask && asked === ask.view.id) ask.answer(action !== 'askDecline', action === 'askAlways' ? 'always' : 'once');
      return;
    }
    if (action === 'askChoose') {
      if (view?.ask && asked === ask?.view.id && pick !== undefined) ask?.choose?.(pick);
      return;
    }
    if (action === 'using') { if (plan?.using) onOpenItem?.(plan.using); }
    else if (action === 'open') onOpen();
    else if (action === 'stop') onStop();
    else if (action === 'takeOver') onTakeOver?.();
    else if (action === 'handBack') onHandBack?.();
    else if (action === 'end') endLive();
    else if (action === 'mute') toggleLiveMute();
    else if (action === 'watchDone') endWatching();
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
    return bar.onAct((action, asked, pick) => acts.current(action, asked, pick));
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
  const above = useStandsAbove(!!view && inApp);
  if (!view || !inApp) return null;
  return <LiveBarFace view={view} act={act} above={above} />;
}
