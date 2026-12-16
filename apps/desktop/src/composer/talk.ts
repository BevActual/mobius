/**
 * Talk mode: Mobius keeps listening, and each stretch of speech followed by a pause becomes a message. This is the
 * part that decides, from how loud the microphone is moment to moment, when a stretch of speech has ended (cut it and
 * send it) and when nobody has spoken for long enough that listening stops by itself.
 */

/** Louder than this counts as speaking (the level is 0 to 1, as the dictation meter shows it). */
export const SPEAKING_LEVEL = 0.12;
/**
 * A pause this long after speech ends the stretch: it is turned into words and sent. Shorter than a breath between
 * sentences is long, so an answer starts soon after you stop; a longer thought still arrives, as two messages.
 */
export const PAUSE_MS = 650;
/** Sound from just before the level rose is kept too, so the first sound of a word isn't lost. */
export const PRE_ROLL_MS = 300;
/** Speech shorter than this in all (a cough, a click) is dropped rather than sent. */
export const MIN_SPEECH_MS = 250;
/** No speech for this long and listening stops by itself, so the microphone is never left on unawares. */
export const QUIET_MS = 60_000;
/** A stretch this long is cut even without a pause, so one long ramble still arrives in pieces. */
export const LONGEST_MS = 30_000;

export interface TalkState {
  /** When the current stretch of speech began, or null while waiting for someone to speak. */
  began: number | null;
  /** The last moment the level was above the speaking level. */
  lastLoud: number;
  /** How long, within the current stretch, the level was above it. */
  spoken: number;
  /** When the previous level was read. */
  at: number;
}

export type TalkAction = 'none' | 'cut' | 'drop' | 'end';

export const startTalk = (now: number): TalkState => ({ began: null, lastLoud: now, spoken: 0, at: now });

/** Read one level at `now`: what to do with the recording so far, and the state after. */
export function talkStep(state: TalkState, level: number, now: number): { state: TalkState; action: TalkAction } {
  const loud = level >= SPEAKING_LEVEL;
  const since = Math.max(0, now - state.at);
  if (state.began === null) {
    if (loud) return { state: { began: now, lastLoud: now, spoken: 0, at: now }, action: 'none' };
    if (now - state.lastLoud >= QUIET_MS) return { state: { ...state, at: now }, action: 'end' };
    return { state: { ...state, at: now }, action: 'none' };
  }
  const spoken = state.spoken + (loud ? since : 0);
  const lastLoud = loud ? now : state.lastLoud;
  if (now - lastLoud >= PAUSE_MS || now - state.began >= LONGEST_MS) {
    return { state: { began: null, lastLoud, spoken: 0, at: now }, action: spoken >= MIN_SPEECH_MS ? 'cut' : 'drop' };
  }
  return { state: { began: state.began, lastLoud, spoken, at: now }, action: 'none' };
}

/** What a stretch of speech sends: words typed in the box meanwhile go first, then what was said. */
export function talkMessage(typed: string, said: string): string {
  return [typed.trim(), said.trim()].filter((part) => part.length > 0).join(' ');
}
