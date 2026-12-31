import { describe, expect, it } from 'vitest';
import type { TaskItem } from '@mobius/shared';
import { sameThing, tasksOn } from './calendar-tasks';

const task = (text: string, more: Partial<TaskItem>) => ({ list: 'Work', task: { line: 1, text, done: false, due: null, ...more } });
const day = (d: number) => new Date(2026, 11, d);
const on = (tasks: ReturnType<typeof task>[], d: number, events: { title: string; with?: { kind: 'task'; id: string; title: string }[] }[] = []) => tasksOn(tasks, day(d), events).map((t) => [t.task.text, t.end, t.other]);

describe('tasks on their days', () => {
  it('is on its planned day and its deadline, not between', () => {
    const both = [task('Hold 8 packs', { when: '2026-12-28', due: '2026-12-30' })];
    expect(on(both, 28)).toEqual([['Hold 8 packs', 'planned', '2026-12-30']]);
    expect(on(both, 29)).toEqual([]);
    expect(on(both, 30)).toEqual([['Hold 8 packs', 'due', '2026-12-28']]);
  });
  it('is there once when both are the same day, and Someday is no day', () => {
    expect(on([task('A', { when: '2026-12-28', due: '2026-12-28' })], 28)).toEqual([['A', 'due', null]]);
    expect(on([task('B', { when: 'someday', due: '2026-12-28' })], 28)).toEqual([['B', 'due', null]]);
    expect(on([task('C', { when: '2026-12-28' })], 28)).toEqual([['C', 'planned', null]]);
  });
  it('planned after its deadline, it is on each day', () => {
    const late = [task('Late', { when: '2026-12-30', due: '2026-12-28' })];
    expect([on(late, 28), on(late, 30)]).toEqual([[['Late', 'due', '2026-12-30']], [['Late', 'planned', '2026-12-28']]]);
  });
  it('lists what is due before what is planned, and done last', () => {
    expect(on([task('Planned', { when: '2026-12-28' }), task('Done', { due: '2026-12-28', done: true }), task('At 3', { due: '2026-12-28', time: '15:00' }), task('Due', { due: '2026-12-28' })], 28).map((t) => t[0])).toEqual(['Due', 'At 3', 'Planned', 'Done']);
  });
  it('leaves a planned day to the time set aside for it, but not a deadline', () => {
    const t = task('Send the invoice', { when: '2026-12-28', due: '2026-12-30' });
    const set = { title: 'Invoice hour', with: [{ kind: 'task' as const, id: 'Work/Send the invoice', title: '' }] };
    expect(sameThing(t, set)).toBe(true);
    expect(on([t], 28, [set])).toEqual([]);
    expect(on([t], 28, [{ title: 'Send the invoice!' }])).toEqual([]);
    expect(on([t], 30, [set])).toHaveLength(1);
  });
});
