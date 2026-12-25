import { describe, expect, it } from 'vitest';
import { parseSong, writeSong, type PluginEffect, type Song } from './song-format';
import { autoChoices, stackTargets } from './studio-auto';
import { applyControl, addMapping } from './studio-midimap';
import { applyWindowParam, draggedPlugin, dropPluginInstrument, pluginHome, freshPluginId, infoOf, instrumentKey, pluginEffects, putPluginInstrument } from './StudioPlugin';
import { pluginMatches } from './StudioLibrary';
import { instrumentSettings } from './studio-presets';

const parse = (text: string): Song => { const r = parseSong(text); if ('error' in r) throw new Error(r.error); return r.song; };
const gain = (id: string): PluginEffect => ({
  id, kind: 'plugin', on: true,
  plugin: { file: '/clap/Gain.clap', id: 'com.example.gain', name: 'Gain', vendor: 'Example', state: 'AACAPw==' },
  params: { '1': 0.5 },
  info: [{ id: 1, name: 'Volume', min: 0, max: 1, start: 1 }, { id: 2, name: 'Mode', min: 0, max: 2, start: 0, stepped: true }],
});
const song = (): Song => {
  const s = parse(JSON.stringify({ version: 2, tempo: 120, key: 'C major', bars: 4, tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, clips: [] }] }));
  s.tracks[0]!.fx = [gain('plug1')];
  return s;
};

describe('plug-in effects', () => {
  it('are kept in the song with their plug-in, parameters, names and state', () => {
    const back = parse(writeSong(song()));
    expect(back.tracks[0]!.fx).toEqual([gain('plug1')]);
  });

  it('are refused without a file or id, and lose state that is not base64', () => {
    const text = (fx: unknown) => JSON.stringify({ version: 2, tempo: 120, key: 'C major', bars: 4, tracks: [{ id: 't1', name: 'K', instrument: 'piano', volume: 0.8, clips: [], fx: [fx] }] });
    expect('error' in parseSong(text({ id: 'plug1', kind: 'plugin', plugin: { id: 'a.b' } }))).toBe(true);
    const odd = parse(text({ id: 'plug1', kind: 'plugin', plugin: { file: 'x.clap', id: 'a.b', state: 'not base64!' }, params: { '1': 0.5, volume: 2, '3': 'x' }, info: [{ id: 1, min: 1, max: 0 }] }));
    const e = odd.tracks[0]!.fx![0] as PluginEffect;
    expect(e.plugin.state).toBeUndefined();
    expect(e.params).toEqual({ '1': 0.5 });
    expect(e.info).toEqual([]);
  });

  it('give automation, macros and the MIDI map their parameters by name', () => {
    const s = song();
    const choices = autoChoices(s.tracks[0]!).filter((c) => c.name.startsWith('fx:'));
    expect(choices).toEqual([
      { name: 'fx:plug1:p1', label: 'Gain Volume', lo: 0, hi: 1, own: 0.5 },
      { name: 'fx:plug1:p2', label: 'Gain Mode', lo: 0, hi: 2, own: 0 },
    ]);
    expect(stackTargets({ chains: [{ fx: [gain('plug2')] }] }).map((t) => t.target)).toEqual(['fx:plug2:p1', 'fx:plug2:p2']);
    addMapping(s, { channel: 0, number: 20, track: 't1', name: 'fx:plug1:p2' });
    applyControl(s, 0, 20, 127);
    expect((s.tracks[0]!.fx![0] as PluginEffect).params['2']).toBe(2);
  });

  it('are found anywhere in the song, and a new one gets an id no other plug-in has', () => {
    const s = song();
    s.returns = [{ id: 'r1', name: 'A', volume: 1, fx: [gain('plug2')] }] as Song['returns'];
    expect(pluginEffects(s).map((e) => e.id)).toEqual(['plug1', 'plug2']);
    expect(freshPluginId(s)).toBe('plug3');
  });

  it('keep what the plug-in says of its parameters, in range', () => {
    expect(infoOf([
      { id: 4, name: '', min: 0, max: 10, default: 20, stepped: true },
      { id: 5, name: 'Bad', min: 1, max: 0, default: 0, stepped: false },
    ])).toEqual([{ id: 4, name: 'Parameter 4', min: 0, max: 10, start: 10, stepped: true }]);
  });
});

