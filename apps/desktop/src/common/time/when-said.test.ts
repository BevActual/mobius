import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setLocaleForTests } from './dates';
import { eventRepeat, parseEventWithPlace, parseEventWords } from './calendar-view';
import { parseWhen, parseWhenAndTime } from './tasks-view';

const now = new Date(2026, 11, 23, 15, 0); // Wednesday 23 December 2026, afternoon
beforeAll(() => setLocaleForTests('en-US'));
afterAll(() => setLocaleForTests(null));

const when = (text: string) => { const s = parseWhenAndTime(text, now); return s && [s.text, s.due, s.time, s.repeat].filter((x) => x !== undefined).join(' | '); };
const event = (text: string, on?: string) => { const s = parseEventWords(text, now, parseWhen, on); return s && [s.title, s.start, s.end, s.repeat].filter((x) => x !== undefined).join(' | '); };

describe('repeats said in words', () => {
  it('reads every day, week, chosen days and every other, with a time or a first day', () => {
    expect(when('Water plants every Sunday')).toBe('Water plants | 2026-12-27 | sun');
    expect(when('Bins out every wed')).toBe('Bins out | 2026-12-23 | wed');
    expect(when('Stretch every day at 8am')).toBe('Stretch | 2026-12-23 | 08:00 | day');
    expect(when('Stand-up every weekday 9:30')).toBe('Stand-up | 2026-12-23 | 09:30 | weekday');
    expect(when('Gym every mon, wed and fri')).toBe('Gym | 2026-12-23 | mon, wed, fri');
    expect(when('Water plants on Sundays')).toBe('Water plants | 2026-12-27 | sun');
    expect(when('Change filter every 3 months')).toBe('Change filter | 2026-12-23 | 3 months');
    expect(when('Payroll every other friday')).toBe('Payroll | 2026-12-25 | 2 weeks');
    expect(when('Pay rent every month on the 1st')).toBe('Pay rent | 2027-01-01 | month');
    expect(when('Pay rent on the 1st of every month')).toBe('Pay rent | 2027-01-01 | month');
    expect(when('Pay rent jan 5 every month')).toBe('Pay rent | 2027-01-05 | month');
    expect(when('Mum’s birthday every year on march 3')).toBe('Mum’s birthday | 2027-03-03 | year');
  });
  it('leaves words that are not a repeat', () => {
    expect(when('Thank every volunteer')).toBeNull();
    expect(when('every Sunday')).toBeNull();
    expect(when('Read every page')).toBeNull();
  });
  it('makes an event repeat, starting the next time it comes', () => {
    expect(event('Book club every Tuesday 7pm')).toBe('Book club | 2026-12-29T19:00 | 2026-12-29T20:00 | weekly');
    expect(event('Standup every weekday 9:30 for 15m')).toBe('Standup | 2026-12-24T09:30 | 2026-12-24T09:45 | weekdays');
    expect(event('Class every wed 9am')).toBe('Class | 2026-12-30T09:00 | 2026-12-30T10:00 | weekly');
    expect(event('Gym every mon and wed 6pm')).toBe('Gym | 2026-12-23T18:00 | 2026-12-23T19:00 | FREQ=WEEKLY;BYDAY=MO,WE');
    expect(eventRepeat('2 weeks')).toBe('biweekly');
    expect(eventRepeat('3 months')).toBe('FREQ=MONTHLY;INTERVAL=3');
  });
});

describe('dates said in other ways', () => {
  it('reads 1/20 as this computer writes dates', () => {
    expect(when('Book flights 1/20')).toBe('Book flights | 2027-01-20');
    expect(when('Renew passport 1/20/28')).toBe('Renew passport | 2028-01-20');
    expect(when('Dinner 20/1')).toBe('Dinner | 2027-01-20');
    expect(when('Shop open 24/7')).toBeNull();
    expect(when('Pay 13/13')).toBeNull();
    setLocaleForTests('en-GB');
    expect(when('Book flights 2/1')).toBe('Book flights | 2027-01-02');
    setLocaleForTests('en-US');
    expect(event('Flight 1/12 7:05am')).toBe('Flight | 2027-01-12T07:05 | 2027-01-12T08:05');
  });
  it('reads the end of a week, month and year, the 15th, and days with a name', () => {
    expect(when('Send invoice end of month')).toBe('Send invoice | 2026-12-31');
    expect(when('Send invoice by the end of next month')).toBe('Send invoice | 2027-01-31');
    expect(when('Report end of week')).toBe('Report | 2026-12-25');
    expect(when('Pay rent on the 15th')).toBe('Pay rent | 2027-01-15');
    expect(event('Mom arrives Christmas day')).toBe('Mom arrives | 2026-12-25 | 2026-12-25');
    expect(event('Party new year\'s eve 9pm')).toBe('Party | 2026-12-31T21:00 | 2026-12-31T22:00');
    expect(when('Buy presents for Christmas')).toBeNull();
    expect(when('Sing about Christmas')).toBeNull();
    expect(when('Extend visa until friday')).toBeNull();
  });
  it('reads a time before the day as well', () => {
    expect(when('Call Sam 3pm tomorrow')).toBe('Call Sam | 2026-12-24 | 15:00');
  });
});

