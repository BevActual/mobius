import { describe, expect, it, vi } from 'vitest';
import type { Cut } from '../../common/media/cut-format';
import { filmLines, hearPhrases, paragraphs, putBack, readWords, stretchOf, takeOutLines, toHear, withHeard, writeWords, type ClipWords, type Line } from './film-words';

const shot = (id: string, clip: string, from: number, to: number, more = {}) => ({ id, clip, in: from, out: to, title: '', ...more });
const film = (shots: Cut['shots'], more: Partial<Cut> = {}): Cut => ({ version: 1, shots, ...more });
const WORDS: ClipWords = { 'talk.mp4': { heard: [[0, 12]], phrases: [{ from: 1, to: 3, text: 'One.' }, { from: 3.5, to: 5, text: 'Two.' }, { from: 5.5, to: 7, text: 'Three.' }, { from: 10, to: 11, text: 'Four.' }] } };
const TALK = film([shot('s1', 'talk.mp4', 0, 12, { fadeIn: 1, fadeOut: 2 })]);
const read = (lines: Line[]) => lines.map((l) => (l.out ? `(${l.phrase.text})` : l.phrase.text)).join(' ');
const take = (cut: Cut, ...texts: string[]) => takeOutLines(cut, WORDS, filmLines(cut, WORDS).filter((l) => texts.includes(l.phrase.text)))!.cut;
const back = (cut: Cut, ...texts: string[]) => putBack(cut, WORDS, filmLines(cut, WORDS).filter((l) => texts.includes(l.phrase.text)));
const ends = (cut: Cut) => cut.shots.map((s) => [s.in, s.out]);

describe('the film as its words', () => {
  it('has each phrase when it is heard, through speed, order and cards', () => {
    const cut = film([shot('b', 'talk.mp4', 5, 9, { speed: 2 }), { ...shot('c', '', 0, 3), card: '#000000' }, shot('a', 'talk.mp4', 0, 4)]);
    expect(filmLines(cut, WORDS).filter((l) => !l.out).map((l) => [l.phrase.text, l.shot, l.at, l.end])).toEqual([['Three.', 'b', 0.25, 1], ['One.', 'a', 6, 8]]);
  });
  it('leaves out a shot with its sound off, and one of a clip nobody listened to', () => {
    expect(filmLines(film([shot('a', 'talk.mp4', 0, 12, { volume: 0 }), shot('b', 'sea.mp4', 0, 5)]), WORDS)).toEqual([]);
  });
  it('is a new paragraph after a long quiet, and where another clip speaks', () => {
    expect(paragraphs(filmLines(TALK, WORDS)).map(read)).toEqual(['One. Two. Three.', 'Four.']);
  });
  it('names a phrase the same however the film is cut, and each time it is heard', () => {
    const keys = filmLines(TALK, WORDS).map((l) => l.key);
    expect(filmLines(take(TALK, 'Two.'), WORDS).map((l) => l.key)).toEqual(keys);
    const twice = filmLines(film([shot('a', 'talk.mp4', 0, 4), shot('b', 'talk.mp4', 0, 4)]), WORDS).filter((l) => !l.out).map((l) => l.key);
    expect(new Set(twice).size).toBe(2);
  });
});

describe('taking a phrase out', () => {
  it('takes the short pause after it too, never a long quiet', () => {
    const [one, , three] = WORDS['talk.mp4']!.phrases;
    expect(stretchOf(WORDS, 'talk.mp4', one!)).toEqual([1, 3.5]);
    expect(stretchOf(WORDS, 'talk.mp4', three!)).toEqual([5.5, 7]);
  });
  it('closes the film up and keeps the words, crossed out, where they were', () => {
    const cut = take(TALK, 'Two.');
    expect(ends(cut)).toEqual([[0, 3.5], [5.5, 12]]);
    expect(cut.shots.map((s) => [s.fadeIn, s.fadeOut])).toEqual([[1, undefined], [undefined, 2]]);
    expect(read(filmLines(cut, WORDS))).toBe('One. (Two.) Three. Four.');
  });
  it('takes the captions said there with it, and the later ones along', () => {
    const cut = take({ ...TALK, captions: [{ id: 'c1', at: 1, end: 3, text: 'One.' }, { id: 'c2', at: 3.5, end: 5, text: 'Two.' }, { id: 'c3', at: 5.5, end: 7, text: 'Three.' }] }, 'Two.');
    expect(cut.captions?.map((c) => [c.text, c.at])).toEqual([['One.', 1], ['Three.', 3.5]]);
  });
  it('takes both halves where a shot was split inside it', () => {
    const cut = film([shot('a', 'talk.mp4', 0, 4), shot('b', 'talk.mp4', 4, 12)]);
    expect(ends(take(cut, 'Two.'))).toEqual([[0, 3.5], [5.5, 12]]);
  });
  it('can take every word of a shot but the quiet', () => {
    expect(ends(take(TALK, 'One.', 'Two.', 'Three.', 'Four.'))).toEqual([[0, 1], [7, 10], [11, 12]]);
  });
});

