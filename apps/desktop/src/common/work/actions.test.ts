import { describe, expect, it } from 'vitest';
import { describeAction, previewArguments } from './actions';
import { rememberTitles } from './titles';

describe('actions in plain words', () => {
  it('says what each tool would do, with what it would touch', () => {
    expect(describeAction('browser.open', { url: 'https://www.example.com/a?b' })).toBe('open www.example.com in the browser');
    expect(describeAction('tasks.add', { list: 'Work', tasks: [{ text: 'Send the budget' }] })).toBe('add “Send the budget” to Work in Tasks');
    expect(describeAction('tasks.add', { list: 'Work', tasks: [{ text: 'Send the budget' }, { text: 'Order chairs' }] })).toBe('add 2 tasks to Work in Tasks');
    expect(previewArguments('tasks.add', { list: 'Work', tasks: [{ text: 'Send the budget' }, { text: 'Order chairs' }] })).toEqual({ label: 'The tasks', text: 'Send the budget\nOrder chairs', mono: false });
    expect(describeAction('tasks.add', { list: 'Inbox', text: 'Water the plants' })).toBe('add “Water the plants” to Inbox in Tasks');
    // Round 27: both showed as their raw tool names in the step rows.
    expect(describeAction('design.edit', { design: 'designs/Charging.design', add: [] })).toBe('change the design “Charging”');
    expect(describeAction('photos.edit', { album: 'Trip', photos: ['a.jpg', 'b.jpg'], adjustment: {} })).toBe('change the look of 2 photos in “Trip”');
    expect(describeAction('files.write', { path: 'notes/Work/Plan.md' })).toBe('write the note “Work › Plan”');
    rememberTitles('docs', [{ pages: [{ path: 'Work/Untitled.md', title: 'Round 1 plan' }] }]);
    expect(describeAction('files.edit', { path: 'docs/Work/Untitled.md' })).toBe('change the document “Work › Round 1 plan”');
    rememberTitles('docs', []);
    expect(describeAction('files.edit', { path: 'tasks/Groceries.md' })).toBe('change the task list “Groceries”');
    expect(describeAction('calendar.free', { with: ['Sam'], minutes: 60 })).toBe('look for a time when you and Sam are free');
    expect(describeAction('files.move', { folder: 'Downloads', moves: [{ from: 'a.pdf', to: 'Documents/a.pdf' }, { from: 'b.jpg', to: 'Pictures/b.jpg' }] })).toBe('move files and folders in “Downloads”');
    expect(previewArguments('files.move', { folder: 'Downloads', moves: [{ from: 'a.pdf', to: 'Documents/a.pdf' }] })).toEqual({ label: 'The moves', text: 'a.pdf → Documents/a.pdf', mono: true });
    expect(describeAction('files.rename', { folder: 'Lisbon trip', name: 'Lisbon {n}' })).toBe('rename files in “Lisbon trip”');
    expect(previewArguments('files.rename', { folder: 'Lisbon trip', name: 'Lisbon {n}', match: 'IMG_*.jpg' })).toEqual({ label: 'The new names', text: 'IMG_*.jpg → Lisbon {n}', mono: true });
    const receipts = { folder: 'Downloads', moves: [{ from: '*receipt*', to: 'Receipts' }] };
    expect(describeAction('files.move', receipts)).toBe('move files and folders in “Downloads”');
    expect(previewArguments('files.move', receipts)!.text).toBe('Every file named *receipt* → Receipts');
    expect(previewArguments('files.move', { folder: 'Downloads', plan: 'kind' })).toEqual({ label: 'The moves', text: 'Each loose file in Downloads into a folder for its kind, keeping its name', mono: false });
    expect(describeAction('calendar.add', { title: 'Dentist', start: 'nonsense' })).toBe('add “Dentist” to your calendar on nonsense');
    expect(describeAction('calendar.add', {})).toBe('add an event to your calendar');
    expect(describeAction('calendar.list', {})).toBe('read your calendar');
    expect(describeAction('calendar.update', { calendar: 'Work (iCloud)', id: 'x' })).toBe('change an event in the calendar “Work (iCloud)”');
    expect(describeAction('memory.remember', { text: 'Prefers boutique hotels' })).toBe('remember that “Prefers boutique hotels”');
    expect(describeAction('sessions.search', { query: 'casa amora' })).toBe('search your past conversations for “casa amora”');
  });
  it('says what the newer apps’ tools would do, and previews what they would use', () => {
    expect(describeAction('files.write', { path: 'boards/Offsite/Ideas.json' })).toBe('write the board “Offsite › Ideas”');
    expect(describeAction('files.edit', { path: 'code/site/src/app.ts' })).toBe('change “src/app.ts” in the project “site”');
    expect(describeAction('db.execute', { database: 'Trips', sql: 'DELETE FROM x' })).toBe('change the database “Trips”');
    expect(describeAction('db.column', { database: 'Shop', table: 'parts', name: 'Cost', kind: 'work' })).toBe('put the worked-out column “Cost” in parts in “Shop”');
    expect(describeAction('db.column', { database: 'Shop', table: 'parts', name: 'Maker', kind: 'link', to: 'suppliers' })).toBe('link “Maker” in parts to suppliers, in “Shop”');
    expect(previewArguments('db.column', { database: 'Shop', table: 'suppliers', name: 'Spent', kind: 'add', from: 'parts', link: 'Maker', how: 'sum', column: 'Cost' })?.text).toBe('Add up Cost of the parts that link here');
    expect(previewArguments('db.column', { kind: 'link', to: 'suppliers', add_missing: true })?.text).toBe('Names that suppliers does not have are added to it as new rows.');
    expect(describeAction('drives.write', { drive: 'Cloud', path: 'Plans/road map.md', version: '"v2"' })).toBe('replace “Plans/road map.md” on the drive “Cloud”');
    expect(describeAction('drives.delete', { path: 'Old' })).toBe('delete “Old” on your drive');
    expect(describeAction('web.search', { query: 'lisbon venues' })).toBe('search the web for “lisbon venues”');
    expect(previewArguments('files.write', { path: 'notes/a.md', content: '# Budget\n\n- Hotel\n' })).toEqual({ label: 'What it will write', text: '# Budget\n\n- Hotel', mono: false });
    expect(previewArguments('files.write', { path: 'boards/a.json', content: '{}' })?.mono).toBe(true);
    expect(previewArguments('files.write', { path: 'notes/a.md', content: Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n') })?.text.endsWith('… 6 more lines')).toBe(true);
    expect(previewArguments('db.query', { sql: 'SELECT 1' })).toEqual({ label: 'The statement', text: 'SELECT 1', mono: true });
    expect(previewArguments('tasks.add', { text: 'x' })).toBeNull();
  });

  it('has no words for tools it does not know, and copes with missing arguments', () => {
    expect(describeAction('mcp.github.create_issue', {})).toBeNull();
    expect(describeAction('browser.open', null)).toBe('open a page in the browser');
    expect(describeAction('tasks.add', { text: 'x'.repeat(200) })).toMatch(/^add “x+…” to Inbox in Tasks$/);
  });
  it('counts the tasks and events one call adds with more', () => {
    expect(describeAction('tasks.update', { list: 'Work', task: 'A', time: '09:00', more: [{ task: 'B' }, { task: 'C' }] })).toBe('change 3 tasks in Work');
    expect(describeAction('calendar.suggest', { title: 'A', start: '2026-11-16T09:00', more: [{ title: 'B' }] })).toMatch(/^suggest 2 events for /);
  });
});
