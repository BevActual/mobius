import { describe, expect, it } from 'vitest';
import type { TaskItem } from '@mobius/shared';
import { mondayOf, spanWords, timelineRows, timelineSpan, waitLine } from './tasks-timeline';
import { dragged } from './TasksTimeline';

const today = '2026-12-24';
const task = (line: number, text: string, when: string | null, due: string | null, more: Partial<TaskItem> = {}): TaskItem => ({ line, text, done: false, when, due, ...more });

describe('the timeline of a list', () => {
  it('keeps the list’s order under its headings, with milestones first and tasks without a day last', () => {
    const { rows } = timelineRows([
      task(3, 'Loose', '2026-12-24', null), task(6, 'Choose', '2026-12-21', '2026-12-23', { heading: 5, done: true }), task(7, 'Pay', null, '2026-12-26', { heading: 5 }),
      task(8, 'Old', null, '2026-12-01', { heading: 5, done: true }), task(9, 'Straps', null, null, { heading: 5 }), task(10, 'Sub', null, null, { parent: 9 }), task(11, 'Late sub', null, '2026-12-28', { parent: 9, heading: 5 }),
      task(12, 'Some day', 'someday', null, { heading: 5 }), task(13, 'Done with no day', null, null, { done: true }),
    ], [{ line: 5, text: 'Cells' }], [{ id: 'm', name: 'Packs in', target: '2026-12-30', done: false }], today);
    expect(rows.map((r) => (r.kind === 'task' ? `${r.sub ? '- ' : ''}${r.task.text}` : r.kind === 'heading' ? `# ${r.text}` : '# Milestones'))).toEqual([
      '# Milestones', 'Loose', '# Cells', 'Choose', 'Pay', '- Late sub', '# No day yet', 'Straps', 'Some day',
    ]);
  });
  it('shows three weeks from Monday, and reaches back and on to what the list holds, a year at most', () => {
    expect(mondayOf('2026-12-27')).toBe('2026-12-21');
    expect(timelineSpan([], [], today)).toEqual({ from: '2026-12-21', count: 21 });
    expect(timelineSpan([task(1, 'a', '2026-12-10', null), task(2, 'b', null, '2027-01-20')], [], today)).toEqual({ from: '2026-12-07', count: 56 });
    expect(timelineSpan([task(1, 'a', '1999-01-01', '2400-01-01')], [], today)).toEqual({ from: '2026-12-21', count: 21 });
  });
  it('says its days in words', () => {
    expect(spanWords('2026-12-28', '2026-12-29')).toBe('Dec 28 to 29');
    expect(spanWords('2026-12-31', '2027-01-02')).toBe('Dec 31 to Jan 2');
    expect(spanWords('2026-12-26', '2026-12-26')).toBe('Dec 26');
  });
  it('draws a line to a bar below, above, and one that starts too early', () => {
    expect(waitLine(10, 20, 60, 100)).toMatch(/^M10 20H54Q60 20 60 26V90/);
    expect(waitLine(10, 100, 60, 20)).toMatch(/V30/);
    expect(waitLine(100, 20, 60, 100)).toMatch(/^M100 20H108V82H60V90/);
  });
});

describe('dragging a bar', () => {
  const both = task(1, 'a', '2026-12-28', '2026-12-29');
  it('moves both days, or one end no further than the other', () => {
    expect(dragged(both, 'move', 3)).toEqual({ when: '2026-12-31', due: '2027-01-01' });
    expect(dragged(both, 'start', 5)).toEqual({ when: '2026-12-29', due: '2026-12-29' });
    expect(dragged(both, 'end', -5)).toEqual({ when: '2026-12-28', due: '2026-12-28' });
    expect(dragged(both, 'end', 2)).toEqual({ when: '2026-12-28', due: '2026-12-31' });
  });
  it('gives a task with one day its other day when an end is pulled', () => {
    expect(dragged(task(1, 'a', '2026-12-28', null), 'move', 1)).toEqual({ when: '2026-12-29', due: null });
    expect(dragged(task(1, 'a', '2026-12-28', null), 'end', 2)).toEqual({ when: '2026-12-28', due: '2026-12-30' });
    expect(dragged(task(1, 'a', null, '2026-12-28'), 'start', -2)).toEqual({ when: '2026-12-26', due: '2026-12-28' });
    expect(dragged(task(1, 'a', 'someday', '2026-12-28'), 'move', 1)).toEqual({ when: 'someday', due: '2026-12-29' });
  });
});