describe('several days', () => {
  it('an event lasts from one to the other; a task keeps the words', () => {
    expect(event('Trip Jan 5 to Jan 9')).toBe('Trip | 2027-01-05 | 2027-01-09');
    expect(event('Trip Jan 5-9')).toBe('Trip | 2027-01-05 | 2027-01-09');
    expect(event('Trip from 1/5 - 1/9')).toBe('Trip | 2027-01-05 | 2027-01-09');
    expect(event('Ski dec 28 to jan 3')).toBe('Ski | 2026-12-28 | 2027-01-03');
    expect(event('Conference thu to mon')).toBe('Conference | 2026-12-24 | 2026-12-28');
    expect(event('Trip Jan 5 for 4 days')).toBe('Trip | 2027-01-05 | 2027-01-08');
    expect(event('Holiday dec 20 to dec 30')).toBe('Holiday | 2026-12-20 | 2026-12-30');
    expect(when('Trip Jan 5 to Jan 9')).toBeNull();
  });
  it('hours stay hours', () => {
    expect(event('Coffee with Ana tomorrow 10-10:30')).toBe('Coffee with Ana | 2026-12-24T10:00 | 2026-12-24T10:30');
    expect(event('Workshop jan 5 10-12')).toBe('Workshop | 2027-01-05T10:00 | 2027-01-05T12:00');
  });
  it('a time alone is on the day of the event being made', () => {
    expect(event('Dentist 9am', '2027-02-02')).toBe('Dentist | 2027-02-02T09:00 | 2027-02-02T10:00');
  });
  it('reads a place after it', () => {
    expect(parseEventWithPlace('Book club every Tuesday 7pm at Dock 2', now, parseWhen)).toMatchObject({ title: 'Book club', repeat: 'weekly', location: 'Dock 2' });
  });
});

describe('a day of the week said with a date', () => {
  const after = new Date(2026, 11, 30, 9, 0); // Wednesday 30 December 2026
  const said = (text: string, at = after) => { const s = parseWhen(text, at); return s && [s.due, s.to, s.gone && 'gone', s.odd].filter(Boolean).join(' | '); };
  it('tells the year: the day just gone when it fits', () => {
    expect(said('Call Sam on Monday December 28')).toBe('2026-12-28 | gone');
    expect(said('Call Sam Mon, 12/28')).toBe('2026-12-28 | gone');
    expect(said('Call Sam Monday December 28', new Date(2027, 0, 2))).toBe('2026-12-28 | gone');
    expect(said('Call Sam Tuesday December 28')).toBe('2027-12-28');
    expect(said('Call Sam December 28')).toBe('2027-12-28');
    expect(said('Call Sam Friday January 1')).toBe('2027-01-01');
    expect(said('Call Sam Monday, December 28, 2026')).toBe('2026-12-28 | gone');
  });
  it('says so when the two do not match', () => {
    expect(said('Call Sam Friday December 28')).toBe('2027-12-28 | December 28, 2027 is a Tuesday');
    expect(said('Call Sam Monday January 1, 2027')).toBe('2027-01-01 | January 1, 2027 is a Friday');
  });
  it('of a span', () => {
    expect(said('Trip Mon Dec 28 to Wed Dec 30')).toBe('2026-12-28 | 2026-12-30 | gone');
    expect(said('Trip Mon Dec 28 to Dec 29')).toBe('2026-12-28 | 2026-12-29 | gone');
    expect(said('Trip Mon Dec 28 to Jan 2')).toBe('2026-12-28 | 2027-01-02 | gone');
    expect(said('Trip Dec 28 to Jan 2')).toBe('2026-12-28 | 2027-01-02');
  });
  it('is the day of an event', () => {
    expect(parseEventWords('Call Sam on Monday December 28 at 10am', after, parseWhen)).toMatchObject({ start: '2026-12-28T10:00', gone: true });
  });
});
