import { describe, expect, it } from 'vitest';
import { EFFECT_KINDS, INSTRUMENTS, newEffect, type Effect, type Track } from './song-format';
import {
  applyEffectPreset, applyInstrumentPreset, defaultsOf, deleteOwnPreset, effectDevice, FX_PRESETS, instrumentDevice, instrumentPresets,
  instrumentSettings, matches, readOwnPresets, readSettings, saveOwnPreset,
} from './studio-presets';
import { settingsOf } from './studio-ab';

const track = (over: Partial<Track> = {}): Track => ({ id: 't', name: 'T', instrument: 'lead', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [], ...over });

describe('device presets', () => {
  it('every factory preset names only settings its device takes, each in range', () => {
    for (const kind of EFFECT_KINDS) {
      expect(FX_PRESETS[kind].length, kind).toBeGreaterThanOrEqual(3);
      for (const p of FX_PRESETS[kind]) expect(readSettings(effectDevice(kind), p.settings), `${kind} ${p.name}`).toEqual(p.settings);
    }
    for (const inst of INSTRUMENTS.filter((i) => i !== 'drums')) {
      expect(instrumentPresets(inst).length, inst).toBeGreaterThanOrEqual(3);
      for (const p of instrumentPresets(inst)) expect(readSettings(instrumentDevice(inst), p.settings), `${inst} ${p.name}`).toEqual(p.settings);
    }
    expect(instrumentPresets('drums')).toEqual([]);
  });

  it('a preset goes on from the device’s defaults, keeps its id, switch and A/B, and is then shown as chosen', () => {
    const e = newEffect('reverb', 'fx3') as Effect;
    Object.assign(e, { size: 7, on: false, other: { size: 1, damp: 0, mix: 0 } });
    const plate = FX_PRESETS.reverb.find((p) => p.name === 'Plate')!;
    applyEffectPreset(e, plate.settings);
    expect(e).toMatchObject({ id: 'fx3', on: false, size: 1.6, damp: 0.25, mix: 0.25, other: { size: 1 } });
    const now = settingsOf(e as Parameters<typeof settingsOf>[0]);
    expect(matches(now, plate, defaultsOf('fx:reverb'))).toBe(true);
    expect(matches(now, FX_PRESETS.reverb[0]!, defaultsOf('fx:reverb'))).toBe(false);
    // Settings a preset leaves out go back to the effect's own.
    const echo = newEffect('echo', 'fx1') as Effect;
    Object.assign(echo, { duck: true, noise: 0.9 });
    applyEffectPreset(echo, FX_PRESETS.echo.find((p) => p.name === 'Ping Pong')!.settings);
    expect(echo).toMatchObject({ mode: 'pingpong', duck: false, noise: 0 });
  });

  it('an instrument preset sets the instrument’s own settings', () => {
    const t = track({ instrument: 'mallet' });
    applyInstrumentPreset(t, instrumentPresets('mallet').find((p) => p.name === 'Glass Bell')!.settings);
    expect(t.mallet).toMatchObject({ resonator: 'bell', decay: 6, material: 0 });
    const s = track({ instrument: 'bass' });
    const sub = instrumentPresets('bass').find((p) => p.name === 'Sub Bass')!;
    applyInstrumentPreset(s, sub.settings);
    expect(matches(instrumentSettings(s)!, sub, defaultsOf('instrument:bass'))).toBe(true);
    expect(instrumentSettings(track({ kind: 'sampler' }))).toBeNull();
  });

  it('keeps your own presets by device, replaces one saved again under its name, and reads back only what is sound', () => {
    let own = saveOwnPreset({}, 'fx:delay', '  My Echo ', { time: 1, feedback: 5, mix: 0.4, junk: 3 });
    expect(own['fx:delay']).toEqual([{ name: 'My Echo', settings: { time: 1, feedback: 0.9, mix: 0.4 }, own: true }]);
    own = saveOwnPreset(own, 'fx:delay', 'my echo', { time: 2 });
    expect(own['fx:delay']!.map((p) => [p.name, p.settings.time])).toEqual([['my echo', 2]]);
    expect(saveOwnPreset(own, 'fx:nope', 'X', {})).toBe(own);
    expect(readOwnPresets({ 'fx:delay': [{ name: 'A', settings: { mix: 2 } }, { name: '' }, 'x'], 'fx:nope': [{ name: 'B' }], 'instrument:string': [{ name: 'S', settings: { exciter: 'bow', tone: 0.2 } }] }))
      .toEqual({ 'fx:delay': [{ name: 'A', settings: { mix: 1 }, own: true }], 'instrument:string': [{ name: 'S', settings: { exciter: 'bow', tone: 0.2 }, own: true }] });
    expect(deleteOwnPreset(own, 'fx:delay', 'my echo')).toEqual({});
  });
});
