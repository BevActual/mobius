import { describe, expect, it } from 'vitest';
import type { TaskItem } from '@mobius/shared';
import { boxesIn, boxesTicked, tasksTicked, withBox } from './note-ticks';

const now = new Date(2026, 11, 24, 9);
const NOTE = '# Porch\n\n- [ ] Print the **invitation**\n- [ ] Call [Ruth](https://x.example) by January 7\n  - [x] Buy paint\n\n```\n- [ ] not a box\n```\n';

describe('a note’s boxes', () => {
  it('are known by the words of the task made from each', () => {
    expect(boxesIn(NOTE, now)).toEqual([
      { line: 2, words: 'Print the invitation', done: false },
      { line: 3, words: 'Call Ruth', done: false },
      { line: 4, words: 'Buy paint', done: true },
    ]);
  });
  it('are ticked and cleared without another change to the note', () => {
    expect(withBox(NOTE, 'Call Ruth', true, now)).toBe(NOTE.replace('- [ ] Call', '- [x] Call'));
    expect(withBox(NOTE, 'Buy paint', false, now)).toBe(NOTE.replace('[x] Buy', '[ ] Buy'));
    expect(withBox(NOTE, 'Buy paint', true, now)).toBeNull();
    expect(withBox(NOTE, 'Something else', true, now)).toBeNull();
  });
  it('keep a line’s own ending, and words with a dollar sign', () => {
    expect(withBox('- [ ] Pay $& now\r\n', 'Pay $& now', true, now)).toBe('- [x] Pay $& now\r\n');
  });
  it('are left alone when two say the same', () => {
    const twice = '- [ ] Milk\n- [ ] Milk\n';
    expect(withBox(twice, 'Milk', true, now)).toBeNull();
    expect(boxesTicked(twice, twice.replace('[ ]', '[x]'), now)).toEqual([]);
  });
  it('say which were ticked; a line that is new, gone or reworded was not', () => {
    expect(boxesTicked(NOTE, NOTE.replace('- [ ] Call', '- [x] Call'), now)).toEqual([{ words: 'Call Ruth', done: true }]);
    expect(boxesTicked(NOTE, `${NOTE}- [x] New\n`, now)).toEqual([]);
    expect(boxesTicked(NOTE, NOTE.replace('Buy paint', 'Buy white paint'), now)).toEqual([]);
  });
});

describe('tasks made from notes', () => {
  const t = (line: number, text: string, done: boolean, note?: string): TaskItem => ({ line, text, done, due: null, ...(note ? { from: { kind: 'note', id: note, title: 'Porch' } } : {}) });
  it('say which were ticked, and nothing when the lists are first read', () => {
    const was = { Inbox: [t(2, 'Call Ruth', false, 'Home/Porch.md'), t(3, 'Milk', false)] };
    const is = { Inbox: [t(2, 'Call Ruth', true, 'Home/Porch.md'), t(3, 'Milk', true)] };
    expect(tasksTicked(was, is)).toEqual([{ note: 'Home/Porch.md', words: 'Call Ruth', done: true }]);
    expect(tasksTicked(is, was)).toEqual([{ note: 'Home/Porch.md', words: 'Call Ruth', done: false }]);
    expect(tasksTicked({}, is)).toEqual([]);
  });
  it('are left alone when two of one note say the same, in any list', () => {
    const milk = (done: boolean) => t(2, 'Milk', done, 'Home/Porch.md');
    expect(tasksTicked({ Inbox: [milk(false)], Shop: [milk(false)] }, { Inbox: [milk(true)], Shop: [milk(false)] })).toEqual([]);
  });
  it('are not done when they repeat: a line ticked for one is opened again', () => {
    const water = (done: boolean): Record<string, TaskItem[]> => ({ Inbox: [{ ...t(2, 'Water plants', done, 'Home/Porch.md'), repeat: 'week' }] });
    expect(tasksTicked(water(false), water(true))).toEqual([]);
    expect(tasksTicked(water(true), water(false))).toEqual([{ note: 'Home/Porch.md', words: 'Water plants', done: false }]);
  });
});
