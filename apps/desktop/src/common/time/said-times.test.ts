import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setLocaleForTests } from './dates';
import { lengthSaid, daysNamed, eventNameFor, eventNameFrom, saidTimes } from './said-times';

// Monday, 21 December 2026.
const said = new Date(2026, 11, 21, 21, 40);
const found = (text: string, now = said) => saidTimes(text, said, now).map((s) => [text.slice(s.from, s.to), s.start, s.end.slice(11)]);

beforeAll(() => setLocaleForTests('en-US'));
afterAll(() => setLocaleForTests(null));

describe('times said in an email', () => {
  it('finds a day with its time, in either order', () => {
    expect(found('Axion can do Thursday at 10:00 for the call.')).toEqual([['Thursday at 10:00', '2026-12-24T10:00', '10:30']].map((r) => [r[0], r[1], expect.any(String)]));
    expect(found('Lunch tomorrow, 12:30?')[0]!.slice(0, 2)).toEqual(['tomorrow, 12:30', '2026-12-22T12:30']);
    expect(found('Can we say 3pm on Friday?')[0]!.slice(0, 2)).toEqual(['3pm on Friday', '2026-12-25T15:00']);
    expect(found('See you Jan 5 at noon.')[0]!.slice(0, 2)).toEqual(['Jan 5 at noon', '2027-01-05T12:00']);
    expect(found('The review is on Thursday, December 24, 2026 at 9am')[0]!.slice(0, 2)).toEqual(['Thursday, December 24, 2026 at 9am', '2026-12-24T09:00']);
    expect(found('Booked for 12/30 at 14:00')[0]!.slice(0, 2)).toEqual(['12/30 at 14:00', '2026-12-30T14:00']);
  });
  it('reads how long it lasts', () => {
    expect(found('Tuesday 2-3pm')).toEqual([['Tuesday 2-3pm', '2026-12-22T14:00', '15:00']]);
    expect(found('Tuesday from 10 to 11:30')).toEqual([['Tuesday from 10 to 11:30', '2026-12-22T10:00', '11:30']]);
    expect(found('Tuesday 11am-1pm')).toEqual([['Tuesday 11am-1pm', '2026-12-22T11:00', '13:00']]);
  });
  it('joins a time to the day said just before, and takes each of several', () => {
    expect(found('Axion can do Wednesday. Does 10:00 work?')[0]!.slice(0, 2)).toEqual(['10:00', '2026-12-23T10:00']);
    expect(found('Tuesday at 10:00 or 14:00, or Friday at 9:00').map((r) => r.slice(0, 2))).toEqual([['Tuesday at 10:00', '2026-12-22T10:00'], ['14:00', '2026-12-22T14:00'], ['Friday at 9:00', '2026-12-25T09:00']]);
    expect(found('Wednesday at 10:00 and 15:00').map((r) => r[1])).toEqual(['2026-12-23T10:00', '2026-12-23T15:00']);
  });
  it('takes an afternoon hour for the afternoon, and a time in another zone to this one', () => {
    expect(found('Thursday at 3')[0]!.slice(0, 2)).toEqual(['Thursday at 3', '2026-12-24T15:00']);
    const utc = saidTimes('Thursday at 15:00 UTC', said, said)[0]!;
    expect(new Date(`${utc.start}:00`).getTime()).toBe(Date.UTC(2026, 11, 24, 15));
    const pacific = saidTimes('July 8 at 9am PT', said, said)[0]!;
    expect(new Date(`${pacific.start}:00`).getTime()).toBe(Date.UTC(2027, 6, 8, 16));
  });
  it('leaves alone what is not a time to come', () => {
    for (const text of ['We need 10 packs by Thursday', 'Thursday the 8 packs arrive', 'It cost $10.50 on Friday', 'We sat at 10 tables', 'last Friday at 10:00', 'On Mon, Dec 28, 2026 at 9:40 PM Sam wrote:', '> Thursday at 10:00', 'You may call at 10:00', 'Friday: 45% at 10', 'Read chapter 3:16', 'December 24 at 10:75']) expect(found(text), text).toEqual([]);
    expect(found('Thursday at 10:00', new Date(2026, 11, 26))).toEqual([]);
  });
});

