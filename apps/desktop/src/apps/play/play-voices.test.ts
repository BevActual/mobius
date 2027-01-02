import { expect, it } from 'vitest';
import { apply, readGame, type Game } from './play-format';
import { VOICES, aloud, lineFile, linesOf, setVoice } from './play-voices';

const TEXTS = {
  'game.json': '{"version":1,"name":"G","play":"me","start":[0,0,0]}',
  'kinds/me.json': '{"version":1,"name":"Me","voice":{"of":"zoe"}}',
  'kinds/potter.json': '{"version":1,"name":"Potter","mind":{"then":"talks","says":["Hello","Come in"]},"voice":{"of":"walter"}}',
  'kinds/cat.json': '{"version":1,"name":"Cat","mind":{"then":"flees","says":["Never"]}}',
  'squares/0_0.json': '{"version":1,"things":[{"id":"p","kind":"potter","at":[1,0,0]}]}',
  'rules.json': JSON.stringify({ version: 1, rules: [
    { when: { touches: { what: 'potter' } }, do: [{ speaks: { who: 'it', words: 'Hello' } }, { choose: { if: { chance: 0.5 }, yes: [{ speaks: { who: 'you', words: 'Oh' } }] } }, { run: 'more' }] },
    { when: { every: 9 }, do: [{ speaks: { who: 'cat', words: 'Meow' } }] }] }),
  'scripts/more.js': "speak(it, 'It\\'s warm');\nspeak( 'potter' , \"Mind the kiln\" ); speak(you, 'I have ' + count('keys')); say('No');",
};
const game = (texts: Record<string, string> = TEXTS): Game => { const g = readGame(texts); if ('problem' in g) throw new Error(g.problem); return g; };

it('finds all that is written out to be said, once, and who says it', () => {
  expect(linesOf(game(), TEXTS).map((l) => `${l.kind}: ${l.words}`)).toEqual(['potter: Hello', 'potter: Come in', 'me: Oh', "potter: It's warm", 'potter: Mind the kiln', 'cat: Meow']);
  // A cat without a voice is only read.
  expect(aloud(game(), TEXTS).map((l) => l.words)).toEqual(['Hello', 'Come in', 'Oh', "It's warm", 'Mind the kiln']);
});
it('names a sound as the engine does (world/src/voices.rs), and a change gives it another', () => {
  expect(lineFile({ of: 'walter' }, 'Hello there, it’s late')).toBe('voices/f272c708505c866e.ogg');
  expect(lineFile({ of: 'walter', like: 'giant', high: -1.5, pace: 0.85 }, 'Hello there, it’s late')).toBe('voices/a65664b8cec89230.ogg');
  const other = apply(TEXTS, setVoice(TEXTS, 'potter', { of: 'walter', high: 2, pace: 1 })) as Record<string, string>;
  expect(JSON.parse(other['kinds/potter.json']!).voice).toEqual({ of: 'walter', high: 2 });
  expect(aloud(game(other), other)[0]!.file).not.toBe(aloud(game(), TEXTS)[0]!.file);
  const none = apply(TEXTS, setVoice(TEXTS, 'potter', null)) as Record<string, string>;
  expect(JSON.parse(none['kinds/potter.json']!).voice).toBeUndefined();
  expect(new Set(VOICES.map((v) => v.id)).size).toBe(VOICES.length);
});
