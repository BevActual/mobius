import { describe, expect, it } from 'vitest';
import { stackTargets, autoChoices, envelopeChoices, setEnvelope, setUnlinked, fromLane, laneEmpty, override, overrideEffect, reEnable, setAuto, toLane, movedSettings, KnobRecorder } from './studio-auto';
import { autoValueAt, newEffect, newStack, type Track } from './song-format';

const track = (more: Partial<Track> = {}): Track => ({ id: 'a', name: 'A', instrument: 'pad', volume: 0.8, pan: 0.5, muted: false, solo: false, color: 'blue', clips: [], ...more } as Track);

describe('a track automation lane', () => {
  it('offers Volume, Pan, a send per return, and each built-in effect\'s automatable settings', () => {
    const t = track({ sends: { r1: 0.3 }, fx: [newEffect('delay', 'd'), newEffect('reverb', 'v'), newEffect('reverb', 'w')] });
    const choices = autoChoices(t, [{ id: 'r1', volume: 1, pan: 0 }, { id: 'r2', name: 'Verb', volume: 1, pan: 0 }]);
    expect(choices.map((c) => c.label)).toEqual(['Volume', 'Pan', 'Send A', 'Send Verb', 'Filter cutoff', 'Filter resonance', 'Delay Time', 'Delay Feedback', 'Delay Mix', 'Reverb 1 Mix', 'Reverb 2 Mix']);
    expect(choices.find((c) => c.name === 'fx:d:feedback')).toMatchObject({ lo: 0, hi: 0.9, own: 0.35 });
    expect(laneEmpty(choices.find((c) => c.name === 'send:r1')!)).toBe(0.3);
    expect(laneEmpty(choices.find((c) => c.name === 'pan')!)).toBe(0.75);
  });
  it('maps a range onto 0 to 1 and back, keeping each point\'s bend by beat', () => {
    const pan = { lo: -1, hi: 1 };
    const was = [{ beat: 0, value: -1, curve: 0.5 }, { beat: 8, value: 1 }];
    expect(toLane(was, pan)).toEqual([{ beat: 0, value: 0, curve: 0.5 }, { beat: 8, value: 1 }]);
    expect(fromLane([{ beat: 0, value: 0.25 }, { beat: 4, value: 0.5 }, { beat: 8, value: 1 }], was, pan)).toEqual([{ beat: 0, value: -0.5, curve: 0.5 }, { beat: 4, value: 0 }, { beat: 8, value: 1 }]);
    expect(fromLane([{ beat: 0, value: 0.75 }], [], { lo: -18, hi: 18 })).toEqual([{ beat: 0, value: 9 }]);
  });
  it('overrides the effect settings a hand changed, when they are automated', () => {
    const t = track({ fx: [newEffect('delay', 'd')] });
    setAuto(t, 'fx:d:mix', [{ beat: 0, value: 1 }]);
    const before = { ...t.fx![0]! };
    Object.assign(t.fx![0]!, { mix: 0.5, feedback: 0.1 });
    overrideEffect(t, before, t.fx![0]!);
    expect(t.autoOff).toEqual(['fx:d:mix']);
  });
  it('overrides only an automated setting, and re-enables one or all', () => {
    const t = track();
    override(t, 'volume');
    expect(t.autoOff).toBeUndefined();
    setAuto(t, 'volume', [{ beat: 0, value: 1 }]);
    setAuto(t, 'pan', [{ beat: 0, value: 0 }]);
    override(t, 'volume'); override(t, 'volume'); override(t, 'pan');
    expect(t.autoOff).toEqual(['volume', 'pan']);
    reEnable(t, 'volume');
    expect(t.autoOff).toEqual(['pan']);
    reEnable(t);
    expect(t.autoOff).toBeUndefined();
    override(t, 'pan');
    setAuto(t, 'pan', []);
    expect(t.auto).toEqual({ volume: [{ beat: 0, value: 1 }] });
    expect(t.autoOff).toBeUndefined();
  });
  it('offers a clip\'s envelopes at their own resting values, and drops an empty one', () => {
    expect(envelopeChoices([{ id: 'r1', volume: 1, pan: 0 }]).map((c) => [c.name, laneEmpty(c)])).toEqual([['volume', 1], ['pan', 0.5], ['send:r1', 1]]);
    const clip: { envelopes?: Record<string, { beat: number; value: number }[]> } = {};
    setEnvelope(clip, 'pan', [{ beat: 1, value: -0.5 }]);
    expect(clip.envelopes).toEqual({ pan: [{ beat: 1, value: -0.5 }] });
    setEnvelope(clip, 'pan', []);
    expect(clip.envelopes).toBeUndefined();
    // With the track, its effect settings too, in their own units.
    const withFx = envelopeChoices([], track({ fx: [newEffect('reverb', 'fx1')] }));
    expect(withFx.find((c) => c.name === 'fx:fx1:mix')).toMatchObject({ label: 'Reverb Mix', lo: 0, hi: 1 });
    // And a synth's own filter, in Hz and 0 to 1.
    expect(envelopeChoices([], track({ instrument: 'lead' })).filter((c) => c.name.startsWith('synth:')).map((c) => c.label)).toEqual(['Filter cutoff', 'Filter resonance']);
    const linked: { unlinked?: Record<string, { start: number; end: number }> } = {};
    setUnlinked(linked, 'volume', { start: 0, end: 6 });
    expect(linked.unlinked).toEqual({ volume: { start: 0, end: 6 } });
    setUnlinked(linked, 'volume', null);
    expect(linked.unlinked).toBeUndefined();
  });
  it('offers a stack\'s macros and its chains\' effects, and lists what its macros can move', () => {
    const stack = { ...newStack('fx1'), chains: [{ fx: [newEffect('delay', 'fx1-1')] }, { name: 'Air', fx: [newEffect('reverb', 'fx1-2')] }] };
    const names = autoChoices(track({ fx: [stack] })).map((c) => c.label);
    expect(names).toContain('Stack Macro 1');
    expect(names).toContain('Stack Chain 1 Delay Mix');
    expect(names).toContain('Stack Air Reverb Mix');
    expect(stackTargets(stack).map((t) => t.target)).toEqual(['fx:fx1-1:time', 'fx:fx1-1:feedback', 'fx:fx1-1:mix', 'fx:fx1-2:mix']);
  });
});

