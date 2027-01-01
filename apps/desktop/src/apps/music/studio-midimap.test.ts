import { describe, expect, it } from 'vitest';
import { addMapping, applyControl, controlName, mappedChoice, pruneMidiMap, readMidiMap, removeMapping } from './studio-midimap';
import { newEffect, parseSong, writeSong, type Song } from './song-format';

const parse = (text: string): Song => { const r = parseSong(text); if ('error' in r) throw new Error(r.error); return r.song; };
const song = (): Song => {
  const s = parse(JSON.stringify({ version: 2, tempo: 120, key: 'C major', bars: 4, returns: [{ id: 'r1', volume: 1 }], tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, clips: [] }] }));
  s.tracks[0]!.fx = [newEffect('delay', 'fx1')];
  return s;
};

describe('MIDI map', () => {
  it('moves a mapped setting through its range, Min and Max', () => {
    const s = song();
    addMapping(s, { channel: 0, number: 7, track: 't1', name: 'volume' });
    expect(applyControl(s, 0, 7, 127)).toBe(1);
    expect(s.tracks[0]!.volume).toBe(1);
    applyControl(s, 0, 7, 0);
    expect(s.tracks[0]!.volume).toBe(0);
    // Swapped Min and Max turn it the other way; another channel moves nothing.
    s.midiMap![0]!.min = 1; s.midiMap![0]!.max = 0.5;
    applyControl(s, 0, 7, 127);
    expect(s.tracks[0]!.volume).toBe(0.5);
    expect(applyControl(s, 1, 7, 0)).toBe(0);
  });

  it('reaches pan, sends and effect settings by their automation names', () => {
    const s = song();
    addMapping(s, { channel: 0, number: 10, track: 't1', name: 'pan' });
    addMapping(s, { channel: 0, number: 10, track: 't1', name: 'send:r1' });
    addMapping(s, { channel: 2, number: 74, track: 't1', name: 'fx:fx1:mix' });
    expect(applyControl(s, 0, 10, 0)).toBe(2);
    expect(s.tracks[0]!.pan).toBe(-1);
    expect(s.tracks[0]!.sends?.r1).toBe(0);
    applyControl(s, 2, 74, 127);
    expect((s.tracks[0]!.fx![0] as unknown as { mix: number }).mix).toBe(mappedChoice(s, s.midiMap![2]!)!.choice.hi);
    expect(controlName(s.midiMap![2]!)).toBe('CC 74 (ch 3)');
  });

  it('is kept in the song file, once per control and setting, and dropped with its track', () => {
    const s = song();
    addMapping(s, { channel: 0, number: 7, track: 't1', name: 'volume' });
    addMapping(s, { channel: 0, number: 7, track: 't1', name: 'volume' });
    expect(s.midiMap).toHaveLength(1);
    const again = parse(writeSong(s));
    expect(again.midiMap).toEqual([{ channel: 0, number: 7, track: 't1', name: 'volume', min: 0, max: 1 }]);
    expect(readMidiMap([{ channel: 16, number: 7, track: 't1', name: 'volume' }, { channel: 0, number: 7, track: 't1', name: 'pan', min: 3 }])).toEqual([{ channel: 0, number: 7, track: 't1', name: 'pan', min: 1, max: 1 }]);
    s.tracks = [];
    pruneMidiMap(s);
    expect(s.midiMap).toBeUndefined();
    addMapping(s, { channel: 0, number: 1, track: 'x', name: 'volume' });
    removeMapping(s, 0);
    expect(s.midiMap).toBeUndefined();
  });
});

describe('setSetting on the instrument filter', () => {
  it('sets a synth’s and a wavetable’s cutoff and resonance by name', async () => {
    const { setSetting } = await import('./studio-midimap');
    const lead = { id: 'a', name: 'A', instrument: 'lead', volume: 1, pan: 0, muted: false, solo: false, color: 'blue', clips: [] } as unknown as Parameters<typeof setSetting>[0];
    setSetting(lead, 'synth:cutoff', 900);
    expect(lead.sound?.cutoff).toBe(900);
    const wave = { ...lead, instrument: 'wavetable', sound: undefined } as Parameters<typeof setSetting>[0];
    setSetting(wave, 'synth:resonance', 0.4);
    expect(wave.wavetable?.resonance).toBe(0.4);
    expect(wave.sound).toBeUndefined();
  });
});
