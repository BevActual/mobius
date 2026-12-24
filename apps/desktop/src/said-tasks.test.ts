import { describe, expect, it } from 'vitest';
import type { TaskItem } from '@mobius/shared';
import { addedIn, madeWords, tasksSaid } from './said-tasks';

// A Thursday.
const now = new Date(2026, 11, 24, 15, 0);

describe('tasksSaid', () => {
  it('makes one task of each line, with its day', () => {
    expect(tasksSaid('Print the invitation\nAsk Mia to bring lights\nCall Ruth about the brackets by January 7', now)).toEqual([
      { text: 'Print the invitation', due: null },
      { text: 'Ask Mia to bring lights', due: null },
      { text: 'Call Ruth about the brackets', due: '2027-01-07' },
    ]);
  });
  it('leaves out what marks a list, and lines already ticked', () => {
    const text = '- [ ] Buy paint\n* [x] Buy brushes\n1. Sand the door\n• Rinse\n☐ Dry\n☑ Wash\n[] Hang it\n> - Quoted\n\n---\n- [ ]\n';
    expect(tasksSaid(text, now).map((t) => t.text)).toEqual(['Buy paint', 'Sand the door', 'Rinse', 'Dry', 'Hang it', 'Quoted']);
  });
  it('keeps words that only look like marks', () => {
    expect(tasksSaid('3 eggs\nA new door\n-5 degrees outside\nCheck [x] marks the spot', now).map((t) => t.text)).toEqual(['3 eggs', 'A new door', '-5 degrees outside', 'Check [x] marks the spot']);
  });
  it('reads a time and a repeat, and a day before a full stop', () => {
    expect(tasksSaid('Call Sam tomorrow at 3pm.\r\nWater plants every day', now)).toEqual([
      { text: 'Call Sam', due: '2026-12-25', time: '15:00' },
      { text: 'Water plants', due: '2026-12-24', repeat: 'day' },
    ]);
    expect(tasksSaid('Call the printer about the posters.', now)).toEqual([{ text: 'Call the printer about the posters.', due: null }]);
  });
});

describe('addedIn', () => {
  const task = (line: number, text: string, due: string | null = null, done = false): TaskItem => ({ line, text, due, done });
  it('finds what was added, last line first, and not an older task that says the same', () => {
    const list = [task(2, 'Milk'), task(3, 'Bread'), task(4, 'Milk'), task(5, 'Eggs', '2026-12-25')];
    expect(addedIn(list, [{ text: 'Milk', due: null }, { text: 'Eggs', due: '2026-12-25' }]).map((t) => t.line)).toEqual([5, 4]);
  });
  it('leaves one that was ticked off or changed since', () => {
    expect(addedIn([task(2, 'Milk', null, true), task(3, 'Eggs', '2026-12-26')], [{ text: 'Milk', due: null }, { text: 'Eggs', due: null }])).toEqual([]);
  });
});

describe('madeWords', () => {
  it('says how many, where, and the day of one', () => {
    const t = (due: string | null) => ({ text: 'x', due });
    expect(madeWords('Inbox', [t(null)], 1, now)).toBe('Added to Inbox');
    expect(madeWords('Inbox', [t('2026-12-25')], 1, now)).toBe('Added to Inbox, due tomorrow');
    expect(madeWords('Inbox', [t(null), t(null), t(null)], 3, now)).toBe('Added 3 tasks to Inbox');
    expect(madeWords('Inbox', [t(null)], 3, now)).toBe('Added 1 of 3 tasks to Inbox');
  });
});
