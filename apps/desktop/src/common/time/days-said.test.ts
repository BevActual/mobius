import { describe, expect, it } from 'vitest';
import { daysSaid, taskSaid } from './days-said';

// A Thursday.
const said = new Date(2026, 11, 24, 15, 0);
const found = (text: string) => daysSaid(text, said).map((d) => [text.slice(d.from, d.to), d.due, ...(d.time ? [d.time] : [])]);

describe('daysSaid', () => {
  it('finds a deadline in the middle of what someone wrote', () => {
    expect(found('Could you send a quote by Monday, December 28? Thanks')).toEqual([['by Monday, December 28', '2026-12-28']]);
    expect(found('The form is due Jan 6 and the fee by the 15th.')).toEqual([['due Jan 6', '2027-01-06'], ['by the 15th', '2027-01-15']]);
    expect(found('We need it by the end of the month, or by Dec. 30 at 3pm if you can')).toEqual([['by the end of the month', '2026-12-31'], ['by Dec. 30 at 3pm', '2026-12-30', '15:00']]);
    expect(found('Please reply by 5pm tomorrow so I can book')).toEqual([['by 5pm tomorrow', '2026-12-25', '17:00']]);
  });
  it('reads on over the end of a line, where mail breaks it', () => {
    expect(found('We need the signed copy by\nMonday,\nDecember 28 at noon or so.\nFriday is out.')).toEqual([['by\nMonday,\nDecember 28', '2026-12-28']]);
  });
  it('takes the day before for "before"', () => {
    expect(found('Let me know before Tuesday please')).toEqual([['before Tuesday', '2026-12-28']]);
    expect(found('Call before today')).toEqual([]);
  });
  it('leaves days that are only mentioned, other uses of the words, and quoted mail', () => {
    expect(found('We met on Friday. Lunch tomorrow? Stand by the door, made by Sam, by May I mean her.')).toEqual([]);
    expect(found('Sure.\nOn Mon, Dec 21, 2026 Sam wrote:\n> by Friday please')).toEqual([]);
    expect(found('Stand by\n\nMonday')).toEqual([]);
  });
});

describe('taskSaid', () => {
  it('makes one task of a message, with its day from when it was sent', () => {
    expect(taskSaid('Can you send me the plate drawing for the cafe by Tuesday?', said)).toEqual([{ text: 'Can you send me the plate drawing for the cafe?', due: '2026-12-29' }]);
    expect(taskSaid('Can you send it by Tuesday so I can cut?\nThanks', said)).toEqual([{ text: 'Can you send it by Tuesday so I can cut? Thanks', due: '2026-12-29' }]);
    expect(taskSaid('Send it by 3pm.', said)).toEqual([{ text: 'Send it', due: '2026-12-24', time: '15:00' }]);
    expect(taskSaid('Nice work', said)).toEqual([{ text: 'Nice work', due: null }]);
    expect(taskSaid(' … ', said)).toEqual([]);
  });
  it('makes one for each line of a list in it', () => {
    expect(taskSaid('Before we open:\n- paint the door by Friday\n- order plates\nThanks!', said)).toEqual([{ text: 'paint the door', due: '2026-12-25' }, { text: 'order plates', due: null }]);
  });
  it('keeps a long message short, whole words only', () => {
    const [task] = taskSaid(`${'word '.repeat(80)}by Friday`, said);
    expect(task!.text.length).toBeLessThanOrEqual(200);
    expect(task).toMatchObject({ due: '2026-12-25' });
    expect(task!.text.endsWith('word…')).toBe(true);
  });
});
