import { describe, expect, it } from 'vitest';
import { askedBy, marksIn, taskAbout } from './mail-days';

const SAID = new Date(2026, 11, 21, 9, 0); // A Monday.
const text = 'Hi Ana,\n\nThe terrace is held for us. Could you send me the\nheadcount by Wednesday? We meet on Tuesday at 10:00.\n\nRui';

describe('deadlines in an email', () => {
  it('are underlined beside the times, in order', () => {
    expect(marksIn(text, SAID, SAID).map((m) => [text.slice(m.from, m.to), 'day' in m ? m.day.due : 'time'])).toEqual([['by Wednesday', '2026-12-23'], [expect.stringContaining('Tuesday at 10:00'), 'time']]);
  });
  it('are left alone once gone by', () => {
    expect(marksIn(text, SAID, new Date(2027, 0, 5))).toEqual([]);
  });
  it('ask for what their sentence says, without the day', () => {
    const day = marksIn(text, SAID, SAID)[0]!;
    expect(askedBy(text, day, SAID)).toBe('Could you send me the headcount?');
    const middle = 'By Friday we need the signed form. Thanks';
    expect(askedBy(middle, marksIn(middle, SAID, SAID)[0]!, SAID)).toBe('By Friday we need the signed form');
  });
  it('give a task about the whole email its day', () => {
    expect(taskAbout('Re: Fwd: Terrace lunch', text, SAID, SAID)).toEqual({ words: 'Terrace lunch', due: '2026-12-23' });
    expect(taskAbout('Hello', 'Just hello.', SAID, SAID)).toEqual({ words: 'Hello', due: null });
  });
});
