import { describe, expect, it } from 'vitest';
import { clock } from '../../common/time/calendar-view';
import { allDayLanes, dayAndNext, dayShares, freeTime, lengthWords } from './calendar-desk';

const on = (from: string, to: string) => ({ start: `2026-12-29T${from}`, end: `2026-12-29T${to}`, allDay: false });
const at = (hhmm: string) => new Date(`2026-12-29T${hhmm}:00`);
const week = [27, 28, 29, 30, 31, 32, 33].map((d) => new Date(2026, 11, d));

describe('the days beside each other', () => {
  it('today is widest, days gone are narrow, and a week without today is even', () => {
    const w = dayShares(week, at('10:00'));
    expect(Math.max(...w)).toBe(w[2]);
    expect(w[0]).toBeLessThan(w[3]!);
    expect(w[6]).toBeLessThan(w[3]!);
    expect(new Set(dayShares(week, new Date(2027, 5, 1))).size).toBe(1);
    expect(dayShares([week[0]!], at('10:00'))).toEqual([1]);
  });
  it('a day and the next one cross a year', () => {
    expect(dayAndNext(new Date(2026, 11, 31)).map((d) => d.getDate())).toEqual([31, 1]);
    // Whole days, whatever hour the calendar was opened at.
    expect(dayAndNext(at('10:12')).map((d) => d.getHours())).toEqual([0, 0]);
  });
});

describe('free time in words', () => {
  const day = [on('08:40', '09:30'), on('09:30', '10:00'), on('10:30', '12:00'), on('13:00', '14:30'), on('15:00', '15:45'), on('16:00', '16:30')];
  it('says the hour at midday and when the day is free, and leaves out short waits', () => {
    const got = freeTime(day, at('10:12'));
    expect(got.gaps).toEqual([{ from: 720, to: 780, text: 'Free for an hour' }]);
    expect(got.after).toBe(`Free from ${clock('2026-12-29T16:30')}`);
  });
  it('says until when once it has begun, and nothing of what is over', () => {
    expect(freeTime(day, at('12:10')).gaps.map((g) => g.text)).toEqual([`Free until ${clock('2026-12-29T13:00')}`]);
    expect(freeTime(day, at('12:30')).gaps).toEqual([]);
    expect(freeTime(day, at('17:00'))).toEqual({ after: 'Free for the rest of the day', gaps: [] });
  });
  it('an event inside a longer one makes no free time, and a late end is not called free', () => {
    expect(freeTime([on('09:00', '17:00'), on('10:00', '11:00'), on('17:00', '23:00')], at('08:00'))).toEqual({ after: null, gaps: [] });
  });
  it('an empty day has nothing planned, and one with only an all-day event is not called free', () => {
    expect(freeTime([], at('08:00')).after).toBe('Nothing planned');
    expect(freeTime([{ start: '2026-12-29', end: '2026-12-30', allDay: true }], at('08:00')).after).toBeNull();
  });
  it('lengths read as people say them', () => {
    expect([45, 60, 90, 75, 120, 150].map(lengthWords)).toEqual(['45 minutes', 'an hour', 'an hour and a half', '1 hour 15 minutes', '2 hours', '2 and a half hours']);
  });
});

describe('all-day events in rows', () => {
  const e = (id: string) => ({ id, start: '2026-12-28', end: '2027-01-02' });
  it('one that runs over days keeps its row, and leaves its place empty for no one', () => {
    const week = e('week'), birthday = e('birthday'), trip = e('trip');
    const got = allDayLanes([[], [week], [birthday, week], [trip, week], [trip]]);
    expect(got.map((d) => d.map((x) => x?.id ?? null))).toEqual([[], ['week'], ['week', 'birthday'], ['week', 'trip'], [null, 'trip']]);
  });
});
