import { describe, expect, it } from 'vitest';
import { saidAsks } from '../common/time/said-asks';
import { withoutStamps } from './float-things';

const now = new Date(2027, 0, 5, 9, 55); // a Tuesday
const asked = (words: string) => { const { text, who } = withoutStamps(words); return { who, asks: saidAsks(text, now, now).map((a) => ({ words: words.slice(a.from, a.to), day: a.day, open: a.open, minutes: a.minutes })) }; };

describe('a time in words selected in another program', () => {
  it('is read with how long it takes', () => {
    expect(asked('Could we do Thursday at 2 instead of Wednesday? 45 minutes should be plenty.')).toEqual({ who: undefined, asks: [{ words: 'Thursday at 2', day: '2027-01-07', open: 840, minutes: 45 }] });
  });
  it('is not the time a message was sent at, and says who wrote last', () => {
    for (const words of [
      'You 9:44 AM\nCan we go through them this week?\nDana Whitfield 9:52 AM\nThursday at 2 PM?',
      'Dana Whitfield\n9:52 AM\nThursday at 2 PM?',
      'Dana Whitfield — Today at 9:52 AM\nThursday at 2 PM?',
      '[1/8/27, 9:52:10 AM] Dana Whitfield: Thursday at 2 PM?',
    ]) expect(asked(words).asks, words).toMatchObject([{ day: '2027-01-07', open: 840 }]);
    expect(asked('You 9:44 AM\nThis week?\nDana Whitfield 9:52 AM\nThursday at 2 PM?').who).toBe('Dana Whitfield');
  });
  it('keeps a time that is the answer itself', () => {
    expect(asked('Thursday\n2:00 PM\nRoom 4').asks).toMatchObject([{ open: 840 }]);
    expect(asked('See you Thursday at 2:00 PM\nBring the boards').asks).toMatchObject([{ day: '2027-01-07', open: 840 }]);
    expect(asked('Lunch on Friday?\n12:30 PM').asks).toMatchObject([{ day: '2027-01-08', open: 750 }]);
  });
  it('is none where none is asked', () => {
    expect(asked('The new menu boards came, they look great.').asks).toEqual([]);
  });
});
