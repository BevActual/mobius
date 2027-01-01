import { describe, expect, it } from 'vitest';
import { cropClip, duplicateLoop, flattenTrack, splitClip } from './studio-clip-edit';
import { parseSong, writeSong, type ArrangeClip, type Song } from './song-format';

const n = (pitch: number, start: number, length = 0.5) => ({ pitch, start, length, velocity: 0.8 });
const midi = (o: Partial<ArrangeClip> = {}): ArrangeClip => ({ id: 'c1', start: 4, length: 8, notes: [n(60, 0), n(62, 2), n(64, 6)], ...o });
const read = (o: unknown): Song => { const r = parseSong(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.song; };

describe('split at the playhead', () => {
  it('cuts a MIDI clip in two, the later part playing on from the same place', () => {
    const out = splitClip([midi()], 'c1', 7, 120, 'c2')!;
    expect(out.map((c) => [c.id, c.start, c.length])).toEqual([['c1', 4, 3], ['c2', 7, 5]]);
    expect(out[0]!.notes.map((x) => x.start)).toEqual([0, 2]);
    expect(out[1]!.offset).toBe(3);
  });
  it('cuts an audio clip, the later part starting further into the sound', () => {
    const out = splitClip([{ id: 'a', start: 0, length: 8, notes: [], audio: { file: 'x.wav' } }], 'a', 2, 120, 'b')!;
    expect(out[1]!.audio!.offset).toBe(1);
  });
  it('does nothing at or outside the clip’s edges', () => {
    expect(splitClip([midi()], 'c1', 4, 120, 'c2')).toBeNull();
    expect(splitClip([midi()], 'c1', 13, 120, 'c2')).toBeNull();
  });
});

describe('crop clip', () => {
  it('keeps only the notes a plain clip plays, from its start marker', () => {
    const c = cropClip(midi({ offset: 2, length: 3 }))!;
    expect(c.offset).toBeUndefined();
    expect(c.notes).toEqual([n(62, 0)]);
  });
  it('keeps a looped clip’s loop, now from 0', () => {
    const c = cropClip(midi({ loop: { start: 2, end: 4 }, offset: 3 }))!;
    expect(c.loop).toEqual({ start: 0, end: 2 });
    expect(c.offset).toBe(1);
    expect(c.notes).toEqual([n(62, 0)]);
  });
  it('has nothing to do for audio, or a clip already cropped', () => {
    expect(cropClip({ ...midi(), audio: { file: 'x.wav' } })).toBeNull();
    expect(cropClip(midi({ length: 8, notes: [n(60, 0)] }))).toBeNull();
  });
});

describe('duplicate loop', () => {
  it('doubles the loop and copies its notes into the new half', () => {
    const c = duplicateLoop(midi({ loop: { start: 0, end: 4 } }))!;
    expect(c.loop).toEqual({ start: 0, end: 8 });
    expect(c.notes.map((x) => [x.pitch, x.start])).toEqual([[60, 0], [62, 2], [60, 4], [62, 6]]);
  });
  it('needs a loop and notes, not a sound', () => {
    expect(duplicateLoop(midi())).toBeNull();
    expect(duplicateLoop({ ...midi({ loop: { start: 0, end: 4 } }), audio: { file: 'x.wav' } })).toBeNull();
  });
});

describe('flatten', () => {
  const song = () => read({ version: 2, tempo: 120, key: 'C', bars: 8, tracks: [
    { id: 't1', name: 'Lead', instrument: 'synth', volume: 0.7, pan: -0.2, muted: false, solo: false, color: 'blue', clips: [midi()], frozen: { file: 'Samples/Processed/Freeze/Lead Freeze.wav', seconds: 10 },
      fx: [{ id: 'e1', type: 'reverb' }], auto: { volume: [{ beat: 0, value: 0.5 }], 'fx:e1:mix': [{ beat: 0, value: 0.2 }] } },
    { id: 't2', name: 'Bass', instrument: 'synth', volume: 0.8, pan: 0, muted: false, solo: false, color: 'red', clips: [] },
  ] });
  it('keeps the freeze file’s length through the file', () => {
    expect(song().tracks[0]!.frozen).toEqual({ file: 'Samples/Processed/Freeze/Lead Freeze.wav', seconds: 10 });
  });
  it('makes a frozen track an audio track playing its freeze file, keeping its mixer', () => {
    const s = song();
    const flat = flattenTrack(s, 't1')!;
    expect(flat).toMatchObject({ id: 't1', name: 'Lead', kind: 'audio', volume: 0.7, pan: -0.2, color: 'blue' });
    expect(flat.clips).toEqual([{ id: 'c1', start: 0, length: 20, name: 'Lead Flattened', notes: [], audio: { file: 'Samples/Processed/Freeze/Lead Freeze.wav', warp: false } }]);
    expect(flat.frozen).toBeUndefined();
    expect(flat.fx).toBeUndefined();
    expect(Object.keys(flat.auto ?? {})).toEqual(['volume']);
    expect(s.tracks[0]).toBe(flat);
    const again = read(JSON.parse(writeSong(s)));
    expect(again.tracks[0]!.kind).toBe('audio');
    expect(again.tracks[0]!.clips[0]!.audio?.file).toBe('Samples/Processed/Freeze/Lead Freeze.wav');
  });
  it('grows the song to hold a render that runs past its end, so the echo tail stays through the file and a split', () => {
    const s = song();
    s.bars = 2;
    s.tracks[0]!.frozen = { file: 'Samples/Processed/Freeze/Lead Freeze.wav', seconds: 6 };
    flattenTrack(s, 't1');
    expect(s.bars).toBe(3);
    const again = read(JSON.parse(writeSong(s)));
    expect(again.tracks[0]!.clips[0]!.length).toBe(12);
    const cut = splitClip(again.tracks[0]!.clips, 'c1', 6, again.tempo, 'c2')!;
    again.tracks[0]!.clips = cut;
    const last = read(JSON.parse(writeSong(again))).tracks[0]!.clips;
    expect(last.map((c) => [c.start, c.length])).toEqual([[0, 6], [6, 6]]);
  });
  it('needs a frozen track whose file’s length is known', () => {
    expect(flattenTrack(song(), 't2')).toBeNull();
    const s = song();
    delete s.tracks[0]!.frozen!.seconds;
    expect(flattenTrack(s, 't1')).toBeNull();
  });
});
