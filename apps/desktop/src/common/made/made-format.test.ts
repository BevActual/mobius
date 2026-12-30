import { APP_CARDS } from '@mobius/shared';
import { describe, expect, it } from 'vitest';
import { THINGS } from '../../things';
import { madeItem, openOf, parseMade, taskCalled, taskNamed, ticked, untilWords } from './made-format';
import { PARTS } from './MadeParts';

describe('a card Mobius made', () => {
  it('is read as the engine reads it: words tidied, bare words taken, too much cut, an empty one left out', () => {
    expect(parseMade({ title: ' Before  Thursday ', rows: ['Sled hire', { text: 'Build week', note: 'Priya needs a yes', open: 'mail/m1', done: false }, { note: 'no words' }], buttons: ['Call Sam', { label: '' }] }))
      .toEqual({ title: 'Before Thursday', rows: [{ text: 'Sled hire' }, { text: 'Build week', note: 'Priya needs a yes', open: 'mail/m1', done: false }], buttons: [{ label: 'Call Sam' }] });
    expect(parseMade({ title: 'x', rows: Array.from({ length: 9 }, (_, i) => `${i}`) })?.rows).toHaveLength(6);
    for (const nothing of [null, 'card', [], {}, { title: 'x' }, { rows: ['a'] }, { title: 'x', rows: 'a' }, { title: 'x', rows: [], until: '2026-12-30' }]) expect(parseMade(nothing)).toBeNull();
  });

  it('opens the real thing, whatever app has it', () => {
    expect(openOf('mail/a/b')).toEqual({ app: 'mail', target: { app: 'mail', id: 'a/b' } });
    expect(openOf('calendar/2026-12-31/e1')).toEqual({ app: 'calendar', target: { app: 'calendar', date: '2026-12-31', event: 'e1' } });
    expect(openOf('calendar/e1')).toEqual({ app: 'calendar', event: 'e1' });
    expect(openOf('tasks/Launch/Call Sam')).toEqual({ app: 'tasks', task: { list: 'Launch', words: 'Call Sam' } });
    expect(openOf('tasks/Launch.md')).toEqual({ app: 'tasks', target: { app: 'tasks', list: 'Launch' } });
    expect(openOf('./docs/Work/Brief.md')).toEqual({ app: 'docs', target: { app: 'docs', path: 'Work/Brief.md', title: 'Brief' } });
    expect(openOf('sheets/P2 budget/Costs.csv')).toEqual({ app: 'sheets', target: { app: 'sheets', workbook: 'P2 budget', sheet: 'Costs' } });
    for (const none of ['https://example.com/a', 'Brief.md', '', 'exports/a.pdf']) expect(openOf(none)).toBeNull();
    // Every app that keeps files has its own opened, and by its own name.
    for (const t of THINGS) expect(openOf(`${t.folder}/One/Two${t.ends[0]}`)?.app, t.folder).toBe(t.app);
  });

  it('says how long there is and what it is about', () => {
    const card = parseMade({ title: 'Launch', shows: { from: 'tasks/list', of: 'Launch' }, rows: [{ text: 'Reply', open: 'mail/m1' }, { text: 'Costs', open: 'sheets/P2/Costs.csv' }] })!;
    const now = new Date(2026, 11, 30, 23, 50);
    expect(['2027-01-08', '2026-12-31', '2026-12-30', '2026-12-20'].map((d) => untilWords(d, now))).toEqual(['9 days left', 'Tomorrow', 'Today', '10 days ago']);
    expect(madeItem(ticked(card, 0, true)).text).toContain('- [done] Reply (mail/m1)');
  });

  it('takes a live part’s name in front of what it is of', () => {
    expect(openOf('tasks/list/Launch')).toEqual(openOf('tasks/Launch'));
    expect(openOf('calendar/day/2027-01-08')).toEqual(openOf('calendar/2027-01-08'));
  });

  it('finds the task a row stands for, its own words before ones that hold them', () => {
    const tasks = [{ text: 'Call Sam about the sled' }, { text: 'Call Sam' }];
    expect(taskNamed(tasks, 'call sam')).toBe(tasks[1]);
    expect(taskNamed(tasks, 'the sled')).toBe(tasks[0]);
    expect(taskNamed(tasks, 'pay')).toBeUndefined();
    expect(taskCalled({ Home: [], Launch: tasks }, 'call sam')).toBe('tasks/Launch/Call Sam');
    expect(taskCalled({ Launch: tasks }, 'the sled')).toBeNull();
  });

  it('draws every live part an app says it has, and no other', () => {
    expect(Object.keys(PARTS).sort()).toEqual(APP_CARDS.flatMap((c) => (c.shows ?? []).map((s) => `${c.id}/${s.id}`)).sort());
  });
});
