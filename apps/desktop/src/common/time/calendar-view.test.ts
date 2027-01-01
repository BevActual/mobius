import { beforeEach, describe, expect, it } from 'vitest';
import type { CalendarEvent } from '@mobius/shared';
import { setLocaleForTests } from './dates';
import { endAfterStart, guestsOf, prepareWords, answerWord, answeredAs, myInvite, inviteText, parseInvitees, sameInvitees, calendarGlance, dayLabel, parseDayText, parseTimeText, allDayOn, changedSince, clock, hourLabel, daysFor, dragged, draftEnd, movedByDays, eventsInFile, eventsOn, heading, meetingLink, rangeLabel, scoped, searchEvents, isoDay, isoWeek, localDate, parseEventWords, placeDay, snapMinutes, step, weekStart, setCalendarPrefs, readCalendarPrefs, weekColumns, zoneLead, zoneHours } from './calendar-view';
import { parseWhen } from './tasks-view';

const ev = (title: string, start: string, end: string, allDay = false): CalendarEvent => ({ id: title, calendar: 'Calendar', title, start, end, allDay, location: '', notes: '', repeats: false });
const day = (text: string) => localDate(text);

describe('the days on screen', () => {
  // Monday first, as chosen in the view settings, whatever this computer's own week is.
  beforeEach(() => setCalendarPrefs({ firstDay: 1, weekends: true, weekNumbers: false, zone: '' }));
  it('starts weeks on Monday and months on the Monday before the first', () => {
    expect(isoDay(weekStart(day('2026-11-08')))).toBe('2026-11-02');
    expect(isoDay(weekStart(day('2026-11-09')))).toBe('2026-11-09');
    expect(daysFor('week', day('2026-11-12')).map(isoDay)).toEqual(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15']);
    const month = daysFor('month', day('2026-11-20'));
    expect(month.length % 7).toBe(0);
    expect(isoDay(month[0]!)).toBe('2026-10-26');
    expect(isoDay(month[month.length - 1]!)).toBe('2026-12-06');
    expect(daysFor('day', day('2026-11-20')).map(isoDay)).toEqual(['2026-11-20']);
  });

  it('shows a whole year in Year view, and steps a year at a time', () => {
    const year = daysFor('year', day('2026-11-12'));
    expect(year).toHaveLength(365);
    expect([isoDay(year[0]!), isoDay(year[364]!)]).toEqual(['2026-01-01', '2026-12-31']);
    expect(daysFor('year', day('2028-03-01'))).toHaveLength(366);
    expect(isoDay(step('year', day('2026-11-12'), 1))).toBe('2027-11-12');
    expect(isoDay(step('year', day('2028-02-29'), -1))).toBe('2027-02-28');
    expect(heading('year', day('2026-11-12'), 'en-GB')).toBe('2026');
  });

  it('numbers weeks as ISO does, Monday to Sunday', () => {
    expect(isoWeek(new Date(2026, 10, 12))).toBe(46);
    expect(isoWeek(new Date(2026, 10, 15))).toBe(46);
    expect(isoWeek(new Date(2026, 10, 16))).toBe(47);
    expect(isoWeek(new Date(2027, 0, 1))).toBe(53);
    expect(isoWeek(new Date(2026, 0, 1))).toBe(1);
  });

  it('steps by a day, a week or a month, keeping to real dates', () => {
    expect(isoDay(step('day', day('2026-11-30'), 1))).toBe('2026-12-01');
    expect(isoDay(step('week', day('2026-11-30'), -1))).toBe('2026-11-23');
    expect(isoDay(step('month', day('2026-01-31'), 1))).toBe('2026-02-28');
    expect(isoDay(step('month', day('2026-01-15'), -1))).toBe('2025-12-15');
  });

  it('names the month, or both months of a week across two', () => {
    expect(heading('month', day('2026-11-20'), 'en-GB')).toBe('November 2026');
    expect(heading('week', day('2026-11-12'), 'en-GB')).toBe('November 2026');
    expect(heading('week', day('2026-12-01'), 'en-GB')).toBe('Nov – Dec 2026');
  });
  it('names the range beside the title: a day, a week across months, a month, a year', () => {
    const year = String(new Date().getFullYear());
    const tail = (y: string) => (y === year ? '' : `, ${y}`);
    expect(rangeLabel('week', day('2026-11-18'), 'en-US')).toBe(`Nov 16 – 22${tail('2026')}`);
    expect(rangeLabel('week', day('2026-12-01'), 'en-US')).toBe(`Nov 30 – Dec 6${tail('2026')}`);
    expect(rangeLabel('day', day('2026-11-22'), 'en-US')).toBe('Sun, Nov 22');
    expect(rangeLabel('month', day('2026-11-22'), 'en-US')).toBe('November 2026');
    expect(rangeLabel('year', day('2026-11-22'), 'en-US')).toBe('2026');
    expect(heading('week', day('2026-12-31'), 'en-GB')).toBe('Dec 2026 – Jan 2027');
  });

  it('shows times as the computer keeps its clock, 24-hour or with AM and PM', () => {
    setLocaleForTests('en-GB');
    expect(clock('2026-11-12T09:05')).toBe('9:05');
    expect(clock('2026-11-12T13:30')).toBe('13:30');
    expect(hourLabel(13)).toBe('13:00');
    setLocaleForTests('en-US');
    expect(clock('2026-11-12T13:30').replace(/\s/g, ' ')).toBe('1:30 PM');
    expect(hourLabel(13).replace(/\s/g, ' ')).toBe('1 PM');
    setLocaleForTests(null);
  });
});

describe('placing events', () => {
  it('puts overlapping events side by side and the rest full width', () => {
    const placed = placeDay([ev('A', '2026-11-12T09:00', '2026-11-12T10:00'), ev('B', '2026-11-12T09:30', '2026-11-12T10:30'), ev('C', '2026-11-12T12:00', '2026-11-12T13:00'), ev('D', '2026-11-12T10:00', '2026-11-12T11:00')], day('2026-11-12'));
    const by = Object.fromEntries(placed.map((p) => [p.event.title, p]));
    expect([by.A!.column, by.B!.column, by.D!.column]).toEqual([0, 1, 0]);
    expect([by.A!.columns, by.B!.columns, by.D!.columns]).toEqual([2, 2, 2]);
    expect([by.C!.column, by.C!.columns, by.C!.top, by.C!.height]).toEqual([0, 1, 720, 60]);
  });

  it('cuts events at midnight, keeps short ones readable and leaves whole days to the top row', () => {
    const late = ev('Late', '2026-11-12T23:00', '2026-11-13T01:00');
    expect(placeDay([late], day('2026-11-12'))[0]).toMatchObject({ top: 1380, height: 60 });
    expect(placeDay([late], day('2026-11-13'))[0]).toMatchObject({ top: 0, height: 60 });
    expect(placeDay([ev('Ping', '2026-11-12T08:00', '2026-11-12T08:00')], day('2026-11-12'))[0]!.height).toBe(20);
    const long = ev('Conference', '2026-11-11T08:00', '2026-11-14T18:00');
    expect(placeDay([long], day('2026-11-12'))).toEqual([]);
    expect(allDayOn([long], day('2026-11-12')).length).toBe(1);
    expect(allDayOn([long], day('2026-11-11')).length).toBe(0);
  });

  it('lists all-day events across the days they cover', () => {
    const trip = ev('Lisbon', '2026-11-12', '2026-11-15', true);
    expect(['2026-11-11', '2026-11-12', '2026-11-14', '2026-11-15'].map((d) => allDayOn([trip], day(d)).length)).toEqual([0, 1, 1, 0]);
    const lunch = ev('Lunch', '2026-11-12T12:00', '2026-11-12T13:00');
    expect(eventsOn([lunch, trip], day('2026-11-12')).map((e) => e.title)).toEqual(['Lisbon', 'Lunch']);
  });

  it('counts a whole day when asked with the time now, so "today" at 7 pm still has its morning and not tomorrow', () => {
    const standup = ev('Standup', '2026-11-12T09:00', '2026-11-12T09:15');
    const tomorrow = ev('Gym', '2026-11-13T08:00', '2026-11-13T09:00');
    expect(eventsOn([standup, tomorrow], localDate('2026-11-12T19:00')).map((e) => e.title)).toEqual(['Standup']);
  });
  it('is the same for every day as looking through all the events', () => {
    const at = (n: number, h: number) => `${isoDay(new Date(2026, 9, 20 + n))}T${String(h).padStart(2, '0')}:00`;
    // Lengths of none, hours, over midnight, days, and years; one ends before it starts, and one has no date that can be read.
    const many = Array.from({ length: 120 }, (_, i) => ({ id: String(i), title: String(i), start: at(i % 40, i % 24), end: at((i % 40) + [0, 0, 1, 3, 700][i % 5]!, [i % 24, 23, 0, 12, 9][i % 5]!), allDay: i % 7 === 0, calendar: 'Calendar' }) as CalendarEvent);
    many.push({ ...many[0]!, id: 'back', start: at(3, 10), end: at(3, 9) }, { ...many[0]!, id: 'none', start: 'soon', end: 'later' });
    for (let n = -2; n < 50; n++) {
      const start = new Date(2026, 9, 20 + n), from = start.getTime(), to = new Date(2026, 9, 21 + n).getTime();
      const slow = many.filter((e) => { const s = localDate(e.start).getTime(), f = localDate(e.end).getTime(); return (s < to && f > from) || (s === f && s >= from && s < to); })
        .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
      expect(eventsOn(many, start).map((e) => e.id)).toEqual(slow.map((e) => e.id));
    }
  });
});

describe('a new event said in words', () => {
  // Friday 6 November 2026, 15:00.
  const now = new Date(2026, 10, 6, 15, 0);
  const said = (text: string) => parseEventWords(text, now, parseWhen);
  it('reads the day and the time in either order, a range, and a length', () => {
    expect(said('Lunch with Sam fri 1pm')).toEqual({ title: 'Lunch with Sam', start: '2026-11-13T13:00', end: '2026-11-13T14:00', allDay: false });
    expect(said('Lunch with Sam 1pm fri')).toEqual({ title: 'Lunch with Sam', start: '2026-11-13T13:00', end: '2026-11-13T14:00', allDay: false });
    expect(said('Standup tomorrow 9:30 for 15m')).toEqual({ title: 'Standup', start: '2026-11-07T09:30', end: '2026-11-07T09:45', allDay: false });
    expect(said('Dentist 12 dec at 3pm')).toEqual({ title: 'Dentist', start: '2026-12-12T15:00', end: '2026-12-12T16:00', allDay: false });
    expect(said('Workshop mon 10-12')).toEqual({ title: 'Workshop', start: '2026-11-09T10:00', end: '2026-11-09T12:00', allDay: false });
    expect(said('Call 2-3pm')).toEqual({ title: 'Call', start: '2026-11-07T14:00', end: '2026-11-07T15:00', allDay: false });
    expect(said('Review at noon for 2h')).toEqual({ title: 'Review', start: '2026-11-07T12:00', end: '2026-11-07T14:00', allDay: false });
    expect(said('Dentist Friday January 8 9:30am')).toEqual({ title: 'Dentist', start: '2027-01-08T09:30', end: '2027-01-08T10:30', allDay: false });
    expect(said('Drinks 6pm')).toEqual({ title: 'Drinks', start: '2026-11-06T18:00', end: '2026-11-06T19:00', allDay: false });
  });
  it('a day alone is all day; words with no day or time are not an event yet', () => {
    expect(said('Offsite next week')).toEqual({ title: 'Offsite', start: '2026-11-09', end: '2026-11-09', allDay: true });
    expect(said('Read chapter 12')).toBeNull();
    expect(said('Buy 2 coffees')).toBeNull();
    expect(said('fri 1pm')).toBeNull();
  });
});

describe('dragging an event', () => {
  it('moves by days and snapped minutes, keeping its length, or resizes only its end', () => {
    const e = { start: '2026-11-12T09:00', end: '2026-11-12T10:00' };
    expect(dragged(e, 1, 37, false)).toEqual({ start: '2026-11-13T09:30', end: '2026-11-13T10:30' });
    expect(dragged(e, 0, -100, false)).toEqual({ start: '2026-11-12T07:15', end: '2026-11-12T08:15' });
    expect(dragged(e, 0, 50, true)).toEqual({ start: '2026-11-12T09:00', end: '2026-11-12T10:45' });
    expect(dragged(e, 0, -120, true)).toEqual({ start: '2026-11-12T09:00', end: '2026-11-12T09:15' });
    expect(snapMinutes(608)).toBe(615);
  });
});

describe('dropping an event on another day', () => {
  it('keeps a timed event\'s time and an all-day event\'s length', () => {
    expect(movedByDays({ start: '2026-11-10T09:30', end: '2026-11-10T10:00', allDay: false }, 2)).toEqual({ start: '2026-11-12T09:30', end: '2026-11-12T10:00' });
    // Stored, an all-day event ends the day after; the editor sends its last day.
    expect(movedByDays({ start: '2026-11-10', end: '2026-11-13', allDay: true }, -1)).toEqual({ start: '2026-11-09', end: '2026-11-11' });
    expect(draftEnd({ end: '2026-11-13', allDay: true })).toBe('2026-11-12');
    expect(draftEnd({ end: '2026-11-13T10:00', allDay: false })).toBe('2026-11-13T10:00');
  });
});

describe('the event sheet day and time fields', () => {
  it('read times typed in any of the usual ways', () => {
    expect(parseTimeText('14:30')).toBe('14:30');
    expect(parseTimeText('2:30 pm')).toBe('14:30');
    expect(parseTimeText('2pm')).toBe('14:00');
    expect(parseTimeText('12am')).toBe('00:00');
    expect(parseTimeText('1430')).toBe('14:30');
    expect(parseTimeText('9')).toBe('09:00');
    expect(parseTimeText('25:00')).toBeNull();
    expect(parseTimeText('soon')).toBeNull();
  });
  it('read days typed as dates or words, and as the sheet shows them', () => {
    const now = new Date(2026, 10, 11, 9);
    expect(parseDayText('2026-11-12', now, parseWhen)).toBe('2026-11-12');
    expect(parseDayText('tomorrow', now, parseWhen)).toBe('2026-11-12');
    expect(parseDayText('fri', now, parseWhen)).toBe('2026-11-13');
    expect(parseDayText(dayLabel('2026-12-03'), now, parseWhen)).toBe('2026-12-03');
    expect(parseDayText('whenever', now, parseWhen)).toBeNull();
  });
});

describe('what Mobius changed in a calendar file', () => {
  const file = (body: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body}END:VCALENDAR\r\n`;
  const event = (uid: string, title: string, start: string) => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART:${start}\r\nSUMMARY:${title}\r\nBEGIN:VALARM\r\nSUMMARY:Alarm\r\nEND:VALARM\r\nEND:VEVENT\r\n`;
  const at = (id: string, title: string, start: string, repeats = false): CalendarEvent => ({ ...ev(title, start, start), id, repeats });
  it('finds events added, moved or renamed, soonest first, and leaves the rest', () => {
    const before = file(event('a', 'Standup', '20261112T090000') + event('b', 'Lunch\\, with Sam', '20261113T120000') + event('c', 'Gym', '20261114T180000'));
    const now = [at('c', 'Gym', '2026-11-14T18:00'), at('a', 'Standup', '2026-11-12T10:00'), at('b', 'Lunch, with Sam', '2026-11-13T12:00'), at('d', 'Kickoff', '2026-11-19T09:00')];
    expect(changedSince(before, now).map((e) => e.id)).toEqual(['a', 'd']);
    expect(changedSince(before, [at('c', 'Gym class', '2026-11-14T18:00')]).map((e) => e.id)).toEqual(['c']);
  });
  it('counts every event in a file the turn made, and a repeating one once', () => {
    expect(changedSince(null, [at('r', 'Run', '2026-11-12T07:00', true), at('r', 'Run', '2026-11-13T07:00', true)]).map((e) => e.start)).toEqual(['2026-11-12T07:00']);
    const before = file(event('r', 'Run', '20261101T070000'));
    expect(changedSince(before, [at('r', 'Run', '2026-11-12T07:00', true)])).toEqual([]);
  });
  it('reads folded lines and all-day dates', () => {
    const before = file('BEGIN:VEVENT\r\nUID:t\r\nDTSTART;VALUE=DATE:20261112\r\nSUMMARY:A long\r\n  trip\r\nEND:VEVENT\r\n');
    expect(eventsInFile(before).get('t')).toEqual({ title: 'A long trip', start: '20261112' });
    expect(changedSince(before, [{ ...at('t', 'A long trip', '2026-11-12'), allDay: true }])).toEqual([]);
  });
});

describe('searching events', () => {
  const at = (id: string, title: string, start: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({ ...ev(title, start, start), id, ...extra });
  const today = day('2026-11-12');
  it('matches every word in the title, place or notes, each event once at its next time', () => {
    const events = [
      at('a', 'Crash test', '2026-11-15T09:00', { location: 'Northfield sled' }),
      at('r', 'Standup', '2026-11-10T09:30', { repeats: true }), at('r', 'Standup', '2026-11-13T09:30', { repeats: true }), at('r', 'Standup', '2026-11-14T09:30', { repeats: true }),
      at('b', 'Motor call', '2026-11-11T10:00', { notes: 'Ask Sam about the sled' }),
      at('c', 'Lunch', '2026-11-12T12:30'),
    ];
    expect(searchEvents(events, 'sled', today).map((e) => e.id)).toEqual(['b', 'a']);
    expect(searchEvents(events, 'SLED north', today).map((e) => e.id)).toEqual(['a']);
    expect(searchEvents(events, 'standup', today).map((e) => e.start)).toEqual(['2026-11-13T09:30']);
    expect(searchEvents(events, '  ', today)).toEqual([]);
  });
  it('shows a past repeating event by its latest time', () => {
    const past = [at('r', 'Retro', '2026-10-01T16:00', { repeats: true }), at('r', 'Retro', '2026-10-15T16:00', { repeats: true })];
    expect(searchEvents(past, 'retro', today).map((e) => e.start)).toEqual(['2026-10-15T16:00']);
  });
});

describe('the Glance in the Mobius panel', () => {
  const events = [
    ev('Stand-up', '2026-11-14T09:00', '2026-11-14T09:30'),
    ev('Supplier call', '2026-11-14T10:30', '2026-11-14T11:30'),
    ev('Workshop', '2026-11-14T11:00', '2026-11-14T12:00'),
    ev('Drinks', '2026-11-14T17:30', '2026-11-14T19:00'),
    ev('Offsite', '2026-11-14', '2026-11-15', true),
    ev('Tomorrow', '2026-11-15T10:00', '2026-11-15T11:00'),
  ];
  it('counts what is still to come, names when the next starts, and adds up the free time to the end of the working day', () => {
    // At 10:00: the call and workshop overlap (10:30 to 12:00 busy) and drinks take 17:30 to 18:00, so 8 hours less 2 are free.
    expect(calendarGlance(events, day('2026-11-14T10:00'))).toEqual([
      { label: 'Still to come', value: '3' },
      { label: 'Next', value: clock('2026-11-14T10:30') },
      { label: 'Free time', value: '6 h' },
    ]);
  });
  it('counts an event under way, and says so when nothing else starts today', () => {
    expect(calendarGlance(events, day('2026-11-14T17:45'))).toEqual([
      { label: 'Still to come', value: '1' },
      { label: 'Next', value: 'Nothing' },
      { label: 'Free time', value: '0 m' },
    ]);
  });
  it('says plainly when nothing else is on today, without counting zero', () => {
    expect(calendarGlance(events, day('2026-11-14T19:30'))).toEqual([
      { label: 'Next', value: 'Nothing else' },
      { label: 'Free time', value: null },
    ]);
  });
  it('leaves out the free time once the working day is over', () => {
    expect(calendarGlance(events, day('2026-11-14T19:30')).find((f) => f.label === 'Free time')!.value).toBeNull();
  });
});

describe('who is invited', () => {
  const on = [{ name: 'Ana Silva', email: 'ana@example.com', status: 'accepted' as const }, { name: '', email: 'rui@example.com', status: 'needs-action' as const }];
  it('shows the people and reads the field back, keeping answers', () => {
    expect(inviteText(on)).toBe('Ana Silva <ana@example.com>, rui@example.com');
    expect(parseInvitees('ana@example.com, "Mia Ko" <mia@example.com>; nope, Ana <ANA@example.com>', on)).toEqual([
      { name: 'Ana Silva', email: 'ana@example.com', status: 'accepted' },
      { name: 'Mia Ko', email: 'mia@example.com' },
    ]);
    expect(sameInvitees(parseInvitees(inviteText(on), on), on)).toBe(true);
    expect(sameInvitees([{ email: 'x@example.com' }], on)).toBe(false);
    expect(answerWord('declined')).toBe('not going');
    expect(answerWord('needs-action')).toBe('');
  });
});

describe('quick event with a place', () => {
  const now = new Date(2026, 10, 21, 10, 0);
  it('takes a place said last after a time', async () => {
    const { parseEventWithPlace } = await import('./calendar-view');
    const { parseWhen } = await import('./tasks-view');
    expect(parseEventWithPlace('Lunch with Priya fri 1pm at Dock 2', now, parseWhen)).toMatchObject({ title: 'Lunch with Priya', location: 'Dock 2' });
    expect(parseEventWithPlace('Dentist tomorrow at 3pm', now, parseWhen)).toMatchObject({ title: 'Dentist' });
    expect(parseEventWithPlace('Dentist tomorrow at 3pm', now, parseWhen)?.location).toBeUndefined();
    expect(parseEventWithPlace('Lunch at noon', now, parseWhen)?.location).toBeUndefined();
    expect(parseEventWithPlace('Offsite next week in Lisbon', now, parseWhen)).toMatchObject({ title: 'Offsite', location: 'Lisbon', allDay: true });
  });
});

describe('meetingLink', () => {
  it('finds a video meeting link in the place or notes, and nothing else', () => {
    expect(meetingLink('Room 4\nJoin at https://meet.google.com/abc-defg-hij today')).toBe('https://meet.google.com/abc-defg-hij');
    expect(meetingLink('https://us02web.zoom.us/j/123?pwd=x')).toBe('https://us02web.zoom.us/j/123?pwd=x');
    expect(meetingLink('Agenda at https://example.com/doc')).toBeNull();
    expect(meetingLink('Room 4')).toBeNull();
  });
});

describe('scoped', () => {
  const series = { ...ev('Standup', '2026-11-09T15:00', '2026-11-09T15:30'), id: 's', repeats: true, repeat: 'weekly', occurrence: '2026-11-09T09:00' };
  const moved = { start: '2026-11-09T16:00', end: '2026-11-09T16:30', repeat: 'daily' };
  it('says which time and which times, as the series has it', () => {
    expect(scoped(series, moved, 'one')).toEqual({ start: '2026-11-09T16:00', end: '2026-11-09T16:30', scope: 'one', occurrence: '2026-11-09T09:00' });
    expect(scoped(series, moved, 'following')).toEqual({ ...moved, scope: 'following', occurrence: '2026-11-09T09:00' });
  });
  it('moves every time by as much for all events, from the time shown', () => {
    expect(scoped(series, moved, 'all')).toEqual({ ...moved, occurrence: '2026-11-09T15:00' });
    expect(scoped(series, { title: 'Sync' }, 'all')).toEqual({ title: 'Sync' });
  });
  it('leaves an event that does not repeat alone', () => {
    expect(scoped(ev('Lunch', '2026-11-09T12:00', '2026-11-09T13:00'), moved, 'one')).toEqual(moved);
  });
});

describe('answering an invitation (Going?)', () => {
  const rui = { name: 'Rui', email: 'rui@example.com', status: 'accepted' as const };
  const ana = { name: 'Ana', email: 'Ana@Example.com', status: 'needs-action' as const };
  it('finds the person on an invitation someone else sent, by any of their addresses', () => {
    expect(myInvite({ attendees: [rui, ana], organizer: rui }, ['ana@example.com'])).toEqual(ana);
    expect(myInvite({ attendees: [rui, ana], organizer: { ...ana } }, ['ana@example.com'])).toBeNull();
    expect(myInvite({ attendees: [rui], organizer: rui }, ['ana@example.com'])).toBeNull();
    expect(myInvite({ attendees: [rui, ana], organizer: rui }, [])).toBeNull();
  });
  it('changes only their answer', () => {
    expect(answeredAs([rui, ana, { name: '', email: 'sam@example.com', status: '' }], 'ana@example.com', 'tentative')).toEqual([
      { name: 'Rui', email: 'rui@example.com', status: 'accepted' },
      { name: 'Ana', email: 'Ana@Example.com', status: 'tentative' },
      { name: '', email: 'sam@example.com' },
    ]);
  });
});

describe('Calendar view settings', () => {
  beforeEach(() => setCalendarPrefs({ firstDay: 1, weekends: true, weekNumbers: false, zone: '' }));
  it('starts the week on the chosen day, in Week, Month and the week heading', () => {
    setCalendarPrefs({ firstDay: 0 });
    expect(isoDay(weekStart(day('2026-11-12')))).toBe('2026-11-08');
    expect(isoDay(daysFor('month', day('2026-11-20'))[0]!)).toBe('2026-11-01');
    setCalendarPrefs({ firstDay: 6 });
    expect(isoDay(weekStart(day('2026-11-12')))).toBe('2026-11-07');
    expect(isoDay(weekStart(day('2026-11-12'), 1))).toBe('2026-11-09');
  });
  it('hides weekends from Week and Month, but not from the mini month or Year', () => {
    setCalendarPrefs({ weekends: false });
    expect(daysFor('week', day('2026-11-12')).map(isoDay)).toEqual(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13']);
    const month = daysFor('month', day('2026-11-20'));
    expect(month.length % 5).toBe(0);
    expect(month.some((d) => d.getDay() === 0 || d.getDay() === 6)).toBe(false);
    expect(weekColumns()).toBe(5);
    expect(daysFor('month', day('2026-11-20'), true).length % 7).toBe(0);
    expect(heading('week', day('2026-11-12'), 'en-GB')).toBe('November 2026');
  });
  it('reads stored settings, keeping only what it understands', () => {
    const usual = { length: 60, workStart: 540, workEnd: 1020, workDays: [1, 2, 3, 4, 5] };
    expect(readCalendarPrefs(null)).toEqual({ firstDay: null, weekends: true, weekNumbers: false, zone: '', ...usual });
    expect(readCalendarPrefs('{"firstDay":3,"weekends":false,"weekNumbers":true,"zone":"Nowhere/Here"}')).toEqual({ firstDay: null, weekends: false, weekNumbers: true, zone: '', ...usual });
    expect(readCalendarPrefs('{"firstDay":0,"zone":"Europe/London"}')).toMatchObject({ firstDay: 0, zone: 'Europe/London' });
    expect(readCalendarPrefs('not json').weekends).toBe(true);
  });
  it('reads a second time zone against this computer, half hours included', () => {
    const at = new Date(2026, 6, 1, 12);
    expect(zoneLead('Asia/Kolkata', at) - zoneLead('UTC', at)).toBe(330);
    expect(zoneLead('America/New_York', at) - zoneLead('UTC', at)).toBe(-240);
    expect(zoneLead('America/New_York', new Date(2026, 0, 15, 12)) - zoneLead('UTC', new Date(2026, 0, 15, 12))).toBe(-300);
    const kolkata = zoneHours('Asia/Kolkata', new Date(2026, 6, 1));
    expect(kolkata).toHaveLength(24);
    expect(kolkata.every((h) => /:30/.test(h))).toBe(true);
  });
});

describe('new events and working hours', () => {
  it('keeps a known length and real working hours, else the usual ones', async () => {
    const { readCalendarPrefs, offHours } = await import('./calendar-view');
    expect(readCalendarPrefs('{"length":30,"workStart":480,"workEnd":1020,"workDays":[1,2,3,4]}')).toMatchObject({ length: 30, workStart: 480, workEnd: 1020, workDays: [1, 2, 3, 4] });
    expect(readCalendarPrefs('{"length":7,"workStart":1020,"workEnd":480,"workDays":[9]}')).toMatchObject({ length: 60, workStart: 540, workEnd: 1020, workDays: [1, 2, 3, 4, 5] });
    const p = { workStart: 540, workEnd: 1020, workDays: [1, 2, 3, 4, 5] };
    expect([offHours(1, 539, p), offHours(1, 540, p), offHours(1, 1019, p), offHours(1, 1020, p), offHours(0, 700, p)]).toEqual([true, false, false, true, true]);
  });
});

describe('an event\'s menu', () => {
  it('emails everyone else on it, once each', () => {
    const rui = { name: 'Rui', email: 'rui@example.com', status: 'accepted' as const };
    const ana = { name: 'Ana', email: 'ana@example.com', status: 'needs-action' as const };
    expect(guestsOf({ attendees: [ana, rui, { ...rui, email: 'RUI@example.com' }], organizer: rui }, ['Ana@example.com'])).toEqual([rui]);
    expect(guestsOf({}, [])).toEqual([]);
  });
  it('names the task to prepare', () => expect(prepareWords(' Budget  review ')).toBe('Prepare for Budget review'));
});

describe('an event whose start time is moved', () => {
  const at = (day: string, minutes: number) => ({ day, minutes });
  it('keeps its length, also over midnight and back', () => {
    // 11 PM to 12 AM the next day, begun at 10 AM instead: an hour, not fourteen.
    expect(endAfterStart(at('2026-12-29', 1380), at('2026-12-30', 0), 600)).toEqual(at('2026-12-29', 660));
    expect(endAfterStart(at('2026-12-29', 600), at('2026-12-29', 690), 840)).toEqual(at('2026-12-29', 930));
    expect(endAfterStart(at('2026-12-29', 600), at('2026-12-29', 690), 1410)).toEqual(at('2026-12-30', 60));
  });
  it('and one that ends before it begins is left for the person to put right', () => {
    expect(endAfterStart(at('2026-12-29', 600), at('2026-12-29', 540), 480)).toEqual(at('2026-12-29', 540));
  });
});
