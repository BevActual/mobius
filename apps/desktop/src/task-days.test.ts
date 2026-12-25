import { describe, expect, it } from 'vitest';
import type { TaskItem } from '@mobius/shared';
import { dayPlus, daysApart, daysOf, marksOf, movedBy, pushedBy } from './task-days';

let line = 0;
const task = (text: string, when: string | null, due: string | null, after: string[] = [], more: Partial<TaskItem> = {}): TaskItem => ({ line: ++line, text, done: false, when, due, after, ...more });

describe('the days a task is on', () => {
  it('runs from When to Deadline, or sits on the one it has', () => {
    expect(daysOf({ when: '2026-12-21', due: '2026-12-23' })).toMatchObject({ start: '2026-12-21', end: '2026-12-23', tooLate: false });
    expect(daysOf({ when: '2026-12-21', due: null })).toMatchObject({ start: '2026-12-21', end: '2026-12-21', due: null });
    expect(daysOf({ when: null, due: '2026-12-23' })).toMatchObject({ start: '2026-12-23', end: '2026-12-23', planned: null });
  });
  it('has none for Someday alone, and the deadline for Someday with one', () => {
    expect(daysOf({ when: 'someday', due: null })).toBeNull();
    expect(daysOf({ when: null, due: null })).toBeNull();
    expect(daysOf({ when: 'someday', due: '2026-12-23' })).toMatchObject({ start: '2026-12-23', end: '2026-12-23', planned: null });
  });
  it('says so when it is planned for after its deadline', () => {
    expect(daysOf({ when: '2026-12-28', due: '2026-12-23' })).toMatchObject({ start: '2026-12-23', end: '2026-12-28', tooLate: true });
  });
  it('marks both days in a calendar, and one day only once, as due', () => {
    expect(marksOf({ when: '2026-12-21', due: '2026-12-23' })).toEqual([{ day: '2026-12-21', kind: 'planned' }, { day: '2026-12-23', kind: 'due' }]);
    expect(marksOf({ when: '2026-12-28', due: '2026-12-23' })).toEqual([{ day: '2026-12-23', kind: 'due' }, { day: '2026-12-28', kind: 'planned' }]);
    expect(marksOf({ when: '2026-12-23', due: '2026-12-23' })).toEqual([{ day: '2026-12-23', kind: 'due' }]);
    expect(marksOf({ when: 'someday', due: null })).toEqual([]);
  });
  it('counts days over a month, a year and a change of the clocks', () => {
    expect(dayPlus('2026-12-31', 1)).toBe('2027-01-01');
    expect(dayPlus('2026-10-24', 2)).toBe('2026-10-26');
    expect(daysApart('2026-10-24', '2026-11-02')).toBe(9);
    expect(movedBy({ when: '2026-12-30', due: null }, 3)).toEqual({ when: '2027-01-02' });
    expect(movedBy({ when: 'someday', due: '2026-12-30' }, -1)).toEqual({ due: '2026-12-29' });
  });
});

describe('what a moved task pushes', () => {
  const plan = () => {
    const pay = task('Pay', null, '2026-12-26');
    const hold = task('Hold', '2026-12-28', '2026-12-29', ['Pay']);
    const collect = task('Collect', '2026-12-30', null, ['Hold']);
    const build = task('Build', '2027-01-04', '2027-01-06', ['Collect']);
    return { pay, hold, collect, build, all: [pay, hold, collect, build] };
  };
  const says = (list: { task: TaskItem; by: number }[]) => list.map((p) => `${p.task.text} ${p.by}`);
  it('moves only as many as must, each to the day after the one before', () => {
    const { pay, all } = plan();
    expect(says(pushedBy(all, pay, { when: null, due: '2026-12-29' }))).toEqual(['Hold 2', 'Collect 2']);
    expect(says(pushedBy(all, pay, { when: null, due: '2027-01-02' }))).toEqual(['Hold 6', 'Collect 6', 'Build 2']);
  });
  it('leaves all alone when there is still room, or it ends no later', () => {
    const { pay, hold, all } = plan();
    expect(pushedBy(all, pay, { when: null, due: '2026-12-27' })).toEqual([]);
    expect(pushedBy(all, hold, { when: '2026-12-26', due: '2026-12-28' })).toEqual([]);
  });
  it('takes the later of two ways, passes a wait on through a task with no day, and leaves done ones', () => {
    const a = task('A', null, '2026-12-01');
    const long = task('Long', '2026-12-02', '2026-12-10', ['A']);
    const none = task('None', null, null, ['A']);
    const both = task('Both', '2026-12-11', null, ['A', 'Long']);
    const last = task('Last', '2026-12-03', null, ['None']);
    const done = task('Done', '2026-12-02', null, ['A'], { done: true });
    expect(says(pushedBy([a, both, long, none, last, done], a, { when: null, due: '2026-12-04' }))).toEqual(['Both 3', 'Long 3', 'Last 2']);
  });
  it('comes to an end when a list edited by hand waits in a ring', () => {
    const a = task('A', '2026-12-01', null, ['C']);
    const b = task('B', '2026-12-02', null, ['A', 'C']);
    const c = task('C', '2026-12-03', null, ['B']);
    expect(pushedBy([a, b, c], a, { when: '2026-12-05', due: null }).length).toBe(2);
  });
});
