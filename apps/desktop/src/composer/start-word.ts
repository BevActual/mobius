/**
 * The start word (docs/design/mobius-live.md): an option, off unless chosen, that starts Mobius Live when you say
 * "Hey Mobius". While it is on and Live is off, short stretches of speech are written down on this computer only, and
 * one that begins with the word starts Live, with anything said after the word as the first thing heard.
 */
import type { ListenWith } from '@mobius/shared';

/** Listening that never leaves this computer: Mobius's own on-device voice, or a server the person runs here. */
const ON_THIS_COMPUTER: readonly ListenWith[] = ['device', 'local'];

/**
 * Whether the start word can listen: only with listening on this computer, and a fallback that stays here too, so what
 * is said near the computer while Live is off is never sent anywhere.
 */
export function startWordCanListen(listenWith: ListenWith, fallback: ListenWith): boolean {
  return ON_THIS_COMPUTER.includes(listenWith) && (fallback === 'off' || ON_THIS_COMPUTER.includes(fallback));
}

/** The longest stretch looked at: the word and a short ask after it. Longer talk is someone else's, left unheard. */
export const LONGEST_START_MS = 4500;
/** Shorter than this is a cough or a click. */
export const SHORTEST_START_MS = 350;

// "Mobius" as listening models write it: Mobius, Möbius, Mobias, Mobeus, Moebius.
const WORD = /^\W*(?:(?:hey|hi|ok|okay|hello)\W+)?m(?:o|ö|oe)b(?:i|e|y)?[aeiou]?s\b\W*/i;

/** What was said, if it starts with the start word: the words after it (perhaps none). Null if it doesn't. */
export function afterStartWord(text: string): string | null {
  const match = WORD.exec(text.trim());
  return match ? text.trim().slice(match[0].length).trim() : null;
}
