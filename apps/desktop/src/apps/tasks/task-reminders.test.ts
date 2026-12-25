import { describe, expect, it } from 'vitest';
import type { TaskItem } from '@mobius/shared';
import { REMINDER_LATE_MS, reminderDue, reminderSaid } from './task-reminders';

const task = (text: string, more: Partial<TaskItem> = {}): TaskItem => ({ line: 0, text, done: false, due: '2026-12-06', time: '09:00', ...more });
const at = (hm: string, s = 0) => new Date(`2026-12-06T${hm}:${String(s).padStart(2, '0')}`);

describe('task reminders', () => {
  it('comes at the task’s time and for two minutes after', () => {
    const lists = { Work: [task('Call Sam')] };
    expect(reminderDue(lists, at('08:59', 59), new Set())).toBeNull();
    expect(reminderDue(lists, at('09:00'), new Set())?.task.text).toBe('Call Sam');
    expect(reminderDue(lists, at('09:01', 59), new Set())?.list).toBe('Work');
    expect(reminderDue(lists, new Date(at('09:00').getTime() + REMINDER_LATE_MS), new Set())).toBeNull();
  });

  it('skips done tasks, tasks with no time, and ones already given', () => {
    const lists = { Work: [task('Done one', { done: true }), task('No time', { time: null }), task('No day', { due: null }), task('Given')] };
    const first = reminderDue(lists, at('09:00', 30), new Set());
    expect(first?.task.text).toBe('Given');
    expect(reminderDue(lists, at('09:00', 30), new Set([first!.key]))).toBeNull();
  });

  it('gives the earliest first across lists', () => {
    const lists = { Home: [task('Later', { time: '09:01' })], Work: [task('Sooner')] };
    expect(reminderDue(lists, at('09:01', 10), new Set())?.task.text).toBe('Sooner');
  });

  it('says the task, its time and its list', () => {
    const r = reminderDue({ Work: [task('Call Sam')] }, at('09:00'), new Set())!;
    const said = reminderSaid(r);
    expect(said.title).toBe('Call Sam');
    expect(said.body).toMatch(/^Due 9(:00)?\s?(AM|am)? · Work$|^Due 09:00 · Work$/);
  });
});
