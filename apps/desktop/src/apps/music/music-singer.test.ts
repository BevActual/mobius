import { describe, expect, it } from 'vitest';
import type { MyVoice } from '@mobius/shared';
import { parseSong, writeSong, type Song, type Sung } from './song-format';
import { freeName, shortName } from '../../settings/my-voices';
import { addSungTrack } from './studio-sing';
import { BANDS, drawOver, goings, mixPrints, printOf, putSung, reachOf, reachWords, singerCards, singerOf, stretchTo, sungClip, sungView, timeOfWords, wholeWord } from './studio-singer';

const notes: Sung['notes'] = [
  { start: 0, length: 0.5, pitch: 60, word: 'who' }, { start: 0.5, length: 0.5, pitch: 62 },
  { start: 1, length: 0.4, pitch: 64, word: 'says' }, { start: 2, length: 1, pitch: 65, word: 'pretty' },
];
const sung: Sung = { file: 'a.wav', name: 'Zoe', voice: 'nano:zoe', tune: {}, seed: 42, notes };
const mine: MyVoice[] = [
  { name: 'Harbor', voice: 'nano:mine-0a1b', tune: {}, speed: 1 },
  { name: 'Dusk', voice: 'nano:zoe', tune: { blend: { with: 'victor', amount: 0.5 } }, speed: 1 },
];

/** A song with a MIDI clip and the part sung from it under it. */
function sungSong(): { song: Song; track: string } {
  const got = parseSong(JSON.stringify({ tempo: 120, tracks: [{ id: 't1', name: 'Lead', instrument: 'piano', clips: [{ id: 'c1', start: 0, length: 4, name: 'Hook', notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }] }] }] }));
  if ('error' in got) throw new Error(got.error);
  const { song } = got;
  const { file, ...rest } = sung;
  return { song, track: addSungTrack(song, song.tracks[0]!.id, 'c1', file, 'Hook (Zoe)', rest)! };
}

describe('the row of singers', () => {
  it('has the ones made here first, each singer once, and finds who sang a take by voice and voice box', () => {
    const cards = singerCards(mine);
    expect(cards.slice(0, 3).map((c) => c.name)).toEqual(['Dusk', 'Harbor', 'Zoe']);
    expect(cards.at(-1)!.voice).toBeUndefined();
    expect(new Set(cards.map((c) => c.id)).size).toBe(cards.length);
    expect(singerOf(cards, sung)!.name).toBe('Zoe');
    expect(singerOf(cards, { name: 'Dusk', voice: 'nano:zoe', tune: { blend: { with: 'victor', amount: 0.5 } } })!.name).toBe('Dusk');
    expect(singerOf(cards, { name: 'Example' })!.name).toBe('Example');
    expect(singerOf(cards, { name: 'Gone', voice: 'nano:mine-ffff', tune: {} })).toBeNull();
  });

  it('draws a blend between its two voices, and moves where it sings best with its pitch', () => {
    const low = { bands: '0'.repeat(BANDS), at: 45 }, high = { bands: 'z'.repeat(BANDS), at: 57 };
    expect(mixPrints(low, high, 0)).toEqual(low);
    expect(mixPrints(low, high, 1)).toEqual(high);
    expect(mixPrints(low, high, 0.5).at).toBe(51);
    expect(reachOf({ print: low })).toEqual({ from: 42, to: 60 });
    expect(reachOf({ print: low, tune: { pitch: 2 } })).toEqual({ from: 44, to: 62 });
    expect(reachWords({ from: 42, to: 60 })).toMatch(/^Sings best from F♯\d to C\d$/);
    expect(reachOf({})).toBeNull();
  });

  it('measures a voice’s note from its sound, and nothing from silence', () => {
    const rate = 24_000;
    const buzz = Float32Array.from({ length: rate }, (_, i) => [1, 2, 3, 4, 5].reduce((s, h) => s + Math.sin((2 * Math.PI * 220 * h * i) / rate) / h, 0) * 0.2);
    const print = printOf(buzz, rate)!;
    expect(print.at).toBeCloseTo(57, 0);
    expect(print.bands).toMatch(/^[0-9a-z]{48}$/);
    expect(printOf(new Float32Array(rate), rate)).toBeNull();
  });

  it('names a voice made here so that no two share a name', () => {
    expect(shortName('   ')).toBe('My voice');
    expect(freeName(mine, 'Harbor')).toBe('Harbor 2');
    expect(freeName(mine, 'New')).toBe('New');
  });
});

