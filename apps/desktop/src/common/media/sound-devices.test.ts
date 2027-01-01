import { describe, expect, it } from 'vitest';
import { chooseSound, heardFrom, playAloud, readChosen } from './sound-devices';

describe('the microphone and speaker Mobius uses', () => {
  it('asks for the chosen microphone without insisting, and for any when none is chosen', () => {
    expect(heardFrom()).toBe(true);
    expect(heardFrom({ echoCancellation: true })).toEqual({ echoCancellation: true });
    chooseSound('microphone', { id: 'm1', name: 'Desk microphone' });
    expect(heardFrom({ echoCancellation: true })).toEqual({ deviceId: { ideal: 'm1' }, echoCancellation: true });
    chooseSound('microphone', null);
    expect(heardFrom()).toBe(true);
  });

  it('still plays when the chosen speaker is gone', async () => {
    const said: string[] = [];
    const player = { setSinkId: (id: string) => { said.push(id); return Promise.reject(new Error('gone')); }, play: () => { said.push('play'); return Promise.resolve(); } } as unknown as HTMLAudioElement;
    await playAloud(player);
    chooseSound('speaker', { id: 's1', name: 'Headphones' });
    await playAloud(player);
    expect(said).toEqual(['play', 's1', 'play']);
  });

  it('reads back only what it wrote', () => {
    expect(readChosen('{"microphone":{"id":"a","name":"A"},"speaker":{"id":""}}')).toEqual({ microphone: { id: 'a', name: 'A' } });
    for (const bad of [null, '', 'x', '[]', '{"speaker":3}']) expect(readChosen(bad)).toEqual({});
  });
});
