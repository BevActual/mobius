import { describe, expect, it } from 'vitest';
import type { CalendarEvent, ProjectInfo, TaskItem } from '@mobius/shared';
import { comingDays, dayPlan, doneToday, eventsLeft, undated } from './tasks-day';

const now = new Date(2026, 11, 29, 9, 0);
const event = (title: string, start: string, end: string, more: Partial<CalendarEvent> = {}): CalendarEvent =>
  ({ id: title, title, calendar: 'Work', start, end, allDay: false, ...more } as CalendarEvent);
const on = (title: string, from: string, to: string) => event(title, `2026-12-29T${from}`, `2026-12-29T${to}`);
const task = (text: string, more: Partial<TaskItem> = {}): TaskItem => ({ text, done: false, due: null, line: 0, ...more } as TaskItem);
const plan = (tasks: TaskItem[], events: CalendarEvent[], at = now) => dayPlan(tasks, eventsLeft(events, at).timed, at, (t) => t)
  .map((p) => (p.kind === 'event' ? p.event.title : `${p.from ?? 'now'}-${p.to ?? 'end'}: ${p.rows.map((t) => t.text).join(', ')}`));

describe('the tasks of today between its events', () => {
  it('fills the free times in order and leaves the rest for after the last event', () => {
    const tasks = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((t) => task(t));
    expect(plan(tasks, [on('Review', '10:30', '12:00'), on('Lunch', '13:00', '16:30')])).toEqual(['now-630: a, b, c', 'Review', '720-780: d, e', 'Lunch', '990-end: f, g']);
  });
  it('puts a task with a time in the free time that has it, and before the event it falls in', () => {
    const tasks = [task('any'), task('late call', { due: '2026-12-29', time: '18:00' }), task('in the review', { due: '2026-12-29', time: '11:00' }), task('missed', { due: '2026-12-29', time: '08:00' })];
    expect(plan(tasks, [on('Review', '10:30', '12:00')])).toEqual(['now-630: missed, in the review, any', 'Review', '720-end: late call']);
  });
  it('takes a time from another day as no time today', () => {
    expect(plan([task('old', { due: '2026-12-28', time: '18:00' })], [on('Review', '10:30', '12:00')])[0]).toBe('now-630: old');
  });
  it('is one list with no events, and drops what has ended', () => {
    expect(plan([task('a')], [on('Early', '07:00', '08:00')])).toEqual(['now-end: a']);
    expect(plan([], [])).toEqual([]);
  });
  it('starts with an event under way, and joins events that overlap', () => {
    expect(plan([task('a')], [on('Now', '08:30', '10:00'), on('Also', '09:30', '09:45'), on('Next', '10:00', '11:00')])).toEqual(['Now', 'Also', 'Next', '660-end: a']);
  });
  it('says a free half hour with nothing in it, not a few minutes', () => {
    expect(plan([], [on('A', '09:00', '10:00'), on('B', '10:10', '11:00'), on('C', '12:00', '13:00')])).toEqual(['A', 'B', '660-720: ', 'C']);
  });
  it('keeps every task once, however full the day is', () => {
    const tasks = Array.from({ length: 12 }, (_, i) => task(`t${i}`));
    const placed = dayPlan(tasks, eventsLeft([on('A', '09:20', '12:00'), event('Night', '2026-12-29T20:00', '2026-12-30T02:00')], now).timed, now, (t) => t).flatMap((p) => (p.kind === 'gap' ? p.rows : []));
    expect(placed.map((t) => t.text).sort()).toEqual(tasks.map((t) => t.text).sort());
  });
  it('keeps events for the whole day apart', () => {
    const { allDay, timed } = eventsLeft([event('Trip', '2026-12-28', '2026-12-30', { allDay: true }), event('Fair', '2026-12-28T10:00', '2026-12-30T10:00'), on('Call', '10:00', '10:30')], now);
    expect(allDay.map((e) => e.title)).toEqual(['Trip', 'Fair']);
    expect(timed.map((e) => e.event.title)).toEqual(['Call']);
  });
});

describe('what comes after today', () => {
  const lists = {
    Inbox: [task('today', { when: '2026-12-29' }), task('Buy paint', { line: 1 }), task('Someday', { when: 'someday' }), task('ticked', { done: true, doneOn: '2026-12-29' }), task('ticked before', { done: true, doneOn: '2026-12-27' })],
    Work: [task('Send plan', { when: '2026-12-30' }), task('Book', { due: '2026-12-30' }), task('Pay', { due: '2027-01-04' })],
  };
  const space = (name: string, target: string, status?: string) => ({ id: name, name, target, ...(status ? { status } : {}), list: 'Work' } as unknown as ProjectInfo);
  it('is day by day, a space with the day it is due', () => {
    const { days, more } = comingDays(lists, [space('Kestrel', '2027-01-04'), space('Done', '2027-01-05', 'completed'), space('Past', '2026-12-01')], now);
    expect(days.map((d) => [d.day, d.items.map((i) => (i.kind === 'due' ? `${i.space} is due` : i.at.task.text))])).toEqual([['2026-12-30', ['Send plan', 'Book']], ['2027-01-04', ['Kestrel is due', 'Pay']]]);
    expect(more).toBe(0);
    expect(comingDays(lists, [], now, 2).more).toBe(1);
  });
  it('finds the tasks with no day, and what was done today', () => {
    expect(undated(lists, now).map((r) => r.task.text)).toEqual(['Buy paint']);
    expect(doneToday(lists, now).map((r) => r.task.text)).toEqual(['ticked']);
  });
});
