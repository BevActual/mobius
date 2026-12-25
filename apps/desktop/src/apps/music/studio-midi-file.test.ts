import { describe, expect, it } from 'vitest';
import { parseSong } from './song-format';
import { addMidiTracks, instrumentFor, readMidiFile, songToMidi, writeMidiFile } from './studio-midi-file';

/** A format 0 file written by hand: 96 ticks a beat, running status, a note-on at velocity 0 as its end. */
function handMade(): Uint8Array {
  const track = [
    0x00, 0xff, 0x03, 0x04, ...[...'Tune'].map((c) => c.charCodeAt(0)),
    0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, // 500000 µs: 120 bpm
    0x00, 0xff, 0x58, 0x04, 0x03, 0x02, 0x18, 0x08, // 3/4
    0x00, 0xc0, 0x21, // bass
    0x00, 0x90, 0x3c, 0x64, // C4 on
    0x60, 0x3c, 0x00, // one beat later, off (running status, velocity 0)
    0x00, 0x99, 0x24, 0x7f, // kick on channel 10
    0x30, 0x89, 0x24, 0x40, // half a beat later, off
    0x00, 0xff, 0x2f, 0x00,
  ];
  return new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track]);
}

describe('MIDI files', () => {
  it('reads a format 0 file: channels become tracks, drums on 10, tempo, signature and program', () => {
    const got = readMidiFile(handMade());
    if (typeof got === 'string') throw new Error(got);
    expect(got.tempo).toBe(120);
    expect(got.signature).toEqual([3, 4]);
    expect(got.tracks).toHaveLength(2);
    expect(got.tracks[0]).toMatchObject({ name: 'Tune', channel: 0, drums: false, program: 0x21, notes: [{ pitch: 60, start: 0, length: 1, velocity: 0.7874 }] });
    expect(got.tracks[1]).toMatchObject({ channel: 9, drums: true, notes: [{ pitch: 36, start: 1, length: 0.5, velocity: 1 }] });
    expect(instrumentFor(got.tracks[0]!.program, false)).toBe('bass');
    expect(instrumentFor(undefined, true)).toBe('drums');
  });
  it('writes what it reads back, notes, names, tempo and signature', () => {
    const notes = [{ pitch: 64, start: 0.5, length: 0.25, velocity: 0.5 }, { pitch: 64, start: 0.75, length: 1.5, velocity: 0.9 }];
    const bytes = writeMidiFile({ name: 'Song', tempo: 93, signature: [6, 8], tracks: [{ name: 'Keys', drums: false, program: 4, notes }, { name: 'Beat', drums: true, notes: [{ pitch: 38, start: 2, length: 0.25, velocity: 1 }] }] });
    const got = readMidiFile(bytes);
    if (typeof got === 'string') throw new Error(got);
    expect(got.tempo).toBeCloseTo(93, 1);
    expect(got.signature).toEqual([6, 8]);
    expect(got.tracks.map((t) => [t.name, t.channel, t.drums, t.program])).toEqual([['Keys', 0, false, 4], ['Beat', 9, true, undefined]]);
    // The same pitch again straight after: both heard, each as long as it was.
    expect(got.tracks[0]!.notes.map((n) => [n.pitch, n.start, n.length])).toEqual([[64, 0.5, 0.25], [64, 0.75, 1.5]]);
    expect(got.tracks[0]!.notes[0]!.velocity).toBeCloseTo(0.5, 1);
  });
  it('says why it can’t read a file', () => {
    expect(readMidiFile(new TextEncoder().encode('RIFF....WAVE'))).toBe('That is not a MIDI file.');
    const smpte = handMade();
    smpte[12] = 0xe7;
    expect(readMidiFile(smpte)).toMatch(/SMPTE/);
  });
  it('adds the tracks to a new song, which takes the tempo and signature, and writes the song back out', () => {
    const made = parseSong('');
    if (!('song' in made)) throw new Error('no song');
    const song = made.song;
    const midi = readMidiFile(handMade());
    if (typeof midi === 'string') throw new Error(midi);
    const before = song.tracks.length;
    const { ids, tookTempo } = addMidiTracks(song, midi);
    expect(tookTempo).toBe(true);
    expect(song.tempo).toBe(120);
    expect(song.signature).toEqual([3, 4]);
    expect(song.tracks.slice(before).map((t) => [t.name, t.instrument])).toEqual([['Tune', 'bass'], ['Drums', 'drums']]);
    const bass = song.tracks.find((t) => t.id === ids[0])!;
    expect(bass.clips).toHaveLength(1);
    expect(bass.clips[0]).toMatchObject({ start: 0, length: 3, notes: [{ pitch: 60, start: 0, length: 1 }] });
    // A second file into a song with notes keeps the song's own tempo.
    const again = addMidiTracks(song, { ...midi, tempo: 90 });
    expect(again.tookTempo).toBe(false);
    expect(song.tempo).toBe(120);
    const out = readMidiFile(songToMidi(song, 'Mine'));
    if (typeof out === 'string') throw new Error(out);
    expect(out.tempo).toBe(120);
    expect(out.tracks.map((t) => t.notes.length)).toEqual([1, 1, 1, 1]);
  });
});
