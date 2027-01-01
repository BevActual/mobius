import { describe, expect, it } from 'vitest';
import { inQuietHours, speakNow, speakWords, type SpeakMoment } from './speak-when';

const typed: SpeakMoment = { spoke: false, live: false, recording: false, quietHours: false };

describe('when Mobius speaks its replies', () => {
  it('automatic answers the way it was asked', () => {
    expect(speakNow('auto', typed)).toBe(false);
    expect(speakNow('auto', { ...typed, spoke: true })).toBe(true);
    expect(speakNow('auto', { ...typed, live: true })).toBe(true);
  });

  it('automatic never talks over a meeting being recorded, and keeps quiet hours unless Live is on', () => {
    expect(speakNow('auto', { ...typed, spoke: true, recording: true })).toBe(false);
    expect(speakNow('auto', { ...typed, live: true, recording: true })).toBe(false);
    expect(speakNow('auto', { ...typed, spoke: true, quietHours: true })).toBe(false);
    expect(speakNow('auto', { ...typed, live: true, quietHours: true })).toBe(true);
  });

  it('always and never are the person\'s word, whatever is going on', () => {
    expect(speakNow('always', { ...typed, recording: true, quietHours: true })).toBe(true);
    expect(speakNow('never', { ...typed, spoke: true, live: true })).toBe(false);
  });

  it('quiet hours may run over midnight and need both ends', () => {
    const at = (h: number, m = 0) => new Date(2026, 11, 22, h, m);
    const night = { quietFrom: '22:00', quietTo: '07:30' };
    expect([at(22), at(3), at(7, 29), at(7, 30), at(12)].map((t) => inQuietHours(night, t))).toEqual([true, true, true, false, false]);
    expect(inQuietHours({ quietFrom: '09:00', quietTo: '10:00' }, at(9, 30))).toBe(true);
    expect(inQuietHours({ quietFrom: '22:00', quietTo: '' }, at(23))).toBe(false);
  });

  it('hears being told to be quiet or to talk, and leaves everything else to the model', () => {
    expect(speakWords('Be quiet.', true)).toBe('never');
    expect(speakWords('Mobius, please stop talking', true)).toBe('never');
    expect(speakWords("don't talk", false)).toBe('never');
    expect(speakWords('Talk to me again', true)).toBe('auto');
    expect(speakWords('talk to me', false)).toBe('always');
    for (const other of ['talk to me about the budget', 'write a note that says be quiet', 'stop', 'quiet hours', '']) expect(speakWords(other, true)).toBeNull();
  });
});
