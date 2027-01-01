import { describe, expect, it } from 'vitest';
import { awayLine, dayOf, dayText } from './MailAway';

describe('the away reply', () => {
  it('keeps days as the mail server does, on this computer’s calendar', () => {
    expect(dayText(new Date(2026, 11, 5, 23, 30))).toBe('2026-12-05');
    expect(dayOf('2026-12-05')!.getDate()).toBe(5);
    expect(dayOf('5 Dec')).toBeNull();
    expect(dayText(null)).toBeNull();
  });
  it('says in a line whether it is on and when', () => {
    const a = { on: true, subject: '', body: 'Away', start: null, end: null, days: 1 };
    expect(awayLine({ ...a, on: false })).toBe('Off');
    expect(awayLine(a)).toBe('On');
    expect(awayLine({ ...a, end: '2026-12-31' })).toMatch(/^On until /);
    expect(awayLine({ ...a, start: '2026-12-20', end: '2026-12-31' })).toMatch(/^On from .+ to /);
  });
});
