import { describe, expect, it } from 'vitest';
import type { ArrangeClip, Song, Track } from './song-format';
import { extendSpan, makeClipOf, partSpan, putPart, putRework, repaintSpan } from './studio-make';

const track = (id: string, over: Partial<Track> = {}): Track => ({ id, name: id.toUpperCase(), instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [], ...over });
const song = (tracks: Track[]): Song => ({ version: 2, tempo: 120, key: 'C minor', bars: 8, tracks });
const audio = (over: Partial<ArrangeClip> = {}): ArrangeClip => ({ id: 'c1', start: 8, length: 8, notes: [], audio: { file: 'Samples/pad.wav' }, ...over });

describe('Make in the arrangement', () => {
  it('reads the chosen clip: where its sound starts in the file, and how fast the file runs', () => {
    expect(makeClipOf('a', audio({ offset: 2, audio: { file: 'x.wav', offset: 1 } }), 120)).toMatchObject({ from: 2, secondsPerBeat: 0.5, start: 8, length: 8 });
    expect(makeClipOf('a', audio({ audio: { file: 'x.wav', warp: true, bpm: 60 } }), 120)).toMatchObject({ secondsPerBeat: 1 });
    expect(makeClipOf('a', audio({ audio: undefined }), 120)).toMatch(/audio clip/);
    expect(makeClipOf('a', audio({ loop: { start: 0, end: 4 } }), 120)).toMatch(/isn’t looped/);
    expect(makeClipOf('a', undefined, 120)).toBeNull();
  });

  it('a part fills the time selection out to whole bars, or bars from the playhead', () => {
    expect(partSpan({ a: 5, b: 14 }, 0, 4, 4)).toEqual({ start: 4, bars: 3, chosen: true });
    expect(partSpan(null, 9, 4, 2)).toEqual({ start: 8, bars: 2, chosen: false });
    expect(partSpan({ a: 0, b: 1000 }, 0, 4, 4).bars).toBe(64);
  });

  it('repaint takes the selection where it falls on the clip, else the whole clip; extend starts at its end', () => {
    const c = makeClipOf('a', audio(), 120) as Exclude<ReturnType<typeof makeClipOf>, string | null>;
    expect(repaintSpan(c, { a: 10, b: 12 })).toMatchObject({ from: 1, to: 2, whole: false });
    expect(repaintSpan(c, { a: 0, b: 10 })).toMatchObject({ from: 0, to: 1 });
    expect(repaintSpan(c, null)).toMatchObject({ from: 0, to: 4, whole: true });
    expect(repaintSpan(c, { a: 30, b: 40 })).toMatchObject({ whole: true });
    expect(extendSpan(c, 2, 4)).toEqual({ from: 4, to: 8 });
  });

  it('puts a part on a new audio track, growing the song to fit', () => {
    const s = song([track('a')]);
    putPart(s, 'Samples/Made/strings.wav', 28, 4, 'strings', 't2', 'green');
    const t = s.tracks[1]!;
    expect(t).toMatchObject({ id: 't2', kind: 'audio', name: 'strings' });
    expect(t.clips[0]).toMatchObject({ start: 28, length: 16, audio: { file: 'Samples/Made/strings.wav' } });
    expect(s.bars).toBe(11);
  });

  it('a reworked clip plays the new file, and an extended one grows up to the next clip', () => {
    const s = song([track('a', { kind: 'audio', clips: [audio(), audio({ id: 'c2', start: 20, length: 4 })] })]);
    const c = makeClipOf('a', s.tracks[0]!.clips[0], 120) as Exclude<ReturnType<typeof makeClipOf>, string | null>;
    expect(putRework(s, c, 'Samples/Made/pad repainted.wav', 4)).toBe(true);
    expect(s.tracks[0]!.clips[0]).toMatchObject({ length: 8, name: 'pad repainted', audio: { file: 'Samples/Made/pad repainted.wav' } });
    // Eight seconds is 16 beats, but the next clip starts 12 beats on.
    putRework(s, c, 'Samples/Made/pad extended.wav', 8);
    expect(s.tracks[0]!.clips[0]!.length).toBe(12);
    const alone = song([track('a', { kind: 'audio', clips: [audio()] })]);
    putRework(alone, c, 'Samples/Made/pad extended.wav', 16);
    expect(alone.tracks[0]!.clips[0]!.length).toBe(32);
    expect(alone.bars).toBe(10);
  });
});
