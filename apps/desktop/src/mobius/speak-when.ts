import { useSyncExternalStore } from 'react';
import type { PreferencesSettings, SpeakReplies } from '@mobius/shared';

/**
 * When Mobius speaks its replies aloud (docs/guide/voice.md, "When Mobius speaks"). One choice, changed from the
 * speaker in the message box, the Live bar, Settings or by asking ("be quiet", "talk to me"): automatic, always, never.
 */

/** What is going on around a reply. */
export interface SpeakMoment {
  /** The message it answers was spoken (dictated), not typed. */
  spoke: boolean;
  /** Mobius Live is on: you are talking with it now. */
  live: boolean;
  /** A meeting is being recorded: a voice would be in the recording, and heard by everyone there. */
  recording: boolean;
  /** Inside the quiet hours chosen in Settings, Notifications. */
  quietHours: boolean;
}

/**
 * Whether to speak. Always and never are the person's word and nothing overrides them. Automatic answers the way it was
 * asked: aloud when you spoke, in writing when you typed. It never talks over a meeting being recorded, and in quiet
 * hours only while Live is on, where you are talking aloud yourself.
 */
export function speakNow(choice: SpeakReplies, moment: SpeakMoment): boolean {
  if (choice !== 'auto') return choice === 'always';
  if (moment.recording) return false;
  if (moment.live) return true;
  return moment.spoke && !moment.quietHours;
}

const minutes = (clock: string): number | null => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Whether `now` is in the quiet hours, as notifications count them (mobius-host notify.rs in_quiet_hours). */
export function inQuietHours(preferences: Pick<PreferencesSettings, 'quietFrom' | 'quietTo'>, now = new Date()): boolean {
  const from = minutes(preferences.quietFrom);
  const to = minutes(preferences.quietTo);
  if (from === null || to === null || from === to) return false;
  const at = now.getHours() * 60 + now.getMinutes();
  return from < to ? at >= from && at < to : at >= from || at < to;
}

const LEADS = /^(?:(?:hey |ok |okay |hi )?mobius |please |can you |could you |now )+/;
const HUSH = /^(?:be quiet|stay quiet|keep quiet|be silent|stop talking|stop speaking|don t talk|don t speak|stop reading (?:replies )?(?:aloud|out loud)|turn (?:your |the )?voice off|turn off (?:your |the )?voice|voice off)$/;
const TALK = /^(?:talk to me|speak to me|start talking|start speaking|you can talk|you can speak|speak up|talk out loud|speak out loud|speak aloud|read (?:your )?replies (?:aloud|out loud)|turn (?:your |the )?voice on|turn on (?:your |the )?voice|voice on)$/;

/**
 * A message that only turns the voice on or off, or null when it is for the model. Said aloud, "talk to me" goes back to
 * automatic, which speaks whenever you do; typed, it means speak even though I type.
 */
export function speakWords(text: string, spoken: boolean): SpeakReplies | null {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ').replace(LEADS, '').replace(/ (?:please|now|again|mobius)$/, '');
  if (HUSH.test(words)) return 'never';
  if (TALK.test(words)) return spoken ? 'auto' : 'always';
  return null;
}

/** What Mobius says it did, with the way back. */
export const speakWordsDone = (choice: SpeakReplies): string =>
  choice === 'never' ? 'Mobius is quiet now. Say or type “talk to me” to hear it again.'
  : choice === 'always' ? 'Mobius speaks every reply now. Say or type “be quiet” to stop.'
  : 'Mobius speaks when you speak. Say or type “be quiet” to stop.';

// Whether a meeting is being recorded anywhere in this window (useMeeting.ts says so).
let meetings = 0;
const listeners = new Set<() => void>();
/** A meeting started being recorded; call what it returns when it ends. */
export function meetingRecording(): () => void {
  meetings += 1;
  listeners.forEach((l) => l());
  let over = false;
  return () => { if (over) return; over = true; meetings -= 1; listeners.forEach((l) => l()); };
}
const recordingNow = () => meetings > 0;
export const useMeetingRecording = (): boolean =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, recordingNow, recordingNow);
