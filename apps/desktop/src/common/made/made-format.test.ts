import { APP_CARDS } from '@mobius/shared';
import { describe, expect, it } from 'vitest';
import { THINGS } from '../../things';
import { cheapest, comesTo, countWords, dueWords, listNamed, soonest, madeItem, moneyWords, openOf, priceWords, stepFor, parseMade, taskCalled, taskNamed, ticked, untilWords } from './made-format';
import { PARTS } from './MadeParts';

describe('a card Mobius made', () => {
  it('is read as the engine reads it: words tidied, bare words taken, too much cut, an empty one left out', () => {
    expect(parseMade({ title: ' Before  Thursday ', rows: ['Sled hire', { text: 'Build week', note: 'Priya needs a yes', open: 'mail/m1', done: false }, { note: 'no words' }], buttons: ['Call Sam', { label: '' }] }))
      .toEqual({ title: 'Before Thursday', rows: [{ text: 'Sled hire' }, { text: 'Build week', note: 'Priya needs a yes', open: 'mail/m1', done: false }], buttons: [{ label: 'Call Sam' }] });
    expect(parseMade({ title: 'x', rows: Array.from({ length: 9 }, (_, i) => `${i}`) })?.rows).toHaveLength(6);
    for (const nothing of [null, 'card', [], {}, { title: 'x' }, { rows: ['a'] }, { title: 'x', rows: 'a' }, { title: 'x', rows: [], until: '2026-12-30' }]) expect(parseMade(nothing)).toBeNull();
  });

  it('compares choices by what they come to, and says it in words', () => {
    const card = parseMade({ title: 'Van', count: { unit: 'days', start: 2, to: 5 }, choices: [{ name: 'Halden', price: '$84', note: 'Dock 2 at 7:00', open: 'mail/m1' }, { name: 'Northfield', price: 70, once: 60 }] })!;
    const [a, b] = card.choices!;
    expect([comesTo(a!, 2), comesTo(b!, 2), comesTo(b!, 5)]).toEqual([168, 200, 410]);
    expect([cheapest(card.choices!, 2), cheapest(card.choices!, 5)]).toEqual([0, 1]);
    expect(cheapest([{ name: 'a', price: 1 }, { name: 'b', price: 1 }], 1)).toBeNull();
    expect([countWords(card.count!, 1), countWords({ unit: 'people', start: 1 }, 1), countWords(card.count!, 3)]).toEqual(['1 day', '1 person', '3 days']);
    expect(priceWords(b!, card.count, (n) => moneyWords(n))).toBe('$70 a day, $60 once');
    expect([moneyWords(1200, 'kr'), moneyWords(12.5, '€'), moneyWords(-3)]).toEqual(['1,200 kr', '€12.50', '-$3']);
    expect(madeItem(card).text).toContain('- Halden: $84 a day, Dock 2 at 7:00 (mail/m1)');
    expect(parseMade({ title: 'x', choices: ['only one'] })).toBeNull();
    expect(parseMade({ title: 'x', what_if: { sheet: 'sheets/P2/Costs', values: 'Cost', limit: '' } })?.what_if).toEqual({ sheet: 'sheets/P2/Costs', values: 'Cost' });
    expect([6000, 84, 0.12, 0].map(stepFor)).toEqual([200, 2, 0.005, 1]);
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
    expect(['2027-01-08', '2026-12-31', '2026-12-30', '2026-12-20'].map((d) => dueWords(d, now))).toEqual(['9 d', 'Tomorrow', 'Today', '10 d late']);
    expect(soonest([{ due: null, n: 1 }, { due: '2027-01-08', n: 2 }, { due: null, n: 3 }, { due: '2026-12-20', n: 4 }]).map((t) => t.n)).toEqual([4, 2, 1, 3]);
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
    expect([listNamed(['Launch', 'Shopping list'], 'launch list'), listNamed(['Shopping', 'Shopping list'], 'Shopping list'), listNamed(['Launch'], 'Van')]).toEqual(['Launch', 'Shopping list', 'Van']);
  });

  it('draws every live part an app says it has, and no other', () => {
    expect(Object.keys(PARTS).sort()).toEqual(APP_CARDS.flatMap((c) => (c.shows ?? []).filter((s) => !s.by).map((s) => `${c.id}/${s.id}`)).sort());
  });
});
