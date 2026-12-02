import { describe, expect, it } from 'vitest';
import { addVoiceTrack, voiceSources } from './studio-voice';
import type { Song } from './song-format';

const song = (): Song => ({
  tempo: 120,
  tracks: [
    { id: 't1', name: 'Vocals', kind: 'audio', instrument: 'device', volume: 0.7, pan: -0.2, muted: false, solo: false, color: 'blue', clips: [{ id: 'c1', start: 0, length: 8, name: 'Verse', audio: { file: 'Samples/vox.wav', offset: 2, gain: 0.5, markers: [{ beat: 1, at: 0.5 }] } }] },
    { id: 't2', name: 'Alto', kind: 'audio', instrument: 'device', volume: 0.8, pan: 0, muted: false, solo: false, color: 'pink', clips: [{ id: 'c1', start: 0, length: 4, audio: { file: 'Samples/alto.wav' } }] },
    { id: 't3', name: 'Keys', kind: 'midi', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, clips: [{ id: 'c1', start: 0, length: 4, notes: [] }] },
  ],
} as unknown as Song);

describe('Change Voice', () => {
  it('offers the song’s other audio clips as voices, by what each plays', () => {
    const s = song();
    expect(voiceSources(s, 't1', 'c1')).toEqual([{ id: 't2/c1', label: 'Alto', short: 'Alto', file: 'Samples/alto.wav', start: 0, seconds: 2 }]);
  });

  it('puts the new take on a track under the source, as the clip plays, and mutes the source clip', () => {
    const s = song();
    const id = addVoiceTrack(s, 't1', 'c1', 'Samples/Processed/Voice/Verse.wav', 'Alto');
    expect(s.tracks.map((t) => t.name)).toEqual(['Vocals', 'Vocals (Alto)', 'Alto', 'Keys']);
    const made = s.tracks[1]!;
    expect(made.id).toBe(id);
    expect([made.volume, made.pan, made.color]).toEqual([0.7, -0.2, 'blue']);
    expect(made.clips[0]).toMatchObject({ start: 0, length: 8, name: 'Verse (Alto)', audio: { file: 'Samples/Processed/Voice/Verse.wav', gain: 0.5 } });
    expect(made.clips[0]!.audio).not.toHaveProperty('markers');
    expect(made.clips[0]!.audio).not.toHaveProperty('offset');
    expect(s.tracks[0]!.clips[0]!.muted).toBe(true);
    expect(addVoiceTrack(s, 't1', 'gone', 'x.wav', 'Alto')).toBeNull();
  });
});
