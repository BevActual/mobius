import { describe, expect, it } from 'vitest';
import { nextRepeat, readRepeat, repeatWords, writeRepeat } from './task-repeat';
import { tasksIn } from './tasks-view';

describe('custom repeats', () => {
  it('reads and writes what the file keeps, as tasks.rs does', () => {
    for (const r of ['day', 'weekday', '2 weeks', '99 days', '3 months after done', 'mon, wed, fri', 'week after done']) expect(writeRepeat(readRepeat(r)!)).toBe(r);
    for (const bad of ['1 weeks', '100 days', '02 weeks', 'wed, mon', 'mon after done', 'weekday after done', 'fortnight']) expect(readRepeat(bad)).toBeNull();
    expect(writeRepeat({ unit: 'days', n: 1, days: [4, 0, 2, 1, 3], afterDone: false })).toBe('weekday');
    expect(writeRepeat({ unit: 'week', n: 1, days: [], afterDone: false })).toBe('week');
  });
  it('says them in words', () => {
    expect(repeatWords('2 weeks')).toBe('Every 2 weeks');
    expect(repeatWords('mon, thu')).toBe('Every Mon, Thu');
    expect(repeatWords('3 days after done')).toBe('Every 3 days after done');
    expect(repeatWords('month')).toBe('Every Month');
  });
  it('finds the next day as tasks.rs next_due does', () => {
    // 2026-11-16 is a Monday.
    expect(nextRepeat('2026-11-16', '2 weeks')).toBe('2026-11-30');
    expect(nextRepeat('2026-11-20', 'mon, wed, fri')).toBe('2026-11-23');
    expect(nextRepeat('2026-11-16', 'mon')).toBe('2026-11-23');
    expect(nextRepeat('2026-01-31', '3 months')).toBe('2026-04-30');
    expect(nextRepeat('2024-02-29', '2 years')).toBe('2026-02-28');
  });
  it('a custom repeat after the words is not read as part of them', () => {
    expect([...tasksIn('- [ ] Gym (due 2026-11-16) (every mon, thu)\n- [ ] Water (every 3 days after done)\n')]).toEqual(['Gym', 'Water']);
  });
});
