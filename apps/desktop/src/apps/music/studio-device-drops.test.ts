import { describe, expect, it } from 'vitest';
import { newEffect, newStack, type Song, type Track } from './song-format';
import { newControlDevice, newInstrumentDevice, newNotesDevice, parseDevice } from './device-format';
import { deviceItems } from './studio-library';
import { deviceClipboard, dropLibraryItem, libraryItem, moveDevice, pasteEffect, readDeviceDrag } from './studio-device-drops';

const track = (id: string, over: Partial<Track> = {}): Track => ({ id, name: id.toUpperCase(), instrument: 'bass', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [], ...over });
const song = (tracks: Track[]): Song => ({ version: 2, tempo: 120, key: 'C major', bars: 8, tracks });

describe('dropLibraryItem', () => {
  it('puts a saved device where its kind goes: instrument, MIDI effects, modulators or effects', () => {
    const echo = parseDevice({ name: 'Wide', parts: [{ id: 'in', kind: 'input' }, { id: 'out', kind: 'output' }], cables: [['in', 'out']] });
    if (!('device' in echo)) throw new Error(echo.error);
    const [inst, notes, ctl, fx, bad] = deviceItems([
      { file: 'Bell.json', device: { ...newInstrumentDevice(), name: 'Bell' } }, { file: 'Up.json', device: newNotesDevice('Up') },
      { file: 'Sway.json', device: newControlDevice('Sway') }, { file: 'Wide.json', device: echo.device }, { file: 'Broken.json', device: { name: 'Broken', parts: [] } },
    ]);
    expect(bad).toBeUndefined();
    expect(inst).toMatchObject({ id: 'device:Bell.json', name: 'Bell', category: 'devices' });
    const s = song([track('a', { sound: { cutoff: 1 } as Track['sound'] })]);
    expect(dropLibraryItem(s, inst!, 'a')).toBe('a');
    expect(s.tracks[0]).toMatchObject({ instrument: 'device', device: { name: 'Bell', for: 'instrument' } });
    expect(s.tracks[0]!.sound).toBeUndefined();
    // A copy: changing the track's device leaves the library's alone.
    expect(s.tracks[0]!.device).not.toBe(inst!.device);
    dropLibraryItem(s, notes!, 'a');
    dropLibraryItem(s, ctl!, 'a');
    dropLibraryItem(s, fx!, 'a');
    const t = s.tracks[0]!;
    expect(t.midiFx?.map((e) => e.kind === 'device' && e.device.name)).toEqual(['Up']);
    expect(t.mods?.map((m) => m.kind === 'device' && m.device.name)).toEqual(['Sway']);
    expect(t.fx?.map((e) => e.kind === 'device' && e.device.name)).toEqual(['Wide']);
    // After the tracks, an instrument device makes a track of its own, named for it.
    const id = dropLibraryItem(s, inst!, null);
    expect(s.tracks.find((x) => x.id === id)).toMatchObject({ name: 'Bell', instrument: 'device' });
  });
  it('adds an effect to the end of the track’s chain', () => {
    const s = song([track('a', { fx: [newEffect('eq', 'fx1')] })]);
    expect(dropLibraryItem(s, libraryItem('effect:delay')!, 'a')).toBe('a');
    expect(s.tracks[0]!.fx!.map((e) => [e.id, e.kind])).toEqual([['fx1', 'eq'], ['fx2', 'delay']]);
  });
  it('puts an instrument or sound on the track in place of its own, keeping its notes', () => {
    const notes = [{ pitch: 40, start: 0, length: 1, velocity: 100 }];
    const s = song([track('a', { clips: [{ id: 'c1', start: 0, length: 4, notes }], stack: { chains: [] } as unknown as Track['stack'] })]);
    expect(dropLibraryItem(s, libraryItem('sound:glass-keys')!, 'a')).toBe('a');
    const t = s.tracks[0]!;
    expect(t.instrument).toBe('piano');
    expect(t.sound?.cutoff).toBe(9000);
    expect(t.stack).toBeUndefined();
    expect(t.clips[0]!.notes).toEqual(notes);
    dropLibraryItem(s, libraryItem('instrument:drums')!, 'a');
    expect(t.instrument).toBe('drums');
    expect(t.sound).toBeUndefined();
    expect(t.kit).toBeDefined();
  });
  it('brings a sound’s own effects with it, before the track’s, and takes them away with it', () => {
    const s = song([track('a')]);
    const t = s.tracks[0]!;
    const own = (t.fx ?? []).map((e) => e.id);
    dropLibraryItem(s, libraryItem('sound:robot-lead')!, t.id);
    expect(t.fx!.map((e) => e.kind).slice(0, 3)).toEqual(['talkbox', 'eq', 'chorus']);
    expect(t.fx!.slice(3).map((e) => e.id)).toEqual(own);
    dropLibraryItem(s, libraryItem('sound:funk-bass')!, t.id);
    expect(t.fx!.map((e) => e.kind).slice(0, 2)).toEqual(['saturator', 'eq']);
    dropLibraryItem(s, libraryItem('sound:soft-lead')!, t.id);
    expect((t.fx ?? []).map((e) => e.id)).toEqual(own);
  });
  it('makes a new track after the others, or for an instrument dropped on an audio track', () => {
    const s = song([track('a', { kind: 'audio' })]);
    const id = dropLibraryItem(s, libraryItem('instrument:pad')!, 'a');
    expect(id).toBe('t2');
    expect(s.tracks.map((t) => [t.id, t.instrument, t.kind ?? 'midi'])).toEqual([['a', 'bass', 'audio'], ['t2', 'pad', 'midi']]);
    const fx = dropLibraryItem(s, libraryItem('effect:reverb')!, null);
    expect(s.tracks.find((t) => t.id === fx)).toMatchObject({ kind: 'audio', name: 'Reverb', fx: [{ kind: 'reverb' }] });
  });
  it('leaves a frozen track and a missing one alone', () => {
    const s = song([track('a', { frozen: { file: 'x.wav' } })]);
    expect(dropLibraryItem(s, libraryItem('effect:eq')!, 'a')).toBeNull();
    expect(dropLibraryItem(s, libraryItem('effect:eq')!, 'nope')).toBeNull();
    expect(s.tracks).toHaveLength(1);
  });
});

