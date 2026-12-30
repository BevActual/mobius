import { describe, expect, it } from 'vitest';
import { firstOf, keyOf, keyOfFile, placeOf, refMoved } from './things';

const ref = (o: Record<string, unknown>) => JSON.stringify(o);

describe('which thing it is', () => {
  it('is the same however it is opened: from a tab, a space or a file', () => {
    const doc = ref({ app: 'docs', path: 'Work/Plan.md', title: 'Plan' });
    expect(keyOf(doc)).toBe('docs/work/plan.md');
    expect(keyOf(ref({ title: 'Plan for May', path: 'work/plan.md', app: 'docs' }))).toBe(keyOf(doc));
    expect(keyOfFile('docs\\Work\\Plan.md')).toBe(keyOf(doc));
    // A design's folder is not named as its app.
    expect(keyOf(ref({ app: 'design', path: 'App/Home.json' }))).toBe(keyOfFile('designs/App/Home.json'));
    expect(keyOf(ref({ app: 'photo', path: 'Trip/a.jpg' }))).toBe(keyOfFile('photos/Trip/a.jpg'));
    expect(keyOfFile('photos/Trip/a.jpg.edits.json')).toBe(keyOfFile('photos/Trip/a.jpg'));
    // A code project and a film are all of their files.
    expect(keyOf(ref({ app: 'code', project: 'Site' }))).toBe(keyOfFile('code/Site/src/a.ts'));
    expect(keyOf(ref({ app: 'video', project: 'Launch' }))).toBe(keyOfFile('video/Launch/cut.json'));
  });

  it('is the workbook, whichever sheet of it is open', () => {
    const one = ref({ app: 'sheets', workbook: 'Costs', sheet: 'Rent' }), two = ref({ app: 'sheets', workbook: 'Costs', sheet: 'Food' });
    expect(placeOf(one)).toBe('sheets/Costs');
    expect(new Set([keyOf(one), keyOf(two), keyOfFile('sheets/Costs/Rent.csv'), keyOfFile('sheets/Costs/.sheet.json')])).toEqual(new Set(['sheets/costs']));
    expect(keyOf(ref({ app: 'tasks', list: 'Inbox', task: 3 }))).toBe(keyOfFile('tasks/Inbox.md'));
  });

  it('is its kind and its id where there is no file', () => {
    expect(keyOf(ref({ app: 'agent', conversation: 'c1' }))).toBe('thread:c1');
    expect(keyOf(ref({ app: 'browser', tab: '7', url: 'https://a.example' }))).toBe(keyOf(ref({ app: 'browser', tab: '7', url: 'https://b.example' })));
    expect(keyOf(ref({ app: 'code', project: 'site' }))).not.toBe(keyOf(ref({ app: 'code', project: 'other' })));
    expect(keyOf('')).toBe('');
    expect(placeOf(ref({ app: 'mail', id: 'm1' }))).toBeNull();
  });

  it('follows a rename, a move and a folder’s new name, and nothing else', () => {
    const doc = ref({ app: 'docs', path: 'Work/Plan.md', title: 'Plan' });
    expect(placeOf(refMoved(doc, 'docs/Work/Plan.md', 'docs/Home/Plan.md')!)).toBe('docs/Home/Plan.md');
    expect(placeOf(refMoved(doc, 'docs/Work', 'docs/Office')!)).toBe('docs/Office/Plan.md');
    expect(placeOf(refMoved(doc, 'docs/Work', 'docs/work')!)).toBe('docs/work/Plan.md');
    expect(refMoved(doc, 'docs/Wor', 'docs/Office')).toBeNull();
    expect(refMoved(doc, 'notes/Work', 'notes/Office')).toBeNull();
    expect(refMoved(doc, 'docs/Work/Plan.md', 'Downloads/Plan.md')).toBeNull();
    expect(refMoved(ref({ app: 'sheets', workbook: 'Costs', sheet: 'Rent' }), 'sheets/Costs', 'sheets/Budget')).toBe(ref({ app: 'sheets', workbook: 'Budget', sheet: 'Rent' }));
    expect(refMoved(ref({ app: 'tasks', list: 'Inbox' }), 'tasks/Inbox.md', 'tasks/Later.md')).toBe(ref({ app: 'tasks', list: 'Later' }));
    expect(refMoved(ref({ app: 'agent', conversation: 'c1' }), 'docs', 'notes')).toBeNull();
  });
});

describe('what a space holds comes first', () => {
  const files = ['docs/Work/Visit.md', 'sheets/Budget/Costs.csv', 'docs/Work/Plan.md'].map((path) => ({ path }));
  it('each part in the order it came, a sheet with its workbook', () => {
    const held = [ref({ app: 'docs', path: 'Work/Plan.md' }), ref({ app: 'sheets', workbook: 'Budget', sheet: 'Rooms' }), ref({ app: 'browser', url: 'https://a.example' })];
    expect(firstOf(held, files).map((f) => f.path)).toEqual(['sheets/Budget/Costs.csv', 'docs/Work/Plan.md', 'docs/Work/Visit.md']);
  });
  it('and with no space open nothing moves', () => {
    expect(firstOf(undefined, files)).toEqual(files);
  });
});
