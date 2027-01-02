import { describe, expect, it } from 'vitest';
import { askedBy, marksIn, taskAbout, toDo } from './mail-days';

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
    expect(askedBy(text, day, SAID)).toBe('Send the headcount');
    const middle = 'By Friday we need the signed form. Thanks';
    expect(askedBy(middle, marksIn(middle, SAID, SAID)[0]!, SAID)).toBe('By Friday we need the signed form');
  });
  it('are named as a task is written, and keep their words where they ask in no such way', () => {
    const ruth = 'Thanks.\n\nAnd could you send me the deck by Monday evening?\n\nRuth';
    expect(askedBy(ruth, marksIn(ruth, SAID, SAID)[0]!, SAID)).toBe('Send the deck');
    expect(['Please sign the form.', 'Could you please let me know?', 'We need you to call the bank', 'Would you mind sending the plan?', 'The form is due', 'Can you send Ana the plan, please?'].map(toDo))
      .toEqual(['Sign the form', 'Let me know', 'Call the bank', 'Would you mind sending the plan?', 'The form is due', 'Send Ana the plan']);
  });
  it('and times take the length the email gives', () => {
    const at = (t: string) => marksIn(t, SAID, SAID).flatMap((m) => ('time' in m ? [`${m.time.start.slice(8)} ${m.time.end.slice(11)}`] : []));
    expect(at('Could you show them? Twenty minutes is\nenough. Tuesday at 10 works for us.')).toEqual(['22T10:00 10:20']);
    expect(at('Tuesday at 10 to 11, a 20 minute call')).toEqual(['22T10:00 11:00']);
    expect(at('I am free on Thursday after 3.')).toEqual(['24T15:00 16:00']);
    expect(at('I am free on Thursday after 3 days away.')).toEqual([]);
  });
  it('give a task about the whole email its day', () => {
    expect(taskAbout('Re: Fwd: Terrace lunch', text, SAID, SAID)).toEqual({ words: 'Terrace lunch', due: '2026-12-23' });
    expect(taskAbout('Hello', 'Just hello.', SAID, SAID)).toEqual({ words: 'Hello', due: null });
  });
});
