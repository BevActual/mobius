import { describe, expect, it } from 'vitest';
import { readEvent } from '../../common/time/said-event';

/** Tuesday 29 December 2026, 10:12. */
const now = new Date(2026, 11, 29, 10, 12);
const said = (text: string) => { const e = readEvent(text, now); return e && [e.title, e.start, e.end, ...(e.location ? [e.location] : [])].join(' | '); };

describe('an event said in a sentence', () => {
  it('takes a bare hour from one to six for the afternoon, and today when that has not passed', () => {
    expect(said('Lunch with Sam on Thursday at 1')).toBe('Lunch with Sam | 2026-12-31T13:00 | 2026-12-31T14:00');
    expect(said('Lunch with Sam on Thursday at 1 at Canteen.')).toBe('Lunch with Sam | 2026-12-31T13:00 | 2026-12-31T14:00 | Canteen');
    expect(said('Call at 2:30')).toBe('Call | 2026-12-29T14:30 | 2026-12-29T15:30');
    expect(said('Workshop Jan 5 1-3')).toBe('Workshop | 2027-01-05T13:00 | 2027-01-05T15:00');
  });
  it('leaves an hour that says which it is, and the morning', () => {
    expect(said('Flight tomorrow at 4am')).toBe('Flight | 2026-12-30T04:00 | 2026-12-30T05:00');
    expect(said('Flight tomorrow 04:00')).toBe('Flight | 2026-12-30T04:00 | 2026-12-30T05:00');
    expect(said('Standup tomorrow at 9')).toBe('Standup | 2026-12-30T09:00 | 2026-12-30T10:00');
  });
  it('is null until it says when', () => { expect(readEvent('Lunch with Sam', now)).toBeNull(); });
});
