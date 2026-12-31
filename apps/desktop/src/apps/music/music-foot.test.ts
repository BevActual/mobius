import { describe, expect, it } from 'vitest';
import { keyboardOf, keysFrom, setSpace, soundingAt, spaceOf } from './music-foot';
import { newEffect, type Track } from './song-format';

const track = (more: Partial<Track> = {}): Track => ({ id: 't', name: 'Lead', instrument: 'lead', color: 'violet', volume: 0.8, pan: 0, muted: false, solo: false, clips: [], ...more } as Track);
const note = (pitch: number, start: number, length = 1) => ({ pitch, start, length, velocity: 0.8 });

describe('the foot of the song', () => {
  it('lights the keys of the notes sounding now, round a loop too', () => {
    const t = track({ clips: [{ id: 'a', start: 4, length: 8, loop: { start: 0, end: 4 }, notes: [note(60, 0), note(64, 1)] }] });
    expect([...soundingAt(t, 3.9)]).toEqual([]);
    expect([...soundingAt(t, 4.5)]).toEqual([60]);
    expect([...soundingAt(t, 9.5)]).toEqual([64]);
    expect([...soundingAt(t, 11.5)]).toEqual([]);
  });

  it('starts the keyboard on a C, round what the track plays', () => {
    expect(keysFrom([])).toBe(48);
    expect(keysFrom([note(38, 0), note(40, 1), note(41, 2)])).toBe(24);
    expect(keysFrom([note(72, 0), note(76, 1), note(79, 2)])).toBe(60);
    expect(keyboardOf(48)).toHaveLength(21);
    expect(keyboardOf(48)[2]).toEqual({ pitch: 52, name: 'E3' });
  });

  it('adds a reverb only once Space is turned up, and turns the one there is after that', () => {
    const t = track();
    setSpace(t, 0);
    expect(t.fx).toBeUndefined();
    setSpace(t, 0.3);
    expect(t.fx).toMatchObject([{ kind: 'reverb', on: true, mix: 0.3 }]);
    setSpace(t, 0);
    expect(t.fx).toHaveLength(1);
    expect(spaceOf(t)).toBe(0);
    const off = track({ fx: [{ ...newEffect('reverb', 'r'), on: false }] });
    expect(spaceOf(off)).toBe(0);
    setSpace(off, 0.4);
    expect(spaceOf(off)).toBe(0.4);
  });

  it('leaves the line that moves the reverb waiting once a hand turns it', () => {
    const t = track({ fx: [newEffect('reverb', 'r')], auto: { 'fx:r:mix': [{ beat: 0, value: 0.2 }] } });
    setSpace(t, 0.5);
    expect(t.autoOff).toEqual(['fx:r:mix']);
  });
});
