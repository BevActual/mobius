import { describe, expect, it } from 'vitest';
import { addStemTracks, stretchOf, type MadeStem } from './studio-stems';
import type { Song, Track } from './song-format';

const take: Track = { id: 't2', name: 'Band', kind: 'audio', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'teal',
  clips: [{ id: 'a1', start: 4, length: 8, name: 'Mix', notes: [], loop: { start: 0, end: 8 }, audio: { file: 'Samples/mix.wav', offset: 1.5, warp: true, bpm: 90, gainDb: -3, markers: [{ sample: 0, beat: 0 }], tune: [] } }] };
const song = (): Song => ({ title: 'S', tempo: 120, key: 'C major', bars: 8, tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [] }, structuredClone(take)] } as unknown as Song);
const stems: MadeStem[] = [
  { stem: 'vocals', name: 'Vocals', file: 'Samples/Processed/Stems/Mix/vocals.wav' },
  { stem: 'drums', name: 'Drums', file: 'Samples/Processed/Stems/Mix/drums.wav' },
];

describe('separating stems', () => {
  it('splits the stretch of the file the clip plays, at the file\'s own tempo when warped by one', () => {
    expect(stretchOf(take.clips[0] as never, 120)).toEqual({ start: 1.5, seconds: 8 * (60 / 90) });
    expect(stretchOf({ length: 4, audio: { file: 'x.wav' } }, 120)).toEqual({ start: 0, seconds: 2 });
  });

  it('puts each stem on a new audio track in a group after the source, and mutes the source clip', () => {
    const s = song();
    const ids = addStemTracks(s, 't2', 'a1', stems);
    expect(s.tracks.map((t) => t.name)).toEqual(['Keys', 'Band', 'Vocals', 'Drums']);
    const vocals = s.tracks[2]!;
    expect(ids).toEqual([vocals.id, s.tracks[3]!.id]);
    expect(vocals.kind).toBe('audio');
    expect(vocals.color).toBe('teal');
    const clip = vocals.clips[0]!;
    expect([clip.start, clip.length, clip.loop, clip.name, clip.muted]).toEqual([4, 8, { start: 0, end: 8 }, 'Mix Vocals', undefined]);
    // Its stem from the start, warped by the same tempo; warp markers and pitch moves are of the whole file.
    expect(clip.audio).toEqual({ file: 'Samples/Processed/Stems/Mix/vocals.wav', warp: true, bpm: 90, gainDb: -3 });
    expect(s.tracks[1]!.clips[0]!.muted).toBe(true);
    const group = s.groups!.find((g) => g.id === vocals.group)!;
    expect([group.name, group.color]).toEqual(['Mix Stems', 'teal']);
    expect(s.tracks[3]!.group).toBe(group.id);
  });

  it('puts one stem on a track of its own, without a group', () => {
    const s = song();
    addStemTracks(s, 't2', 'a1', stems.slice(0, 1));
    expect(s.groups ?? []).toEqual([]);
    expect(s.tracks[2]!.group).toBeUndefined();
    expect(addStemTracks(s, 't2', 'nope', stems)).toEqual([]);
  });
});
