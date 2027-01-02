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
  it('reads hours after "from" and "between", before or after the day', () => {
    const talk = 'Practice the talk | 2027-01-04T14:00 | 2027-01-04T15:00';
    for (const words of ['on Monday from 2 to 3', 'Monday from 2pm to 3pm', 'from 2 to 3 on Monday', 'Monday 2-3pm', 'Monday between 2 and 3', 'between 2 and 3 on Monday']) expect(said(`Practice the talk ${words}`)).toBe(talk);
    expect(said('Practice from 10 to noon')).toBe('Practice | 2026-12-30T10:00 | 2026-12-30T12:00');
    expect(said('Party Friday from 9pm to midnight')).toBe('Party | 2027-01-01T21:00 | 2027-01-02T00:00');
  });
  it('keeps who it is with in the name when that is said last', () => {
    expect(said('Show the round Monday at 10 for 20 min with Ruth')).toBe('Show the round with Ruth | 2027-01-04T10:00 | 2027-01-04T10:20');
    expect(said('Show the round Monday at 10 at Canteen with Ruth')).toBe('Show the round with Ruth | 2027-01-04T10:00 | 2027-01-04T11:00 | Canteen');
    expect(said('Meet Monday with Ruth at 10')).toBe('Meet with Ruth | 2027-01-04T10:00 | 2027-01-04T11:00');
    expect(said('Lunch Monday with Ruth')).toBe('Lunch with Ruth | 2027-01-04 | 2027-01-04');
    expect(said('Call Ruth about the budget')).toBeNull();
  });
  it('reads a part of the day, alone or with an hour, and leaves one that is in a name', () => {
    expect(said('Call Ruth Wednesday afternoon')).toBe('Call Ruth | 2026-12-30T13:00 | 2026-12-30T17:00');
    expect(said('Call Ruth on Wednesday in the afternoon for 30 min')).toBe('Call Ruth | 2026-12-30T13:00 | 2026-12-30T13:30');
    expect(said('Call Ruth this afternoon')).toBe('Call Ruth | 2026-12-29T13:00 | 2026-12-29T17:00');
    expect(said('Call Ruth Monday at 8 in the evening')).toBe('Call Ruth | 2027-01-04T20:00 | 2027-01-04T21:00');
    expect(said('Dinner fri between 7 and 9 in the evening')).toBe('Dinner | 2027-01-01T19:00 | 2027-01-01T21:00');
    expect(said('Movie night Friday')).toBe('Movie night | 2027-01-01 | 2027-01-01');
  });
  it('is null until it says when', () => { expect(readEvent('Lunch with Sam', now)).toBeNull(); });
});