describe('movedSettings', () => {
  it('names what moves each setting: automation, overridden automation, clip envelopes, then modulators', () => {
    const t = track({
      auto: { volume: [{ beat: 0, value: 0.5 }], 'fx:d1:mix': [{ beat: 0, value: 0.2 }], pan: [] },
      autoOff: ['fx:d1:mix'],
      slots: [{ name: 'A', bars: 1, notes: [], envelopes: { 'fx:d1:feedback': [{ beat: 0, value: 0.3 }] } }, null],
      mods: [{ kind: 'lfo', target: 'fx:d1:time', amount: 0.1 }, { kind: 'lfo', target: 'volume', amount: 0.1 }, { kind: 'lfo', target: 'pan', amount: 0.1, on: false }],
    });
    const moved = movedSettings(t);
    expect(moved.get('volume')).toBe('automation');
    expect(moved.get('fx:d1:mix')).toBe('overridden');
    expect(moved.get('fx:d1:feedback')).toBe('automation');
    expect(moved.get('fx:d1:time')).toBe('modulator');
    expect(moved.has('pan')).toBe(false);
  });
});

describe('the instrument filter as a target', () => {
  it('offers a synth’s and the wavetable’s cutoff and resonance, and not a kit’s', () => {
    const lead = autoChoices(track({ instrument: 'lead' }));
    expect(lead.find((c) => c.name === 'synth:cutoff')).toMatchObject({ label: 'Filter cutoff', lo: 80, hi: 12000 });
    expect(lead.find((c) => c.name === 'synth:resonance')).toMatchObject({ label: 'Filter resonance', lo: 0, hi: 1 });
    expect(autoChoices(track({ instrument: 'wavetable' })).find((c) => c.name === 'synth:cutoff')).toMatchObject({ lo: 30, hi: 18000, own: 12000 });
    expect(autoChoices(track({ instrument: 'drums' })).some((c) => c.name.startsWith('synth:'))).toBe(false);
  });
  it('a hand on the cutoff overrides its line', () => {
    const t = track({ instrument: 'lead', auto: { 'synth:cutoff': [{ beat: 0, value: 300 }] } });
    override(t, 'synth:cutoff');
    expect(t.autoOff).toEqual(['synth:cutoff']);
  });
});

describe('recording a knob as the song plays (Live 12, 25.1)', () => {
  const turn = (rec: KnobRecorder, t: Track, beat: number, volume: number): Track => { const next = structuredClone(t); next.volume = volume; rec.moved(t, next, beat); return next; };

  it('writes what the hand did, leaves the song before it alone, and stays where it was let go', () => {
    const rec = new KnobRecorder();
    let t = track();
    for (let i = 0; i <= 40; i++) t = turn(rec, t, 8 + i / 10, 0.8 - i * 0.01 - 0.005);
    rec.done([t], 12.2);
    const line = t.auto!.volume!;
    expect(line.length).toBeLessThan(8);
    expect(autoValueAt(line, 4, 0)).toBe(0.8);
    expect(autoValueAt(line, 10, 0)).toBeCloseTo(0.595, 1);
    expect(autoValueAt(line, 40, 0)).toBeCloseTo(0.395, 2);
    expect(t.autoOff).toBeUndefined();
    expect(rec.busy).toBe(false);
  });

  it('gives the setting back to its line when the hand lets go, and holds level while the hand is still', () => {
    const rec = new KnobRecorder();
    let t = track({ auto: { volume: [{ beat: 0, value: 0.2 }, { beat: 32, value: 0.2 }] }, autoOff: ['volume'] });
    t = turn(rec, t, 8, 0.6);
    t = turn(rec, t, 12, 1);
    rec.done([t], 14);
    const at = (b: number) => autoValueAt(t.auto!.volume!, b, 0);
    expect([at(6), at(11), at(13), at(16)].map((v) => Math.round(v * 100) / 100)).toEqual([0.2, 0.6, 1, 0.2]);
    expect(t.autoOff).toBeUndefined();
  });

  it('records effect settings too, and starts a pass again when the loop comes round', () => {
    const rec = new KnobRecorder();
    const a = track({ fx: [newEffect('delay', 'd')] });
    const b = structuredClone(a); (b.fx![0] as unknown as Record<string, number>).mix = 0.9;
    expect(rec.moved(a, b, 15)).toEqual(['fx:d:mix']);
    const c = structuredClone(b); (c.fx![0] as unknown as Record<string, number>).mix = 0.1;
    rec.moved(b, c, 1);
    rec.done([c], 2);
    expect(autoValueAt(c.auto!['fx:d:mix']!, 1.5, 0)).toBeCloseTo(0.1);
    expect(autoValueAt(c.auto!['fx:d:mix']!, 15.5, 0)).toBeCloseTo(0.9);
  });
});
