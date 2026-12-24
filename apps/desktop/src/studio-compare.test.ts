import { describe, expect, it } from 'vitest';
import { parseSong, type Song } from './song-format';
import { asHeardNow, howLong, listenFrom, songChanges, stretchesOf, trackChange } from './studio-compare';

const note = (pitch: number, start: number, length = 1, velocity = 0.8) => ({ pitch, start, length, velocity });
function song(over: object = {}, track: object = {}): Song {
  const got = parseSong(JSON.stringify({
    version: 2, tempo: 120, key: 'A minor', bars: 8, locators: [{ beat: 0, name: 'Break' }, { beat: 16, name: 'Drop' }],
    tracks: [{ id: 't1', name: 'Bass', instrument: 'bass', volume: 0.5, pan: 0, color: 'blue', clips: [{ id: 'c1', start: 0, length: 32, notes: Array.from({ length: 32 }, (_, i) => note(36, i)) }], ...track }], ...over,
  }));
  if (!('song' in got)) throw new Error('not a song');
  return got.song;
}
const clip = (notes: object[]) => ({ clips: [{ id: 'c1', start: 0, length: 32, notes }] });
const all = Array.from({ length: 32 }, (_, i) => note(36, i));
const between = (a: Song, b: Song) => trackChange(a.tracks[0], b.tracks[0]!, 4, 32);

describe('what changed in a song, for Before and After', () => {
  it('says a silence and marks it to where the track comes back', () => {
    expect(between(song(), song({}, clip(all.filter((n) => n.start < 14 || n.start >= 16))))).toEqual({ id: 't1', words: 'Silent for half a bar', stretches: [{ from: 14, to: 16 }] });
  });
  it('says how a part’s notes changed', () => {
    const words = (notes: object[]) => between(song(), song({}, clip(notes))).words;
    expect(words(all.map((n) => (n.start < 16 ? n : { ...n, pitch: 24 })))).toBe('An octave lower');
    expect(words(all.map((n) => (n.start < 16 ? n : { ...n, pitch: 39 })))).toBe('3 semitones higher');
    expect(words(all.map((n) => (n.start < 16 ? n : { ...n, velocity: 1 })))).toBe('Played harder');
    expect(words(all.map((n) => (n.start < 16 ? n : { ...n, length: 0.5 })))).toBe('Shorter notes');
    expect(words([...all, note(48, 20)])).toBe('1 more note');
    expect(between(song(), song({}, clip(all.map((n) => (n.start < 16 ? n : { ...n, pitch: 24 }))))).stretches).toEqual([{ from: 16, to: 32 }]);
  });
  it('marks a louder track wherever it plays, and a moved line only where it moved', () => {
    const louder = between(song(), song({}, { volume: 0.63 }));
    expect(louder).toMatchObject({ words: '2 dB louder', stretches: [{ from: 0, to: 32 }] });
    const line = (v: number) => ({ auto: { volume: [{ beat: 0, value: 0.5 }, { beat: 8, value: 0.5 }, { beat: 12, value: v }, { beat: 16, value: 0.5 }, { beat: 30, value: 0.5 }] } });
    expect(between(song({}, line(0.6)), song({}, line(0.9)))).toMatchObject({ words: 'Volume moves differently', stretches: [{ from: 8, to: 16 }] });
  });
  it('marks a new track wherever it plays', () => {
    expect(trackChange(undefined, song().tracks[0]!, 4, 32)).toEqual({ id: 't1', words: 'New part', stretches: [{ from: 0, to: 32 }] });
  });
  it('keeps changes far apart as two stretches', () => {
    expect(stretchesOf([{ from: 0, to: 2 }, { from: 6.2, to: 7 }, { from: 40, to: 41.5 }], 4, 64)).toEqual([{ from: 0, to: 7 }, { from: 40, to: 42 }]);
  });
  it('listens from the bar before the change, by the section’s name where it ends one', () => {
    const at = (from: number) => listenFrom(song(), [{ id: 't1', words: '', stretches: [{ from, to: from + 4 }] }]);
    expect(at(16)).toEqual({ beat: 12, words: 'From the last bar of Break' });
    expect(at(10)).toEqual({ beat: 4, words: 'From bar 2' });
    expect(at(0)).toEqual({ beat: 0, words: 'From the start' });
    // A track made louder all through does not pull it to the start when the drop changed too.
    expect(listenFrom(song(), [{ id: 't2', words: '', stretches: [{ from: 0, to: 32 }] }, { id: 't1', words: '', stretches: [{ from: 16, to: 20 }] }]).beat).toBe(12);
  });
  it('says what changed that is on no track', () => {
    expect(songChanges(song(), song({ tempo: 124, bars: 12, tracks: [] }))).toEqual(['tempo 120 → 124', '4 bars longer', 'took out Bass']);
    expect(songChanges(song(), song())).toEqual([]);
  });
  it('is heard before the change with what is muted now', () => {
    expect(asHeardNow(song(), song({}, { muted: true })).tracks[0]!.muted).toBe(true);
  });
  it('says how long in words', () => {
    expect([1, 2, 4, 8, 3].map((b) => howLong(b, 4))).toEqual(['a beat', 'half a bar', 'a bar', '2 bars', '3 beats']);
  });
});
