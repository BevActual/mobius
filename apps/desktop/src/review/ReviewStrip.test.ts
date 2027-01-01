import { describe, expect, it } from 'vitest';
import { countOf, describeChange, icsEvents, movesIn, reviewable, reviewShortcut } from './ReviewStrip';
import { rememberTitles } from '../common/work/titles';
import { changeTarget } from '../common/work/actions';

describe('review strip names', () => {
  it('names notes, task lists and other files', () => {
    expect(describeChange('notes/Design/Split view.md')).toEqual({ kind: 'Note', name: 'Design / Split view' });
    expect(describeChange('tasks/This week.md')).toEqual({ kind: 'Tasks', name: 'This week' });
    expect(describeChange('calendar/Work.ics')).toEqual({ kind: 'Calendar', name: 'Work' });
    expect(describeChange('sheets/Trip/.charts.json')).toEqual({ kind: 'Sheet', name: 'Charts in Trip' });
    expect(describeChange('drafts/plan.txt')).toEqual({ kind: 'File', name: 'drafts/plan.txt' });
    expect(describeChange('calendar/.suggestions.json')).toEqual({ kind: 'Calendar', name: 'Suggested events' });
  });

  it('names a page by its title now, and its comments as the page’s, never by a raw path', () => {
    rememberTitles('docs', [{ pages: [{ path: 'Documents/Untitled.md', title: 'Release notes' }] }]);
    expect(describeChange('docs/Documents/Untitled.md')).toEqual({ kind: 'Doc', name: 'Documents / Release notes' });
    expect(describeChange('docs/.comments/Documents/Untitled.json')).toEqual({ kind: 'Doc', name: 'Comments on Documents / Release notes' });
    expect(changeTarget('docs/.comments/Documents/Untitled.json')).toMatchObject({ app: 'docs', path: 'Documents/Untitled.md' });
    rememberTitles('docs', []);
    expect(describeChange('docs/Documents/Untitled.md')).toEqual({ kind: 'Doc', name: 'Documents / Untitled' });
  });
});

describe('keep and discard keys', () => {
  const press = (key: string, over: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...over });
  it('takes Cmd or Ctrl with Enter and Backspace, never while you are typing', () => {
    expect(reviewShortcut(press('Enter', { metaKey: true }), false)).toBe('keep');
    expect(reviewShortcut(press('Enter', { ctrlKey: true }), false)).toBe('keep');
    expect(reviewShortcut(press('Backspace', { ctrlKey: true }), false)).toBe('discard');
    expect(reviewShortcut(press('Backspace', { ctrlKey: true }), true)).toBeNull();
    expect(reviewShortcut(press('Enter'), false)).toBeNull();
    expect(reviewShortcut(press('Enter', { ctrlKey: true, shiftKey: true }), false)).toBeNull();
  });
});

describe('a calendar file, by event', () => {
  it('reads each event by its id: its title (unescaped, folded lines joined) and its start', () => {
    const text = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:a1', 'SUMMARY:P2 brake kit review\\, with Priya', 'DTSTART;TZID=Europe/London:20261119T100000', 'END:VEVENT', 'BEGIN:VEVENT', 'UID:b2', 'SUMMARY:Long title that is fol', ' ded here', 'DTSTART;VALUE=DATE:20261120', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const events = icsEvents(text);
    expect(events.get('a1')).toEqual({ title: 'P2 brake kit review, with Priya', start: '20261119T100000' });
    expect(events.get('b2')).toEqual({ title: 'Long title that is folded here', start: '20261120' });
    expect(events.size).toBe(2);
  });
});

describe('what a turn has to review', () => {
  it('leaves out the comment threads Mobius answered in, and keeps everything else', () => {
    expect(reviewable('.comments/mail/inbox~7.json')).toBe(false);
    expect(reviewable('.comments\\sheets\\Budget~Costs.json')).toBe(false);
    expect(reviewable('notes/Work/Plan.md')).toBe(true);
    expect(reviewable('docs/.comments/Brief.json')).toBe(true);
  });
});

describe('a moved file', () => {
  it('is one change, not a delete and an add, while both its paths wait for review', () => {
    const waiting = ['Downloads/a.zip', 'Downloads/Apps/a.zip', 'Downloads/b.md', 'Downloads/Docs/b.md', 'notes/Plan.md'];
    const moved = movesIn(waiting, [{ from: 'Downloads/a.zip', to: 'Downloads/Apps/a.zip' }, { from: 'Downloads/b.md', to: 'Downloads/Docs/b.md' }]);
    expect([...moved]).toEqual([['Downloads/Apps/a.zip', 'Downloads/a.zip'], ['Downloads/Docs/b.md', 'Downloads/b.md']]);
    const listed = waiting.filter((f) => ![...moved.values()].includes(f));
    expect(listed).toHaveLength(3);
    expect(countOf([{ count: 1, unit: 'moved file' }, { count: 1, unit: 'moved file' }])).toBe('2 moved files');
  });

  it('is two changes again once one of its paths was kept or put back', () => {
    expect(movesIn(['Downloads/Apps/a.zip'], [{ from: 'Downloads/a.zip', to: 'Downloads/Apps/a.zip' }]).size).toBe(0);
    expect(movesIn(['x'], undefined).size).toBe(0);
  });
});
