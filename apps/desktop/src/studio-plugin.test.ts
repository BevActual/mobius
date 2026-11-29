import { describe, expect, it } from 'vitest';
import { parseSong, writeSong, type PluginEffect, type Song } from './song-format';
import { autoChoices, stackTargets } from './studio-auto';
import { applyControl, addMapping } from './studio-midimap';
import { freshPluginId, infoOf, pluginEffects } from './StudioPlugin';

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