describe('the event an email makes', () => {
  it('takes the subject and who wrote', () => {
    expect(eventNameFrom('Re: Fwd: Motor call', 'Sam Okafor')).toBe('Motor call with Sam');
    expect(eventNameFrom('Catch up with Sam', 'Sam Okafor')).toBe('Catch up with Sam');
    expect(eventNameFrom('', 'Sam Okafor')).toBe('Meeting with Sam');
    expect(eventNameFrom('Quote', 'sales@veltro.example')).toBe('Quote');
    expect(eventNameFrom('Lunch tomorrow?', 'Elena Costa')).toBe('Lunch with Elena');
    expect(eventNameFrom('Tomorrow?', 'Elena Costa')).toBe('Tomorrow with Elena');
    expect(eventNameFrom('Your trip confirmation: SEA to SFO, Jan 12', '')).toBe('SEA to SFO');
    expect(eventNameFrom('Sales plan for March', '')).toBe('Sales plan for March');
  });
  it('is named for the meeting when the subject is about something else', () => {
    expect(eventNameFor('Brackets and boards for the new cafe', 'Jonas Weber', 'Meeting')).toBe('Meeting with Jonas');
    expect(eventNameFor('Design review', 'Priya Nair', 'Meeting')).toBe('Design review with Priya');
    expect(eventNameFor('Quote', 'sales@veltro.example', 'Call')).toBe('Quote');
    expect(eventNameFor('Quote', 'Sam Okafor', null)).toBe('Quote with Sam');
  });
  it('a flight lasts until it arrives', () => {
    expect(found('Flight UA 1187, Tuesday, January 12, 2027. Departs Seattle 7:05 AM, arrives San Francisco 9:20 AM. Seat 14C.')).toEqual([['7:05 AM', '2027-01-12T07:05', '09:20']]);
  });
});

describe('days named without a time', () => {
  const wrote = new Date(2026, 11, 23, 20, 2);
  const named = (text: string) => daysNamed(text, wrote).map((d) => [text.slice(d.from, d.to), d.first, d.last]);
  it('a day, or several as one', () => {
    expect(named('Brackets would have to be cut on Thursday, January 7.')).toEqual([['Thursday, January 7', '2027-01-07', '2027-01-07']]);
    expect(named('The laser is booked January 4 to 6.')).toEqual([['January 4 to 6', '2027-01-04', '2027-01-06']]);
    expect(named('Away Dec 30 - Jan 2')).toEqual([['Dec 30 - Jan 2', '2026-12-30', '2027-01-02']]);
  });
  it('a time after "to" is no day, and quoted mail says nothing new', () => {
    expect(named('Call me January 4 to 6 pm')).toEqual([['January 4', '2027-01-04', '2027-01-04']]);
    expect(named('Fine.\n> See you January 4')).toEqual([]);
  });
});

describe('how long something takes', () => {
  it('is read where the words give it', () => {
    expect(['Twenty minutes is enough', 'a quick 15-minute call', 'It takes about an hour', 'half an hour would do', 'for an hour and a half', 'We need 2 hours'].map(lengthSaid)).toEqual([20, 15, 60, 30, 90, 120]);
  });
  it('is not guessed: other minutes, two lengths, and what is quoted', () => {
    expect(['in 20 minutes', 'I have 10 minutes before my train', 'we are 15 minutes late', 'a 10 minute walk', 'for 20 minutes, or for 30 minutes', '> Twenty minutes is enough', 'an hour is too long'].map(lengthSaid)).toEqual([null, null, null, null, null, null, null]);
  });
});
