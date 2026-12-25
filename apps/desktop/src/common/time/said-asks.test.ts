import { describe, expect, it } from 'vitest';
import type { CalendarEvent } from '@mobius/shared';
import { roomFor, saidAsks } from './said-asks';

const now = new Date(2026, 11, 23, 9, 10);
const asks = (text: string, at = now) => saidAsks(text, at, at).map((a) => ({ words: text.slice(a.from, a.to), day: a.day, open: a.open, minutes: a.minutes, exact: a.exact }));
const event = (title: string, start: string, end: string, day = '2026-12-23') => ({ id: title, calendar: 'Work', title, start: `${day}T${start}`, end: `${day}T${end}`, allDay: false, location: '', notes: '', repeats: false }) as CalendarEvent;

describe('Time asked for in a message', () => {
  it('knows a part of the day, and how long', () => {
    expect(asks('Got 10 minutes after lunch to go over the plan?')).toEqual([{ words: 'after lunch', day: '2026-12-23', open: 780, minutes: 10, exact: false }]);
    expect(asks('Free for half an hour tomorrow morning?')).toMatchObject([{ words: 'tomorrow morning', day: '2026-12-24', minutes: 30 }]);
  });
  it('knows a time of the clock, today when no day is named', () => {
    expect(asks('Can you do 3pm?')).toMatchObject([{ words: '3pm', day: '2026-12-23', open: 900, exact: true }]);
    expect(asks('How about tomorrow at 10:30?')).toMatchObject([{ day: '2026-12-24', open: 630, exact: true }]);
  });
  it('leaves alone what is not asked, and what is over', () => {
    expect(asks('We talked after lunch and it went well.')).toEqual([]);
    expect(asks('The build ran at 3pm.')).toEqual([]);
    expect(asks('Got time this morning?', new Date(2026, 11, 23, 15, 0))).toEqual([]);
  });
});

describe('Room in the day for it', () => {
  const day = [event('Lunch with Sam', '12:15', '13:15'), event('Design review', '14:00', '15:30')];
  const one = (text: string, events = day) => roomFor(saidAsks(text, now, now)[0]!, events, now);
  it('after lunch is after the lunch in Calendar', () => {
    expect(one('Got 10 minutes after lunch?')).toMatchObject({ start: '2026-12-23T13:15', end: '2026-12-23T13:25', clash: null, after: { title: 'Lunch with Sam' } });
    expect(one('Got 10 minutes after lunch?', [])).toMatchObject({ start: '2026-12-23T13:00', after: null });
  });
  it('a time that is taken gives what is on then, and the next one free', () => {
    expect(one('Can you do 2:30pm for 30 minutes?')).toMatchObject({ start: '2026-12-23T15:30', clash: { title: 'Design review' } });
    expect(one('Can you do 4pm?')).toMatchObject({ start: '2026-12-23T16:00', clash: null });
  });
  it('a full day has none', () => {
    expect(one('Free this afternoon?', [event('Offsite', '09:00', '18:00')])).toMatchObject({ start: null, clash: { title: 'Offsite' } });
  });
});
