/**
 * Where a time in someone's words happens ("meet at the cafe on Wednesday at 10. The address is 418 Alder Street"),
 * found on this computer without asking Mobius. An address further off (a signature's) is not taken for the meeting's.
 */
const WORD = "[A-Z0-9][\\w'’-]*(?:\\.(?=\\s+[A-Z][\\w'’-]*\\s+[A-Z]))?";
const KIND = '(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Drive|Dr|Boulevard|Blvd|Way|Court|Ct|Place|Pl|Square|Sq|Terrace|Highway|Hwy|Parkway|Pkwy|Quay|Close|Crescent)';
/** A street with its number, then what follows on the same line: a suite, the city, the state and code. */
const STREET = new RegExp(`(?<![\\w$€£#.-])\\d{1,5}[A-Za-z]?\\s+(?:${WORD}\\s+){1,4}?${KIND}\\b\\.?(?:\\s+(?:N|S|E|W|NE|NW|SE|SW)\\b)?(?:,\\s*(?:(?:Suite|Ste|Floor|Fl|Unit|Room|Apt)\\.?\\s*#?\\w+|${WORD}(?:\\s+${WORD}){0,3}))*`, 'g');
/** A line that names it: "Where: Room 4", "Location - the studio". */
const LABELLED = /^[ \t]*(?:where|location|place|venue|address)[ \t]*(?::|[ \t][-–—][ \t])[ \t]*(\S[^\n]{1,118})$/gim;
/** "meet at the cafe", "lunch at Moretti's": what comes after a word for meeting, up to where the sentence turns. */
const MEET_AT = /\b(?:meet(?:ing)?(?:\s+(?:up|me|us|you))?|lunch|dinner|breakfast|coffee|drinks|come by|see you)\s+at\s+((?:(?:the|our|your|my)\s+)?[A-Za-z][\w'’&-]*(?:\s+(?!(?:on|at|this|next|for|to|from|by|and|or|if|when|so|then|around|before|after|tomorrow|today|tonight)\b)[A-Za-z][\w'’&-]*){0,3})/gi;
const NOT_A_PLACE = /^(?:(?:the|your|our|my)\s+)?(?:latest|earliest|end|start|beginning|same|usual|time|moment|least|most|once|noon|midday|midnight|convenience|some|any|a|an|all|around|about)\b/i;
const NOT_YET = /^(?:tb[acd]|to be (?:confirmed|decided|announced)|n\/a|none|-)\b/i;

const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/[\s.,;:!?]+$/, '').trim();

/** The place of the time whose words stand at `from` to `to` in `text`; empty when none is said. */
export function placeFor(text: string, from: number, to: number): string {
  // The paragraph the time is in, and the ones beside it for a line that says "Where:".
  const start = text.lastIndexOf('\n\n', from) + 1;
  const stop = text.indexOf('\n\n', to);
  const near = text.slice(start, stop < 0 ? undefined : stop);
  const clear = text.split(/^.*\bwrote:\s*$/m)[0]!.replace(/^>.*$/gm, '');
  for (const hit of clear.matchAll(LABELLED)) if (!NOT_YET.test(hit[1]!)) return tidy(hit[1]!);
  // A line of plain mail is cut anywhere: read as one line.
  const line = near.replace(/\s*\n\s*/g, ' ');
  const streets = [...line.matchAll(STREET)];
  if (streets.length === 1) return tidy(streets[0]![0]);
  // Said further down, but as the address: "Our address is 418 Alder Street".
  const told = [...clear.replace(/\s*\n\s*/g, ' ').matchAll(new RegExp(`\\baddress\\s+(?:is|will be)\\s*:?\\s*(${STREET.source})`, 'g'))];
  if (streets.length === 0 && told.length === 1) return tidy(told[0]![1]!);
  if (streets.length > 1) return '';
  const said = [...line.matchAll(MEET_AT)].map((m) => tidy(m[1]!)).filter((p) => !NOT_A_PLACE.test(p));
  return said.length === 1 ? said[0]!.replace(/^[a-z]/, (c) => c.toUpperCase()) : '';
}

/** What kind of meeting the sentence around a time says it is, for an event whose email is about something else. */
export function meetingSaid(text: string, from: number, to: number): string | null {
  const before = text.slice(0, from), after = text.slice(to);
  const start = Math.max(...['. ', '? ', '! ', '\n\n'].map((s) => before.lastIndexOf(s) + 1));
  const end = after.search(/[.?!](?:\s|$)|\n\n/);
  const sentence = before.slice(start) + ' ' + (end < 0 ? after : after.slice(0, end));
  const m = /\b(lunch|dinner|breakfast|coffee|drinks|call|visit|meet|meeting)\b/i.exec(sentence);
  if (!m) return null;
  const word = m[1]!.toLowerCase();
  return word === 'meet' ? 'Meeting' : word[0]!.toUpperCase() + word.slice(1);
}