describe('a plug-in\'s own window', () => {
  it('moves a knob it turns, in range and whole when stepped, on an effect or an instrument', () => {
    const s = song();
    expect(applyWindowParam(s, 'plug1', 1, 0.25)).toBe(true);
    expect((s.tracks[0]!.fx![0] as PluginEffect).params['1']).toBe(0.25);
    expect(applyWindowParam(s, 'plug1', 2, 1.6)).toBe(true);
    expect((s.tracks[0]!.fx![0] as PluginEffect).params['2']).toBe(2);
    applyWindowParam(s, 'plug1', 1, 7);
    expect((s.tracks[0]!.fx![0] as PluginEffect).params['1']).toBe(1);
    // A parameter it never described, or a plug-in the song no longer has, changes nothing.
    expect(applyWindowParam(s, 'plug1', 9, 0.5)).toBe(false);
    expect(applyWindowParam(s, 'gone', 1, 0.5)).toBe(false);
    const g = gain('x');
    putPluginInstrument(s.tracks[0]!, { plugin: g.plugin, params: {}, info: g.info });
    expect(pluginHome(s, instrumentKey('t1'))?.plugin.name).toBe('Gain');
    expect(applyWindowParam(s, instrumentKey('t1'), 1, 0.5)).toBe(true);
    expect(s.tracks[0]!.plugin!.params['1']).toBe(0.5);
  });
});

describe('plug-in instruments', () => {
  const synth = { plugin: { file: '/clap/Synth.clap', id: 'com.example.synth', name: 'Synth', vendor: 'Example', state: 'AAEC' }, params: { '3': 0.25 }, info: [{ id: 3, name: 'Cutoff', min: 0, max: 1, start: 0.5 }] };

  it('play a track in place of its own instrument, and are kept in the song', () => {
    const s = song();
    const t = s.tracks[0]!;
    putPluginInstrument(t, synth);
    expect(t.kind).toBe('plugin');
    expect(instrumentSettings(t)).toBeNull();
    const back = parse(writeSong(s)).tracks[0]!;
    expect(back.kind).toBe('plugin');
    expect(back.plugin).toEqual(synth);
    expect(back.fx).toEqual([gain('plug1')]);
    expect(instrumentKey(t.id)).toBe('t1:instrument');
    dropPluginInstrument(t);
    expect(t.kind).toBeUndefined();
    expect(t.plugin).toBeUndefined();
  });

  it('give automation, modulators and the MIDI map their parameters by name', () => {
    const s = song();
    const t = s.tracks[0]!;
    putPluginInstrument(t, structuredClone(synth));
    expect(autoChoices(t).find((c) => c.name === 'plugin:p3')).toEqual({ name: 'plugin:p3', label: 'Synth Cutoff', lo: 0, hi: 1, own: 0.25 });
    addMapping(s, { channel: 0, number: 21, track: 't1', name: 'plugin:p3' });
    applyControl(s, 0, 21, 127);
    expect(t.plugin!.params['3']).toBe(1);
  });

  it('without a file or id leave the track on its own instrument', () => {
    const text = JSON.stringify({ version: 2, tempo: 120, key: 'C major', bars: 4, tracks: [{ id: 't1', name: 'K', kind: 'plugin', plugin: { plugin: { id: 'a.b' } }, instrument: 'piano', volume: 0.8, clips: [] }] });
    const t = parse(text).tracks[0]!;
    expect(t.kind).toBeUndefined();
    expect(t.plugin).toBeUndefined();
    expect(t.instrument).toBe('piano');
  });
});

describe('the Browser\'s Plug-ins place', () => {
  const synth = { file: '/c/Synth.clap', id: 'a.synth', name: 'Big Synth', vendor: 'Acme', features: ['instrument', 'synthesizer'] };
  const gain = { file: '/c/Gain.clap', id: 'b.gain', name: 'Gain', vendor: 'Acme', features: ['audio-effect'] };
  const verb = { file: '/c/Verb.clap', id: 'c.verb', name: 'Room', vendor: 'Other', features: ['audio-effect', 'reverb'] };
  it('finds plug-ins by name, maker or kind, instruments first', () => {
    expect(pluginMatches([verb, gain, synth], '').map((p) => p.id)).toEqual(['a.synth', 'b.gain', 'c.verb']);
    expect(pluginMatches([verb, gain, synth], 'acme effect').map((p) => p.id)).toEqual(['b.gain']);
    expect(pluginMatches([verb, gain, synth], 'reverb').map((p) => p.id)).toEqual(['c.verb']);
    expect(pluginMatches([verb, gain, synth], 'nope')).toEqual([]);
  });
  it('reads a dragged plug-in back, and nothing from anything else', () => {
    expect(draggedPlugin(JSON.stringify(synth))).toEqual(synth);
    expect(draggedPlugin(JSON.stringify({ file: 1, id: 'x', name: 'y' }))).toBeNull();
    expect(draggedPlugin('')).toBeNull();
    expect(draggedPlugin(JSON.stringify({ ...gain, vendor: 3, features: ['x', 2] }))).toEqual({ ...gain, vendor: '', features: ['x'] });
  });
});