describe('the words of a take', () => {
  it('takes a note to its whole word, held notes and all, and says when it sounds', () => {
    expect(wholeWord(notes, 1)).toEqual({ from: 0, to: 1 });
    expect(wholeWord(notes, 2)).toEqual({ from: 2, to: 2 });
    expect(wholeWord(notes.map(({ word: _w, ...n }) => n), 1)).toEqual({ from: 1, to: 1 });
    expect(stretchTo({ from: 2, to: 2 }, { from: 0, to: 1 })).toEqual({ from: 0, to: 2 });
    // A gap after a word is its breath, up to just before the next one.
    expect(timeOfWords(notes, { from: 2, to: 2 })).toEqual({ from: 1, to: 1.88 });
    expect(timeOfWords(notes, { from: 0, to: 1 })).toEqual({ from: 0, to: 1 });
    expect(timeOfWords(notes, { from: 3, to: 3 })).toEqual({ from: 2, to: 3.25 });
  });

  it('shows the notes where they were sung, at least an octave tall', () => {
    const view = sungView({ notes, octaves: -1 });
    expect(view.notes[0]!.pitch).toBe(48);
    expect(view.range.lo).toBeLessThan(48);
    expect(view.range.hi - view.range.lo).toBeGreaterThanOrEqual(13);
    expect(view.seconds).toBeCloseTo(3.15);
  });

  it('puts a new stroke in place of the old line under it', () => {
    const line = [{ at: 0, pitch: 60 }, { at: 0.5, pitch: 60 }, { at: 1, pitch: 60 }];
    expect(drawOver(line, [{ at: 0.7, pitch: 64 }, { at: 0.4, pitch: 62 }])).toEqual([{ at: 0, pitch: 60 }, { at: 0.4, pitch: 62 }, { at: 0.7, pitch: 64 }, { at: 1, pitch: 60 }]);
    expect(drawOver(line, [])).toEqual(line);
  });
});

describe('a sung clip in the song', () => {
  it('is kept in the song’s file, until the clip is given another sound', () => {
    const { song, track } = sungSong();
    const read = (s: Song) => { const got = parseSong(writeSong(s)); if ('error' in got) throw new Error(got.error); return got.song.tracks.find((t) => t.id === track)!.clips; };
    expect(sungClip(read(song))!.sung).toMatchObject(sung);
    const clip = song.tracks.find((t) => t.id === track)!.clips[0]!;
    clip.audio = { file: 'other.wav' };
    expect(sungClip([clip])).toBeNull();
    expect(read(song)[0]!.sung).toBeUndefined();
  });

  it('takes a new take, and the new singer’s name with it', () => {
    const { song, track } = sungSong();
    const id = song.tracks.find((t) => t.id === track)!.clips[0]!.id;
    putSung(song, track, id, { ...sung, file: 'b.wav', name: 'Cash $& Co', octaves: -1 });
    const now = song.tracks.find((t) => t.id === track)!;
    expect(now.name).toBe('Hook (Cash $& Co, an octave lower)');
    expect(now.clips[0]).toMatchObject({ audio: { file: 'b.wav' }, sung: { file: 'b.wav' } });
  });
});

describe('singing again', () => {
  const zoe = singerCards([]).find((c) => c.name === 'Zoe')!;
  const victor = singerCards([]).find((c) => c.name === 'Victor')!;

  it('always starts each try of the words from the first take, and keeps every try', async () => {
    const asked: Parameters<Parameters<typeof goings>[0] extends () => infer S ? NonNullable<S> : never>[1][] = [];
    const store = goings(() => async (_path, ask) => { asked.push(ask); return { ok: true, file: `try${asked.length}.wav` }; });
    await store.words('k', 's', sung, { from: 2, to: 2 }, 'Hook');
    await store.words('k', 's', { ...sung, file: 'try1.wav' }, { from: 2, to: 2 }, 'Hook', [{ at: 1, pitch: 66 }]);
    expect(asked.map((a) => a.again)).toEqual([{ file: 'a.wav', from: 1, to: 1.88 }, { file: 'a.wav', from: 1, to: 1.88, line: [{ at: 1, pitch: 66 }] }]);
    expect(asked[0]!.seed).not.toBe(asked[1]!.seed);
    expect(store.get('k')).toMatchObject({ chosen: 2, tries: [{ file: 'a.wav' }, { file: 'try1.wav' }, { file: 'try2.wav', drawn: true }] });
  });

  it('gives the same singer another take, and another singer the same start', async () => {
    const seeds: (number | undefined)[] = [];
    const store = goings(() => async (_path, ask) => { seeds.push(ask.seed); return { ok: true, file: 'b.wav', octaves: -1 }; });
    await store.whole('k', 's', sung, zoe, 'Hook');
    await store.whole('k', 's', sung, victor, 'Hook');
    expect(seeds[0]).not.toBe(42);
    expect(seeds[1]).toBe(42);
    expect(store.get('k').arrived).toMatchObject({ file: 'b.wav', name: 'Victor', voice: 'nano:victor', octaves: -1 });
  });

  it('says what went wrong and leaves the take alone', async () => {
    const store = goings(() => async () => { throw new Error('No room left.'); });
    await store.whole('k', 's', sung, zoe, 'Hook');
    expect(store.get('k').problem).toBe('No room left.');
    expect(store.get('k').working).toBeUndefined();
    expect(store.get('k').arrived).toBeUndefined();
  });
});
