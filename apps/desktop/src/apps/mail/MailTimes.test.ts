import { describe, expect, it } from 'vitest';
import type { MailContent } from '@mobius/shared';
import { allDayOr, between, firstTime, movedTo } from './MailTimes';

const NOW = new Date(2026, 11, 24, 9);
const said = (text: string) => { const { time } = firstTime({ text, dateMs: new Date(2026, 11, 23, 20).getTime() } as MailContent, () => new DOMRect(), NOW); return [time.start, time.end]; };

describe('the time an event of a whole email starts with', () => {
  it('is its first time, else the days it names, else none', () => {
    expect(said('Lunch on January 5. The review is on January 6 at 10:00-11:00.')).toEqual(['2027-01-06T10:00', '2027-01-06T11:00']);
    expect(said('The laser is booked January 4 to 6. Brackets on Thursday, January 7.')).toEqual(['2027-01-04', '2027-01-06']);
    expect(said('It was cut on December 22.')).toEqual(['', '']);
    expect(said('See you around.')).toEqual(['', '']);
  });
  it('moves whole days as they are, and can have a time after all', () => {
    const days = { start: '2027-01-04', end: '2027-01-06' };
    expect(movedTo(days, new Date(2027, 0, 11))).toEqual({ start: '2027-01-11', end: '2027-01-13' });
    expect(allDayOr(days, false)).toEqual({ start: '2027-01-04T09:00', end: '2027-01-04T10:00' });
    expect(allDayOr({ start: '2027-01-04T15:00', end: '2027-01-04T16:00' }, true)).toEqual({ start: '2027-01-04', end: '2027-01-04' });
  });
});

it('a time is over when it is said to be, the next day when that is earlier', () => {
  const time = { start: '2027-01-05T10:00', end: '2027-01-05T11:00' };
  expect(between(time, 600, 620)).toEqual({ start: '2027-01-05T10:00', end: '2027-01-05T10:20' });
  expect(between(time, 1410, 30)).toEqual({ start: '2027-01-05T23:30', end: '2027-01-06T00:30' });
});
