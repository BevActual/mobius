import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { PreferencesSettings } from '@mobius/shared';
import { BRIEF_HOUR, dayOf } from './brief';
import { changeForesight, foresightState, LOOK_NOW_EVENT } from './foresight';

/** New mail is looked at at most this often, so a busy morning is one look and not twenty. */
export const MAIL_EVERY_MS = 15 * 60_000;
const CHECK_EVERY_MS = 10 * 60_000, AGAIN_AFTER_MS = 60 * 60_000;

/** Whether to look now: the first time each morning, soon after new mail, and an hour after a look that could not ask. */
export function lookDue(now: Date, last: { at: number; problem?: string } | null, mail: boolean): boolean {
  if (now.getHours() < BRIEF_HOUR) return false;
  if (!last || dayOf(new Date(last.at)) !== dayOf(now)) return true;
  const since = now.getTime() - last.at;
  return last.problem ? since >= AGAIN_AFTER_MS : mail && since >= MAIL_EVERY_MS;
}

// ---- Whether it is looking now, for Settings and Home.
let looking = false;
const listeners = new Set<() => void>();
const setLooking = (on: boolean) => { looking = on; for (const l of listeners) l(); };
export const useLooking = (): boolean => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => looking, () => looking);

/**
 * Looks while Mobius is open and Foresight is on (docs/design/foresight.md). In the main window alone, so two windows
 * never ask twice. What it looks with is loaded when it first looks.
 */
export function useForesight(preferences: PreferencesSettings, active: boolean): void {
  const p = useRef(preferences);
  p.current = preferences;
  const on = active && preferences.foresight === 'on';
  useEffect(() => {
    if (!on) return undefined;
    let mail = false, off = false;
    const go = async () => {
      if (looking) return;
      setLooking(true);
      mail = false;
      try {
        const { look, withLook } = await import('./foresight-work');
        const options = { looks: p.current.foresightLooks, most: p.current.foresightMost, now: new Date() };
        const found = await look(window.mobius, foresightState(), options);
        // No room for more yet: the mail that came is still to look at.
        if (!found.last) mail = true;
        // Turned off meanwhile: what it was getting ready is let go.
        if (!off) changeForesight((s) => withLook(s, found, options));
      } catch {
        changeForesight((s) => ({ ...s, last: { at: Date.now(), emails: 0, events: 0, payments: 0, messages: 0, ready: 0, usd: null, problem: 'Something went wrong while it looked.' } }));
      } finally { setLooking(false); }
    };
    const check = () => { if (lookDue(new Date(), foresightState().last, mail)) void go(); };
    const now = () => void go();
    // Turned on just now, or never looked: at once, whatever the hour.
    if (foresightState().last === null) now(); else check();
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    const stop = window.mobius.mail?.onChanged(() => { mail = true; check(); });
    window.addEventListener(LOOK_NOW_EVENT, now);
    return () => { off = true; window.clearInterval(timer); stop?.(); window.removeEventListener(LOOK_NOW_EVENT, now); };
  }, [on]);
}