describe('putting one back', () => {
  it('makes the film what it was, one shot again, from anywhere in it', () => {
    for (const texts of [['One.'], ['Two.'], ['Four.'], ['Two.', 'Three.'], ['One.', 'Three.']]) expect(back(take(TALK, ...texts), ...texts), texts.join()).toEqual(TALK);
  });
  it('brings back only the one asked for', () => {
    const cut = back(take(TALK, 'Two.', 'Three.'), 'Three.');
    expect(read(filmLines(cut, WORDS))).toBe('One. (Two.) Three. Four.');
    expect(ends(cut)).toEqual([[0, 3.5], [5.5, 12]]);
  });
  it('comes back before the first words, with the fade it had, when a shot begins later', () => {
    const cut = film([shot('s1', 'talk.mp4', 3.5, 12, { fadeIn: 1, dissolve: 0.5 })]);
    const got = back(cut, 'One.');
    expect(ends(got)).toEqual([[1, 12]]);
    expect(got.shots[0]).toMatchObject({ fadeIn: 1, dissolve: 0.5 });
  });
  it('moves what comes after along, and writes its caption again when the film has them', () => {
    const cut = take({ ...TALK, sounds: [{ id: 'a1', clip: 'bell.wav', at: 6, in: 0, out: 1, volume: 1 }], captions: [{ id: 'c1', at: 1, end: 3, text: 'One.' }, { id: 'c2', at: 3.5, end: 5, text: 'Two.' }, { id: 'c3', at: 5.5, end: 7, text: 'Three.' }] }, 'Two.');
    expect(cut.sounds![0]!.at).toBe(4);
    const got = back(cut, 'Two.');
    expect(got.sounds![0]!.at).toBe(6);
    expect(got.captions!.map((c) => [c.text, c.at, c.end])).toEqual([['One.', 1, 3], ['Two.', 3.5, 5], ['Three.', 5.5, 7]]);
  });
  it('keeps a shot changed since as its own', () => {
    const cut = take(TALK, 'Two.');
    cut.shots[1] = { ...cut.shots[1]!, look: 'bw' };
    expect(ends(back(cut, 'Two.'))).toEqual([[0, 5.5], [5.5, 12]]);
  });
});

describe('what is listened to', () => {
  it('is only what the shots play and nobody has written down', () => {
    const cut = film([shot('a', 'talk.mp4', 0, 20), shot('b', 'sea.mp4', 2, 4), shot('c', 'sea.mp4', 3, 6), shot('d', 'mute.mp4', 0, 5, { volume: 0 })]);
    expect(toHear(cut, WORDS)).toEqual([{ clip: 'talk.mp4', from: 12, to: 20 }, { clip: 'sea.mp4', from: 2, to: 6 }]);
    expect(toHear(cut, withHeard(withHeard(WORDS, { clip: 'talk.mp4', from: 12, to: 20 }, []), { clip: 'sea.mp4', from: 2, to: 6 }, []))).toEqual([]);
  });
  it('is written down a phrase at a time, and stopping keeps what was heard', async () => {
    const stop = new AbortController();
    const video = {
      spoken: vi.fn(async () => ({ ok: true as const, stretches: [[1, 2], [3, 4], [5, 6]] as [number, number][] })),
      writeDown: vi.fn(async (_p: string, _c: string, from: number) => { if (from === 3) stop.abort(); return from === 1 ? { ok: true as const, text: ' Hello  there. ' } : { ok: true as const, text: '[Music]' }; }),
      doneListening: vi.fn(async () => ({ ok: true as const })),
    };
    const heard = vi.fn();
    await expect(hearPhrases(video as never, 'P', [{ clip: 'a.mp4', from: 0, to: 9 }], heard, () => undefined, stop.signal)).rejects.toThrow();
    expect(video.spoken).toHaveBeenCalledWith('P', 'a.mp4', 0, 9, true);
    expect(heard.mock.calls).toEqual([[{ clip: 'a.mp4', from: 0, to: 4 }, [{ from: 1, to: 2, text: 'Hello there.' }]]]);
    expect(video.writeDown).toHaveBeenCalledTimes(2);
    expect(video.doneListening).toHaveBeenCalledOnce();
  });
  it('is kept in a file and read back, whatever is in it', () => {
    expect(readWords(writeWords(WORDS))).toEqual(WORDS);
    expect(readWords(null)).toEqual({});
    expect(readWords('nonsense')).toEqual({});
    expect(readWords('{"clips":{"a.mp4":{"phrases":[[2,1,"no"],[1,2,"yes"],[3,4,7],"x"]},"b.mp4":null}}')).toEqual({ 'a.mp4': { heard: [], phrases: [{ from: 1, to: 2, text: 'yes' }] }, 'b.mp4': { heard: [], phrases: [] } });
  });
});
