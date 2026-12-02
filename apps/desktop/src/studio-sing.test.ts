import { describe, expect, it } from 'vitest';
import { addSungTrack, lyricWords, noteLyrics, singNotes } from './studio-sing';
import type { ArrangeClip, Song } from './song-format';

const song = (): Song => ({
  tempo: 120,
  tracks: [
    { id: 't1', name: 'Lead', instrument: 'piano', volume: 0.7, pan: -0.2, muted: false, solo: false, color: 'blue', clips: [{ id: 'c1', start: 4, length: 4, name: 'Hook', notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }, { pitch: 64, start: 0, length: 1, velocity: 100 }, { pitch: 62, start: 1, length: 2, velocity: 100 }] }] },
    { id: 't2', name: 'Keys', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'pink', clips: [] },
  ],
} as unknown as Song);

describe('Sing', () => {
  it('sings the top note of each chord, in seconds from the clip’s start, round its loop', () => {
    const s = song();
    expect(singNotes(s.tracks[0]!.clips[0]!, 120)).toEqual([{ start: 0, length: 0.5, pitch: 64 }, { start: 0.5, length: 1, pitch: 62 }]);
    const looped: ArrangeClip = { id: 'c2', start: 0, length: 4, loop: { start: 0, end: 2 }, notes: [{ pitch: 67, start: 0, length: 1, velocity: 90 }] };
    expect(singNotes(looped, 60).map((n) => n.start)).toEqual([0, 2]);
    expect(lyricWords('  who says  - pretty ')).toBe(4);
  });

  it('puts the sung part on a track under the clip’s, where the clip is, and mutes the clip', () => {
    const s = song();
    const id = addSungTrack(s, 't1', 'c1', 'Samples/Processed/Sing/Hook.wav', 'Hook (Sung)');
    expect(s.tracks.map((t) => t.name)).toEqual(['Lead', 'Hook (Sung)', 'Keys']);
    const made = s.tracks[1]!;
    expect(made.id).toBe(id);
    expect([made.kind, made.volume, made.pan, made.color]).toEqual(['audio', 0.7, -0.2, 'blue']);
    expect(made.clips[0]).toMatchObject({ start: 4, length: 4, audio: { file: 'Samples/Processed/Sing/Hook.wav' } });
    expect(s.tracks[0]!.clips[0]!.muted).toBe(true);
    expect(addSungTrack(s, 't1', 'gone', 'x.wav', 'x')).toBeNull();
  });

  it('reads the words written on the notes as the lyrics, a note without one holding the word before', () => {
    const clip: ArrangeClip = { id: 'c', start: 0, length: 4, notes: [{ pitch: 60, start: 0, length: 1, velocity: 1, word: 'who' }, { pitch: 62, start: 1, length: 1, velocity: 1 }, { pitch: 64, start: 2, length: 1, velocity: 1, word: 'says' }, { pitch: 65, start: 3, length: 1, velocity: 1 }] };
    const notes = singNotes(clip, 120);
    expect(notes[0]!.word).toBe('who');
    expect(noteLyrics(notes)).toBe('who - says');
    expect(noteLyrics(singNotes({ ...clip, notes: clip.notes.map(({ word: _w, ...n }) => n) }, 120))).toBe('');
  });
});