describe('moveDevice', () => {
  it('moves a device to another track with its automation, under an id free there', () => {
    const s = song([
      track('a', { fx: [newEffect('eq', 'fx1'), newEffect('delay', 'fx2')], auto: { volume: [{ beat: 0, value: 0.5 }], 'fx:fx2:mix': [{ beat: 0, value: 0.2 }] }, autoOff: ['fx:fx2:mix'] }),
      track('b', { fx: [newEffect('reverb', 'fx1'), newEffect('eq', 'fx2')] }),
    ]);
    expect(moveDevice(s, { trackId: 'a', effectId: 'fx2' }, 'b', false, 1)).toBe('b');
    const [a, b] = s.tracks;
    expect(a!.fx!.map((e) => e.id)).toEqual(['fx1']);
    expect(a!.auto).toEqual({ volume: [{ beat: 0, value: 0.5 }] });
    expect(a!.autoOff).toBeUndefined();
    expect(b!.fx!.map((e) => [e.id, e.kind])).toEqual([['fx1', 'reverb'], ['fx3', 'delay'], ['fx2', 'eq']]);
    expect(b!.auto).toEqual({ 'fx:fx3:mix': [{ beat: 0, value: 0.2 }] });
    expect(b!.autoOff).toEqual(['fx:fx3:mix']);
  });
  it('copies with Ctrl, and a copy on its own track goes in after it; a move there does nothing', () => {
    const s = song([track('a', { fx: [newEffect('eq', 'fx1'), newEffect('delay', 'fx2')] }), track('b')]);
    expect(moveDevice(s, { trackId: 'a', effectId: 'fx1' }, 'a', false)).toBeNull();
    expect(moveDevice(s, { trackId: 'a', effectId: 'fx1' }, 'a', true)).toBe('a');
    expect(s.tracks[0]!.fx!.map((e) => [e.id, e.kind])).toEqual([['fx1', 'eq'], ['fx3', 'eq'], ['fx2', 'delay']]);
    moveDevice(s, { trackId: 'a', effectId: 'fx2' }, 'b', true);
    expect(s.tracks[0]!.fx).toHaveLength(3);
    expect(s.tracks[1]!.fx!.map((e) => e.kind)).toEqual(['delay']);
  });
  it('renames a stack’s chained effects too, and makes an audio track for a device dropped after the tracks', () => {
    const stack = newStack('fx1');
    stack.chains[0]!.fx.push(newEffect('eq', 'fx2'));
    const s = song([track('a', { fx: [stack] }), track('b', { fx: [newEffect('eq', 'fx1'), newEffect('eq', 'fx2')] })]);
    moveDevice(s, { trackId: 'a', effectId: 'fx1' }, 'b', true);
    const placed = s.tracks[1]!.fx![2]!;
    expect(placed.id).toBe('fx3');
    expect(placed.kind === 'stack' && placed.chains[0]!.fx[0]!.id).toBe('fx4');
    const id = moveDevice(s, { trackId: 'a', effectId: 'fx1' }, null, false);
    expect(s.tracks.find((t) => t.id === id)).toMatchObject({ kind: 'audio', name: 'Stack' });
    expect(s.tracks[0]!.fx).toBeUndefined();
  });
  it('reads only real drag data', () => {
    expect(readDeviceDrag('{"trackId":"a","effectId":"fx1"}')).toEqual({ trackId: 'a', effectId: 'fx1' });
    expect(readDeviceDrag('{"trackId":1}')).toBeNull();
    expect(readDeviceDrag('nope')).toBeNull();
  });
});

describe('pasteEffect', () => {
  it('puts a copy after the chosen device with ids of its own, a stack’s chains included', () => {
    const t = { id: 't', fx: [newEffect('eq', 'fx1'), newEffect('delay', 'fx2')] } as Track;
    const stack = newStack('fx9');
    stack.chains[0]!.fx.push(newEffect('reverb', 'fx10'));
    deviceClipboard.set(stack);
    stack.chains = [];
    const id = pasteEffect(t, deviceClipboard.get()!, 0);
    expect(t.fx!.map((e) => e.kind)).toEqual(['eq', 'stack', 'delay']);
    const ids = new Set([t.fx![0]!.id, t.fx![2]!.id]);
    const pasted = t.fx![1]!;
    expect(pasted.id).toBe(id);
    expect(ids.has(id)).toBe(false);
    expect(pasted.kind === 'stack' && pasted.chains[0]!.fx[0]!.id).not.toBe(id);
    // Pasted at the end when no device is chosen; the clipboard keeps its own copy.
    pasteEffect(t, deviceClipboard.get()!);
    expect(t.fx!.map((e) => e.kind)).toEqual(['eq', 'stack', 'delay', 'stack']);
    expect(new Set(t.fx!.map((e) => e.id)).size).toBe(4);
  });
});
