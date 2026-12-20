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

/**
 * After a pause this long, what was said so far is turned into words while the pause goes on (a peek): the words say
 * whether the thought sounds finished, and when nothing more is said they are what is sent, so the stretch is not
 * turned into words a second time after the pause ends.
 */
export const PEEK_MS = 300;
/** The pause that ends a stretch whose words end mid-thought ("and", "the", a comma): long enough to find the word. */
export const UNFINISHED_PAUSE_MS = 1500;
/** The pause that ends a stretch whose words sound finished: as soon as the peek is back. */
export const FINISHED_PAUSE_MS = PEEK_MS;

/** Words that a finished thought does not end on, so a pause after them is someone thinking of the next word. */
const CARRIES_ON = new Set(['and', 'but', 'or', 'so', 'because', 'then', 'the', 'a', 'an', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'from', 'into', 'about', 'my', 'your', 'our', 'their', 'his', 'her', 'its', 'this', 'that', 'these', 'those', 'is', 'are', 'was', 'were', 'be', 'um', 'uh', 'erm', 'like', 'if', 'when', 'which', 'who', 'where', 'what', 'than', 'as', 'by', 'can', 'could', 'should', 'would', 'will', 'please', 'also']);

/**
 * Whether words written down so far sound like a finished thought: `finished` when they end a sentence, `unfinished`
 * when they stop on a joining word, a comma or a trailing "...", and `unsure` otherwise (the usual pause decides).
 */
export function soundsFinished(text: string): 'finished' | 'unfinished' | 'unsure' {
  const t = text.trim();
  if (!t) return 'unsure';
  if (/(\.\.\.|…|[,;:\u2014\u2013-])$/.test(t)) return 'unfinished';
  const last = t.replace(/[.!?"')\]]+$/, '').split(/\s+/).pop()?.toLowerCase() ?? '';
  if (CARRIES_ON.has(last)) return 'unfinished';
  if (/[.!?]["')\]]*$/.test(t)) return 'finished';
  return 'unsure';
}

/** The pause that ends a stretch, from what a peek heard in it. */
export function pauseFor(text: string): number {
  const how = soundsFinished(text);
  return how === 'finished' ? FINISHED_PAUSE_MS : how === 'unfinished' ? UNFINISHED_PAUSE_MS : PAUSE_MS;
}

export interface TalkState {
  /** When the current stretch of speech began, or null while waiting for someone to speak. */
  began: number | null;
  /** The last moment the level was above the speaking level. */
  lastLoud: number;
  /** How long, within the current stretch, the level was above it. */
  spoken: number;
  /** When the previous level was read. */
  at: number;
  /** The pause that ends this stretch: PAUSE_MS until a peek says the thought sounds finished or not. */
  wait: number;
}

export type TalkAction = 'none' | 'cut' | 'drop' | 'end';

export const startTalk = (now: number): TalkState => ({ began: null, lastLoud: now, spoken: 0, at: now, wait: PAUSE_MS });

/**
 * Read one level at `now`: what to do with the recording so far, and the state after. While Mobius `working`, the
 * quiet that ends Talk is not counted: the person is waiting on Mobius, not gone, and the minute starts when it is done.
 */
export function talkStep(state: TalkState, level: number, now: number, working = false): { state: TalkState; action: TalkAction } {
  const loud = level >= SPEAKING_LEVEL;
  const since = Math.max(0, now - state.at);
  if (state.began === null) {
    if (loud) return { state: { began: now, lastLoud: now, spoken: 0, at: now, wait: PAUSE_MS }, action: 'none' };
    if (working) return { state: { ...state, lastLoud: now, at: now }, action: 'none' };
    if (now - state.lastLoud >= QUIET_MS) return { state: { ...state, at: now }, action: 'end' };
    return { state: { ...state, at: now }, action: 'none' };
  }
  const spoken = state.spoken + (loud ? since : 0);
  const lastLoud = loud ? now : state.lastLoud;
  // Speaking again: what a peek heard is out of date, so the usual pause holds until the next one.
  const wait = loud ? PAUSE_MS : state.wait;
  if (now - lastLoud >= wait || now - state.began >= LONGEST_MS) {
    return { state: { began: null, lastLoud, spoken: 0, at: now, wait: PAUSE_MS }, action: spoken >= MIN_SPEECH_MS ? 'cut' : 'drop' };
  }
  return { state: { began: state.began, lastLoud, spoken, at: now, wait }, action: 'none' };
}

/** What a stretch of speech sends: words typed in the box meanwhile go first, then what was said. */
export function talkMessage(typed: string, said: string): string {
  return [typed.trim(), said.trim()].filter((part) => part.length > 0).join(' ');
}
