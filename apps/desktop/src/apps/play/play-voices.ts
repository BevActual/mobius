/**
 * Who says their lines aloud, and the lines there are to say. Mobius's own voice says each of them once (`play.voice`), and
 * the sound is kept in the game under the name that the engine looks for (crates/mobius-play/world/src/voices.rs).
 */
import list from '../../../../../crates/mobius-play/world/voices.json' with { type: 'json' };
import { changeKind, everyDo, type Game, type Patch, type Texts } from './play-format';
import { meets } from './play-rules';

/** Whose voice it is, what it is made like, how much higher it is in half tones, and how quick. */
export interface Voice { of: string; like?: string; high?: number; pace?: number }
export const VOICES: readonly { id: string; name: string; about: string }[] = list.voices;
export const LIKE: readonly { id: string; name: string }[] = list.like;
/** The longest line that is said, in letters. */
const LONGEST = 300;

/** What one of a kind sounds like; null is nobody's voice, and what they say is only read. */
export const setVoice = (texts: Texts, kind: string, voice: Voice | null): Patch => changeKind(texts, kind, (k) => {
  if (!voice) { delete k.voice; return; }
  const { of, like, high = 0, pace = 1 } = voice;
  k.voice = { of, ...(like && { like }), ...(high && { high }), ...(pace !== 1 && { pace }) };
});

/** The file a line is kept in: another voice or other words have another. */
export function lineFile({ of, like = '', high = 0, pace = 1 }: Voice, words: string): string {
  const hundredths = (v: number) => Math.floor(v * 100 + 0.5), hex = (n: number) => n.toString(16).padStart(8, '0');
  let a = 0x811c9dc5, b = 0x1505;
  for (const c of new TextEncoder().encode(`${of}|${like}|${hundredths(high)}|${hundredths(pace)}|${words}`)) { a = Math.imul(a ^ c, 0x01000193) >>> 0; b = (Math.imul(b, 33) + c) >>> 0; }
  return `voices/${hex(a)}${hex(b)}.ogg`;
}

const SPEAK = /\bspeak\(\s*(?:(it|you)|'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)")\s*,\s*(?:'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)")\s*\)/g;
const plain = (written: string) => written.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
/** Everything that is written out for somebody to say, in all levels. What a script puts together while one plays is not known. */
export function linesOf(g: Game, texts: Texts): { kind: string; words: string }[] {
  const all: { kind: string; words: string }[] = [], seen = new Set<string>(), add = (kind: string | null, words: string) => {
    const key = `${kind} ${words}`;
    if (!kind || seen.has(key) || !words.trim() || words.length > LONGEST) return;
    seen.add(key); all.push({ kind, words });
  };
  for (const [kind, { mind }] of g.kinds) if (mind?.then === 'talks') for (const words of mind.says ?? []) add(kind, words);
  for (const rule of g.rules) {
    const who = (w: string) => (w === 'you' ? g.file.play : w === 'it' ? meets(rule) : w);
    for (const d of everyDo(rule.do)) {
      if (typeof d !== 'object') continue;
      if ('speaks' in d) add(who(d.speaks.who), d.speaks.words);
      if ('run' in d) for (const [, one, a, b, c, e] of (texts[`scripts/${d.run}.js`] ?? '').matchAll(SPEAK)) add(who(one ?? plain(a ?? b ?? '')), plain(c ?? e ?? ''));
    }
  }
  return all;
}
/** The lines that have a voice, each with the file its sound is in. */
export const aloud = (g: Game, texts: Texts): { words: string; voice: Voice; file: string }[] => linesOf(g, texts).flatMap(({ kind, words }) => { const voice = g.kinds.get(kind)?.voice; return voice ? [{ words, voice, file: lineFile(voice, words) }] : []; });
