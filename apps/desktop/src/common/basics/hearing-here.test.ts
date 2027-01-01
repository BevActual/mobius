import { afterEach, describe, expect, it } from 'vitest';
import { describeAction } from '../work/actions';
import { toolLabel } from '../../mobius/activity';
import { setHearing, setListeningSlow } from './hearing-here';

afterEach(() => { setHearing(''); setListeningSlow(false); });

describe('listening on this computer', () => {
  const ask = { path: 'studio/Songs/Live band.wav', question: 'What works?' };

  it('says the sound is sent only when it is', () => {
    setHearing('openrouter|google/gemini');
    expect(describeAction('audio.listen', ask)).toBe('send part of “Live band.wav” to your hearing model to listen to');
    setHearing('device|moss-music');
    expect(describeAction('audio.listen', ask)).toBe('listen closely to “Live band.wav” on this computer (the sound is not sent anywhere)');
    expect(describeAction('audio.compare', { a: 'one.wav', b: 'two.wav' })).toBe('listen to “one.wav” and “two.wav” on this computer and compare them (the sound is not sent anywhere)');
  });

  it('says it is slow, and why, while it runs on the processor', () => {
    expect(toolLabel('audio.listen', ask)).toBe('Having a recording listened to');
    setListeningSlow(true);
    expect(toolLabel('audio.listen', ask)).toContain('takes minutes');
    expect(toolLabel('audio.analyze', ask)).toBe('Listening to a recording');
  });
});
