/**
 * Reading replies aloud: which reply is being spoken, and what happens next. One reply at a time; starting another,
 * Esc, or a new message stops the one speaking. Kept apart from the audio so the rules can be tested.
 */
export type Speech =
  | { state: 'idle' }
  | { state: 'loading'; id: string }
  | { state: 'speaking'; id: string }
  | { state: 'failed'; id: string; error: string; setup: boolean };

export type SpeechEvent =
  | { kind: 'start'; id: string }
  | { kind: 'ready'; id: string }
  | { kind: 'ended'; id: string }
  | { kind: 'failed'; id: string; error: string; setup: boolean }
  | { kind: 'stop' };

export const SPEECH_IDLE: Speech = { state: 'idle' };

export function speechNext(s: Speech, e: SpeechEvent): Speech {
  switch (e.kind) {
    case 'start':
      return { state: 'loading', id: e.id };
    case 'stop':
      return SPEECH_IDLE;
    // Only the reply asked for last counts: a late answer for another one is ignored.
    case 'ready':
      return s.state === 'loading' && s.id === e.id ? { state: 'speaking', id: e.id } : s;
    case 'ended':
      return (s.state === 'speaking' || s.state === 'loading') && s.id === e.id ? SPEECH_IDLE : s;
    case 'failed':
      return s.state !== 'idle' && s.id === e.id ? { state: 'failed', id: e.id, error: e.error, setup: e.setup } : s;
  }
}

/** Whether this reply is the one speaking or coming. */
export const isSpeaking = (s: Speech, id: string): boolean => (s.state === 'speaking' || s.state === 'loading') && s.id === id;

/**
 * Whether a reply that just finished should be read aloud by itself: the choice is on, a turn has just ended, and the
 * last reply has words that were not read already.
 */
export function readAloudNow(readAloud: boolean, wasBusy: boolean, busy: boolean, lastReply: { id: string; text: string } | null, alreadyRead: string | null): boolean {
  return readAloud && wasBusy && !busy && lastReply !== null && lastReply.text.trim() !== '' && lastReply.id !== alreadyRead;
}

/** Markdown as it is heard: no heading marks, list bullets, emphasis, link addresses, code blocks or picture tags. */
export function spokenText(markdown: string): string {
  return markdown
    .replace(/^```[\s\S]*?^```/gm, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.*)$/gm, '$1.')
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/(\*\*|__|\*|_|~~|`)(?=\S)([^\n]*?\S)\1/g, '$2')
    .replace(/^[ \t]*(?:---+|\*\*\*+)[ \t]*$/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/^ +| +$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    // "Dr. Chen" is read "Doctor Chen", without the stop of a sentence's end.
    .replace(/\b(Dr|Mr|Mrs|Ms|Prof|St|Mt|Jr|vs)\.(?=\s)/g, (_, t: string) => TITLES[t]!)
    .trim();
}

const TITLES: Record<string, string> = { Dr: 'Doctor', Mr: 'Mister', Mrs: 'Missus', Ms: 'Miz', Prof: 'Professor', St: 'Saint', Mt: 'Mount', Jr: 'Junior', vs: 'versus' };

/**
 * A long text in parts to read one after another, so the first is heard soon: whole paragraphs, or sentences of a long
 * one, each at most `most` characters, the first at most `first` and each next at most a quarter longer (a sentence longer than that is cut at a space).
 */
export function speechParts(text: string, most = 500, first = most, phrase = false): string[] {
  const parts: string[] = [];
  let now = '';
  const add = (piece: string) => {
    const p = piece.trim();
    if (!p) return;
    // The first part can be shorter, so the first sound is heard sooner; each next one is at most a quarter longer than
    // the one before, so it is made (a little faster than it plays) while the one before is still heard.
    const max = Math.min(most, Math.round(first * 1.25 ** parts.length));
    if (now && now.length + 1 + p.length > max) { parts.push(now); now = ''; }
    if (p.length <= max) { now = now ? `${now} ${p}` : p; return; }
    let rest = p;
    while (rest.length > max) {
      const cut = rest.lastIndexOf(' ', max);
      const at = cut > max / 2 ? cut : max;
      parts.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    now = rest;
  };
  for (const paragraph of text.split(/\n\s*\n/)) {
    for (const sentence of paragraph.replace(/\s*\n\s*/g, ' ').split(/(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|St|Mt|Jr|vs)\.)(?<=[.!?…])\s+/)) add(sentence);
    // A paragraph (a list item, a heading) ends with a pause even when it has no full stop.
    if (now && !/[.!?…:;]$/.test(now)) now += '.';
  }
  if (now) parts.push(now);
  const said = parts.filter((p) => /\p{L}|\d/u.test(p));
  // `phrase`: the opening phrase alone first ("Sure, …", "On Tuesday, …"): it is made in a fraction of the time of a
  // whole sentence, so the voice starts sooner, and the rest is made while it plays.
  const head = said[0];
  if (!phrase || !head) return said;
  const [opening, rest] = splitPhrase(head, PHRASE_MIN);
  if (!rest) return said;
  // A long rest is split once more, so it is made in time while the opening plays, even on a slower computer.
  return [opening, ...splitPhrase(rest, PHRASE_REST_MIN).filter(Boolean), ...said.slice(1)];
}

/** `text` cut after its first phrase break between `min` and PHRASE_MOST, when it is longer than PHRASE_FROM. */
function splitPhrase(text: string, min: number): [string, string] {
  if (text.length <= PHRASE_FROM) return [text, ''];
  const at = /[,;:\u2014\u2013]\s/g;
  for (let m = at.exec(text); m; m = at.exec(text)) {
    if (m.index < min) continue;
    if (m.index > PHRASE_MOST) break;
    return [text.slice(0, m.index + 1).trim(), text.slice(m.index + 1).trim()];
  }
  return [text, ''];
}

/** A first part longer than this is said in two when it has a phrase break between these two places. */
const PHRASE_FROM = 40;
const PHRASE_MIN = 2;
const PHRASE_REST_MIN = 20;
const PHRASE_MOST = 70;

/**
 * How far into a reply that is still coming in (Markdown) can be read aloud now, starting at `from`: up to the end of
 * its last whole sentence or paragraph, never into a code block that hasn't closed. All of it once it is `done`.
 */
export function speakableUpTo(text: string, from: number, done: boolean): number {
  if (done) return text.length;
  let limit = text.length;
  const fences = [...text.matchAll(/^```/gm)];
  if (fences.length % 2 === 1) limit = fences[fences.length - 1]!.index;
  let end = from;
  const ends = /(?<!\b(?:Dr|Mr|Mrs|Ms|Prof|St|Mt|Jr|vs|e\.g|i\.e))[.!?…](?=["')\]]*\s)|\n\s*\n/g;
  ends.lastIndex = from;
  for (let m = ends.exec(text); m && m.index < limit; m = ends.exec(text)) end = m.index + m[0].length;
  return Math.max(from, end);
}
