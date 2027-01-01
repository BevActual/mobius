import type { MadeSong } from '@mobius/shared';
import { describe, expect, it } from 'vitest';
import { parseSong, writeSong, type Song } from './song-format';
import { byWords, isEmpty, madeWords, partAt, partSpanOf, putSong, putSungAgain, wordsOf } from './song-made';

const read = (text: string): Song => {
  const r = parseSong(text);
  if (!('song' in r)) throw new Error('not a song');
  return r.song;
};
const song = (more: object = {}): Song => read(JSON.stringify({ version: 2, tempo: 120, key: 'C major', bars: 8, tracks: [], ...more }));
const STEMS = (n: string): MadeSong['stems'] => [{ stem: 'vocals', file: `S/${n}/vocals.wav` }, { stem: 'drums', file: `S/${n}/drums.wav` }, { stem: 'bass', file: `S/${n}/bass.wav` }, { stem: 'other', file: `S/${n}/other.wav` }];
// 60 seconds at 60 bpm: a beat a second, a bar every four.
const MADE: MadeSong = {
  ok: true, file: 'Samples/Made/sea.wav', name: 'sea', seconds: 60, tempo: 60, key: 'G major', signature: [4, 4], downbeat: 0,
  sections: [{ name: 'Intro', words: '', from: 0 }, { name: 'Verse', words: 'I came down\nTwo waters met', from: 8.6 }, { name: 'Chorus', words: 'Hold me', from: 32.2 }],
  placed: true, stems: STEMS('sea'), splits: true, by: 'ACE-Step 1.5', with: 'device', cost: null, prompt: 'folk',
} as MadeSong;

describe('a made song', () => {
  it('gives an empty song its tempo, key, tracks, sections and words', () => {
    const s = song();
    const ids = putSong(s, MADE, 0);
    expect([s.tempo, s.key, s.bars, ids.length]).toEqual([60, 'G major', 15, 4]);
    expect(s.tracks.map((t) => t.name)).toEqual(['Voice', 'Drums', 'Bass', 'Guitar, keys']);
    expect(s.locators!.map((l) => [l.beat, l.name])).toEqual([[0, 'Intro'], [8, 'Verse'], [32, 'Chorus']]);
    // The voice starts with the first words, its clips named by their first line and running on from one another.
    expect(s.tracks[0]!.clips.map((c) => [c.start, c.length, c.name, c.audio!.offset])).toEqual([[8, 24, 'I came down', 8], [32, 28, 'Hold me', 32]]);
    expect(s.tracks[1]!.clips).toHaveLength(3);
    // It is kept in the file and read back.
    expect(read(writeSong(s)).sung).toEqual(s.sung);
  });
  it('joins a song with music in it from the next bar and leaves its tempo and sections', () => {
    const s = song({ tempo: 60, locators: [{ beat: 0, name: 'Mine' }], tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', clips: [{ id: 'c1', start: 0, length: 4, notes: [{ pitch: 60, start: 0, length: 1, velocity: 0.8 }] }] }] });
    expect(isEmpty(s)).toBe(false);
    const ids = putSong(s, { ...MADE, stems: [] }, 5);
    expect([s.key, s.tracks.length, ids.length, s.tracks[1]!.name]).toEqual(['C major', 2, 1, 'Song']);
    expect(s.sung!.start).toBe(8);
    expect(s.locators![0]).toMatchObject({ beat: 0, name: 'Mine' });
    expect(new Set(s.tracks.map((t) => t.id)).size).toBe(2);
  });
  it('knows which part is being sung, and says its words with their names', () => {
    const s = song();
    putSong(s, MADE, 0);
    expect([-1, 0, 9, 40, 61].map((b) => partAt(s.sung!, 60, b))).toEqual([-1, 0, 1, 2, -1]);
    expect(partSpanOf(s.sung!, 1)).toEqual({ from: 8, to: 32 });
    expect(wordsOf(s.sung!.parts)).toBe('[Intro]\n\n[Verse]\nI came down\nTwo waters met\n\n[Chorus]\nHold me');
  });
  it('plays a part sung again wherever its sound has gone, and nothing else changes', () => {
    const s = song();
    putSong(s, MADE, 0);
    s.tracks[1]!.clips[0]!.audio = { file: 'mine.wav' };
    putSungAgain(s, { file: 'new.wav', stems: STEMS('new') }, 2, 'Hold on');
    expect(s.tracks[0]!.clips.map((c) => [c.name, c.audio!.file, c.audio!.offset])).toEqual([['I came down', 'S/new/vocals.wav', 8], ['Hold on', 'S/new/vocals.wav', 32]]);
    expect(s.tracks[1]!.clips.map((c) => c.audio!.file)).toEqual(['mine.wav', 'S/new/drums.wav', 'S/new/drums.wav']);
    expect([s.sung!.file, s.sung!.parts[1]!.words, s.sung!.parts[2]!.words]).toEqual(['new.wav', 'I came down\nTwo waters met', 'Hold on']);
  });
  it('is told in words, with what it cost', () => {
    expect(madeWords(MADE)).toBe('It came out in G major at 60 bpm. It is split into four tracks, so you can mute the drums or play your own bass.');
    expect(byWords(MADE)).toBe('Made on this computer, free');
    expect(byWords({ by: 'Lyria 4', with: 'openrouter|google/lyria-4', cost: 0.1 })).toBe('Made by Lyria 4, $0.10');
  });
});
