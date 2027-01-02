import { describe, expect, it } from 'vitest';
import { addSound, changeSound, parseCut, removeSound, soundGain, soundTimeAt, writeCut, MAX_SOUNDS, type Cut } from '../../common/media/cut-format';

const base: Cut = { version: 1, shots: [{ id: 's1', clip: 'a.mp4', in: 0, out: 10, title: '' }] };

describe('sounds on the cut', () => {
  it('fade out with the film when it ends before they do, and play whole when it does not', () => {
    const long = { id: 'a1', clip: 'song.mp3', at: 2, in: 0, out: 60, volume: 0.8 };
    expect([2, 7.9, 9, 10].map((t) => Math.round(soundGain(long, t, 10) * 100) / 100)).toEqual([0.8, 0.8, 0.4, 0]);
    expect(soundGain({ ...long, out: 8 }, 9.99, 10)).toBe(0.8);
    // Over a short film, no more than half of what is heard.
    expect(soundGain({ ...long, at: 0 }, 0.5, 1)).toBe(0.8);
  });
  it('are read, cleaned and written back one to a line', () => {
    const cut = parseCut(JSON.stringify({ version: 1, shots: [], sounds: [{ id: 'a1', clip: 'voice.m4a', at: 4.5, in: 1, out: 7, volume: 0.8 }, { clip: '' }, { clip: 'pop.wav', at: -3, out: 0.01, volume: 9 }] }));
    expect(cut.sounds).toEqual([{ id: 'a1', clip: 'voice.m4a', at: 4.5, in: 1, out: 7, volume: 0.8 }, { id: 'a3', clip: 'pop.wav', at: 0, in: 0, out: 0.1, volume: 1 }]);
    const text = writeCut(cut);
    expect(text).toContain('"sounds": [\n    {"id":"a1","clip":"voice.m4a","at":4.5,"in":1,"out":7,"volume":0.8},');
    expect(parseCut(text)).toEqual(cut);
    expect(writeCut(base)).not.toContain('sounds');
  });

  it('play only while the film is inside them', () => {
    const a = { id: 'a1', clip: 'v.m4a', at: 2, in: 1, out: 4, volume: 1 };
    expect(soundTimeAt(a, 1.9)).toBeNull();
    expect(soundTimeAt(a, 2)).toBe(1);
    expect(soundTimeAt(a, 4.5)).toBe(3.5);
    expect(soundTimeAt(a, 5)).toBeNull();
  });

  it('are added at the playhead, moved, trimmed inside their clip, and removed', () => {
    const one = addSound(base, 'voice.m4a', 3.333, 6.5)!;
    expect(one.id).toBe('a1');
    expect(one.cut.sounds).toEqual([{ id: 'a1', clip: 'voice.m4a', at: 3.33, in: 0, out: 6.5, volume: 1 }]);
    const two = addSound(one.cut, 'pop.wav', 0, undefined)!;
    expect(two.cut.sounds![1]).toMatchObject({ id: 'a2', out: 10 });
    let cut = changeSound(two.cut, 'a1', { at: -4 });
    expect(cut.sounds![0]!.at).toBe(0);
    cut = changeSound(cut, 'a1', { out: 99 }, 6.5);
    expect(cut.sounds![0]!.out).toBe(6.5);
    cut = changeSound(cut, 'a1', { in: 9 });
    expect(cut.sounds![0]!.in).toBe(6.4);
    cut = changeSound(cut, 'a1', { volume: 0.333 });
    expect(cut.sounds![0]!.volume).toBe(0.33);
    expect(changeSound(cut, 'nope', { at: 1 })).toBe(cut);
    cut = removeSound(removeSound(cut, 'a1'), 'a2');
    expect(cut.sounds).toBeUndefined();
  });

  it(`stop at ${MAX_SOUNDS}`, () => {
    let cut = base;
    for (let i = 0; i < MAX_SOUNDS; i++) cut = addSound(cut, 'pop.wav', i, 1)!.cut;
    expect(addSound(cut, 'pop.wav', 0, 1)).toBeNull();
  });
});
