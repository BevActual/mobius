import { describe, expect, it } from 'vitest';
import { marksOf } from './useTurnChanges';
import { waitingByApp, waitsOf } from './useWaiting';

describe('changes that wait, whichever thread made them', () => {
  const others = [
    { path: 'tasks/Round 1.md', conversation: 'b' },
    { path: 'databases/Findings.sqlite', conversation: 'b' },
    { path: 'tasks/Round 1.md', conversation: 'a' },
    { path: '.comments/docs/Plan.json', conversation: 'a' },
    { path: 'docs/Work/Plan.md', conversation: 'now' },
  ];
  it('are marked, and answered in the newest thread that changed each', () => {
    const w = waitsOf('now', marksOf([]), others);
    expect(w.reviewOf('lists', 'Round 1')).toEqual({ conversation: 'b' });
    expect(w.reviewOf('databases', 'Findings')).toEqual({ conversation: 'b' });
    expect(w.reviewOf('docs', 'Work/Plan.md')).toBeNull();
    expect(w.reviewOf('docs', undefined)).toBeNull();
    expect(w.reviewOfFile('tasks/Round 1.md')).toEqual({ conversation: 'b' });
    expect(w.calendars).toBeNull();
    expect([w.elsewhere('tasks'), w.elsewhere('docs')]).toEqual([true, false]);
    expect(w.marks.files).toEqual(['tasks/Round 1.md', 'databases/Findings.sqlite']);
  });
  it('are listed an app at a time, without what is said elsewhere', () => {
    const files = ['docs/Work/Plan.md', 'sheets/Budget/June.csv', 'docs/Work/Brief.md', '.comments/docs/Plan.json', 'tasks/Round 1.md'];
    expect([...waitingByApp(files, ['tasks/Round 1.md'])]).toEqual([['docs', ['docs/Work/Plan.md', 'docs/Work/Brief.md']], ['sheets', ['sheets/Budget/June.csv']]]);
  });
  it('are the thread in hand’s first', () => {
    const live = marksOf(['tasks/Round 1.md']);
    const w = waitsOf('now', live, others);
    expect(w.reviewOf('lists', 'Round 1')).toEqual({ conversation: 'now' });
    expect(w.elsewhere('tasks')).toBe(false);
    expect(w.marks.lists.size).toBe(1);
    expect(waitsOf('now', live, []).marks).toBe(live);
  });
  it('stay the thread’s that was just put away', () => {
    const left = { ...marksOf(['tasks/Round 1.md']), conversation: 'left' };
    const w = waitsOf('now', left, others);
    expect(w.reviewOf('lists', 'Round 1')).toEqual({ conversation: 'left' });
    expect(w.reviewOf('databases', 'Findings')).toEqual({ conversation: 'b' });
    expect(w.elsewhere('tasks')).toBe(true);
  });
  it('keep the calendars of one thread together', () => {
    const inCalendar = [{ path: 'calendar/Work.ics', conversation: 'b' }, { path: 'calendar/Home.ics', conversation: 'a' }];
    expect(waitsOf('now', marksOf([]), inCalendar).calendars).toEqual({ conversation: 'b', calendars: ['Work'] });
    expect(waitsOf('now', marksOf(['calendar/Team.ics']), inCalendar).calendars).toEqual({ conversation: 'now', calendars: ['Team'] });
  });
});
