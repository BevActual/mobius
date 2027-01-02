import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

/** Tasks with the Desk on (docs/design/tasks.md, With the Desk on): the day, what is next beside it, and one field at the foot. */
let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-tasks-desk-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});
const shell = () => mobius!.shell;
const page = (): Locator => shell().locator('.tasks-page');
const field = () => page().getByRole('textbox', { name: 'New task', exact: true });
const file = (list: string) => path.join(userData, 'workspace', 'tasks', `${list}.md`);
const read = (list: string) => { try { return fs.readFileSync(file(list), 'utf8'); } catch { return ''; } };
const put = (at: string, text: string) => { const to = path.join(userData, 'workspace', at); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); };
const day = (after: number) => { const d = new Date(); const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + after); return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`; };
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(600); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}.png`) }); } };
const event = (uid: string, title: string, from: string, to: string) => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART:${day(0).replace(/-/g, '')}T${from}00\r\nDTEND:${day(0).replace(/-/g, '')}T${to}00\r\nSUMMARY:${title}\r\nEND:VEVENT\r\n`;

/** Tasks opened at nine in the morning, whatever the hour is where the test runs. */
async function start(): Promise<void> {
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  const now = new Date();
  await shell().clock.setFixedTime(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0));
  await expect(shell().locator('.dk-back')).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await expect(shell().getByRole('option', { name: /^Tasks/ }).first()).toBeVisible();
  await shell().keyboard.press('Enter');
  await expect(page()).toBeVisible();
}

function aDay(): void {
  put('calendar/Work.ics', `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Other//EN\r\n${event('a', 'Bracket review', '1030', '1200')}${event('b', 'Lunch with Ana', '1300', '1400')}${event('c', 'Supplier call', '1400', '1630')}END:VCALENDAR\r\n`);
  put('tasks/Inbox.md', `# Inbox\n\n- [ ] Pay the parking fine (due ${day(-1)})\n- [ ] Answer Dana about the deposit (when ${day(0)}) (from [Deposit](mail:m1))\n- [ ] Read the wiring note\n- [ ] New bike lights\n- [x] Water the plants (done ${day(0)})\n`);
  put('tasks/P2 build.md', `# P2 build\n\n- [ ] Order the cells (when ${day(0)})\n  - [ ] Ask for two quotes\n- [ ] Print the brackets (when ${day(0)})\n- [ ] Ring the supplier (due ${day(0)} 18:00)\n- [ ] Weigh the pack (when ${day(1)})\n- [ ] Book the test hall (due ${day(9)})\n- [x] Draw the frame (done ${day(-3)})\n`);
  fs.writeFileSync(path.join(userData, 'projects.json'), JSON.stringify([{ id: 'kestrel', name: 'Kestrel P2', rules: {}, threads: [], status: 'in_progress', target: day(9), list: 'P2 build' }]));
}

test('Today is the day: its tasks between its events, what is next beside them, and what is done', async () => {
  aDay();
  await start();
  await expect(page().getByRole('heading', { level: 1 })).toHaveText(/Today\s*5 left/);
  // In the order of the page: the free times with their tasks, the events between them.
  const order = async () => (await page().locator('.tasks-day-work :is(.day-part-name, .day-event, .task-items > .task > .task-line .task-text)').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
  await expect.poll(order).toEqual([
    'Before 10:30', 'Pay the parking fine', 'Answer Dana about the deposit', 'Order the cells', '10:30 Bracket review',
    '12:00 to 1:00 free', 'Print the brackets', '1:00 Lunch with Ana', '2:00 Supplier call',
    'After 4:30', 'Ring the supplier', 'Done 1', 'Water the plants',
  ]);
  await expect(page().getByRole('listitem').filter({ hasText: 'Answer Dana' }).locator('.task-note')).toHaveText('Inbox, from your mail');
  await expect(page().getByRole('listitem').filter({ hasText: 'parking' }).locator('.task-due').first()).toHaveText('Yesterday');
  const next = page().getByRole('complementary', { name: 'After today' });
  await expect(next.getByRole('region', { name: 'Next' }).locator('dd')).toHaveText(['Weigh the pack', 'Kestrel P2 is dueBook the test hall']);
  await expect(next.getByRole('region', { name: 'No date' })).toContainText('Read the wiring note');
  await expect(next.getByRole('region', { name: 'No date' }).getByRole('checkbox', { name: 'Read the wiring note' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) {
    await shell().getByRole('button', { name: 'Close Mobius' }).first().click();
    await shot('today-light');
    await shell().emulateMedia({ colorScheme: 'dark' });
    await shot('today-dark');
    await shell().emulateMedia({ colorScheme: 'light' });
    await resizeWindow(mobius!.app, 1000, 800);
    await shot('today-1000');
    await resizeWindow(mobius!.app, 1440, 900);
  }
  // Showing the order changed nothing in the files.
  expect(read('P2 build')).toContain(`- [ ] Print the brackets (when ${day(0)})\n`);

  // Ticked off, it goes from its place to Done.
  await page().getByRole('checkbox', { name: 'Print the brackets' }).click();
  await expect.poll(() => read('P2 build')).toContain(`- [x] Print the brackets (when ${day(0)}) (done ${day(0)})`);
  await expect(page().getByRole('list', { name: 'Done today' })).toContainText('Print the brackets');
  await expect(page().getByRole('heading', { name: '12:00 to 1:00 free' })).toBeVisible();

  // A space that is due opens its list, with how far it is.
  await next.getByRole('button', { name: 'Kestrel P2 is due' }).click();
  await expect(page().getByRole('heading', { level: 1 })).toContainText('P2 build');
  await expect(page().locator('.tasks-goal-bar')).toBeVisible();
  await shot('list-light');
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('list-dark');
  await shell().emulateMedia({ colorScheme: 'light' });
  await page().getByRole('button', { name: 'Done 2', exact: true }).click();
  await expect(page().getByRole('list', { name: 'Completed' })).toContainText('Draw the frame');
});

test('one field at the foot takes the day in words, from any list, and Ctrl+N goes to it', async () => {
  aDay();
  await start();
  await expect(page().locator('.task-new')).toHaveCount(0);
  await shell().keyboard.press('Control+n');
  await expect(field()).toBeFocused();
  await expect(field()).toHaveAttribute('placeholder', 'Call the bank tomorrow at 9');
  await field().fill('Call the bank tomorrow at 9');
  await expect(page().getByRole('button', { name: /^Deadline Tomorrow, 9:00 AM/ })).toBeVisible();
  await shot('field');
  await field().press('Enter');
  await expect.poll(() => read('Inbox')).toContain(`- [ ] Call the bank (due ${day(1)} 09:00)`);
  await expect(page().getByRole('region', { name: 'Next' })).toContainText('Call the bank');
  // With no day said, it is for today.
  await field().fill('Sweep the shop');
  await field().press('Enter');
  await expect.poll(() => read('Inbox')).toContain(`- [ ] Sweep the shop (when ${day(0)})`);
  await expect(page().locator('.tasks-day-work')).toContainText('Sweep the shop');
  // Down goes to the first task, and up from there back to the field.
  await field().press('ArrowDown');
  await expect(page().locator('.task-line').first()).toBeFocused();
  await shell().keyboard.press('ArrowUp');
  await expect(field()).toBeFocused();
});

test('a task’s own tools are beside it, the lists stand at the left and fold away', async () => {
  aDay();
  await start();
  const details = shell().getByRole('complementary', { name: 'Details' });
  await page().getByRole('region', { name: 'No date' }).getByRole('button', { name: 'New bike lights' }).click();
  await expect(details).toBeVisible();
  await shot('details');
  await details.getByRole('switch', { name: 'Flagged' }).click();
  await expect.poll(() => read('Inbox')).toContain('- [ ] New bike lights (flagged)');
  await details.getByRole('button', { name: 'Mark done' }).click();
  await expect.poll(() => read('Inbox')).toContain('- [x] New bike lights');
  await expect(details).toBeHidden();

  // The lists stand at the left; choosing one shows it, and the key folds them away and brings them back, also after a restart.
  await shell().getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Search tasks' }).click();
  const lists = shell().getByRole('navigation', { name: 'Lists' });
  await expect(shell().getByRole('searchbox', { name: 'Search tasks' })).toBeFocused();
  await lists.getByRole('button', { name: /^P2 build/ }).click();
  await expect(page().getByRole('heading', { level: 1 })).toContainText('P2 build');
  await expect(lists).toBeVisible();
  await shell().keyboard.press('Alt+l');
  await expect(lists).toBeHidden();
  await shot('folded');
  await shell().reload();
  await expect(page()).toBeVisible();
  await expect(lists).toBeHidden();
  await shell().getByRole('button', { name: 'Show the list' }).click();
  await expect(lists).toBeVisible();
  // In a small window they open over the page, and go once one is chosen.
  await resizeWindow(mobius!.app, 720, 800);
  await expect(lists).toBeHidden();
  // The same button opens them and puts them away, and so does the key.
  await shell().getByRole('button', { name: 'Show the list' }).click();
  await expect(lists).toBeVisible();
  await shot('small-lists');
  await shell().getByRole('button', { name: 'Hide the list' }).click();
  await expect(lists).toBeHidden();
  await shell().keyboard.press('Alt+l');
  await lists.getByRole('button', { name: /^Today/ }).click();
  await expect(lists).toBeHidden();
  await expect(page().getByRole('heading', { level: 1 })).toContainText('Today');
});

test('in a small window, what is next is under the day', async () => {
  aDay();
  await start();
  await resizeWindow(mobius!.app, 720, 800);
  await shell().getByRole('button', { name: 'Close Mobius' }).or(shell().getByRole('button', { name: 'Hide Mobius' })).first().click({ timeout: 3000 }).catch(() => undefined);
  const next = page().getByRole('complementary', { name: 'After today' });
  await expect.poll(async () => { const a = await next.boundingBox(), b = await page().locator('.tasks-day-work').boundingBox(); return !!a && !!b && a.y >= b.y + b.height; }).toBe(true);
  await shot('small');
  expect(await page().evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('a chosen row reaches as far out as the events, and the offer of a list stands under its name', async () => {
  aDay();
  fs.writeFileSync(path.join(userData, 'projects.json'), JSON.stringify([{ id: 'kestrel', name: 'Kestrel P2', rules: {}, threads: [], status: 'in_progress' }]));
  await start();
  const left = async (at: Locator) => (await at.boundingBox())!.x;
  const title = page().getByRole('heading', { level: 1 });
  const row = page().locator('.tasks-day-work .task-line').first();
  await row.click({ position: { x: 300, y: 8 } });
  await shot('row-chosen');
  const box = (await row.boundingBox())!, event = (await page().locator('.day-event').first().boundingBox())!;
  expect(Math.round(box.x)).toBe(Math.round(event.x));
  expect(Math.round(box.width)).toBe(Math.round(event.width));
  expect(Math.abs(await left(row.locator('.task-check')) - await left(title))).toBeLessThan(1);

  await shell().evaluate(() => localStorage.setItem('mobius.work.space', 'kestrel'));
  await shell().reload();
  await shell().getByRole('navigation', { name: 'Lists' }).getByRole('button', { name: /^P2 build/ }).click();
  const offer = page().getByRole('button', { name: 'Use this list for Kestrel P2' });
  for (const width of [1440, 900, 760]) {
    await resizeWindow(mobius!.app, width, 800);
    // The words, not the button's own padding.
    await expect.poll(async () => Math.abs(await left(offer) + 8 - await left(title))).toBeLessThan(1);
    await shot(`offer-${width}`);
  }
});

test('a new list is ready for its first task, says it is empty, and is the space’s it was made in', async () => {
  aDay();
  fs.writeFileSync(path.join(userData, 'projects.json'), JSON.stringify([{ id: 'kestrel', name: 'Kestrel P2', rules: {}, threads: [] }]));
  await start();
  await shell().evaluate(() => localStorage.setItem('mobius.work.space', 'kestrel'));
  await shell().reload();
  const lists = shell().getByRole('navigation', { name: 'Lists' });
  await expect(lists).toBeVisible();
  // From the menu in the corner, also while the lists are folded away.
  await shell().keyboard.press('Alt+l');
  await expect(lists).toBeHidden();
  await shell().locator('.one-bar').getByRole('button', { name: /Tasks/ }).first().click();
  await shell().getByRole('menuitem', { name: 'New list' }).click();
  await shell().getByRole('textbox', { name: 'List name' }).fill('Release tests');
  await shell().keyboard.press('Enter');
  await expect(page().getByRole('heading', { level: 1 })).toHaveText('Release tests');
  await expect(field()).toBeFocused();
  const empty = page().getByText('No tasks yet. Add the first one below');
  await expect(empty).toBeVisible();
  await expect(page()).not.toContainText('All done');
  const box = async (at: Locator) => (await at.boundingBox())!;
  // The list may still be sliding in.
  await expect.poll(async () => Math.abs((await box(empty)).x - (await box(page().getByRole('heading', { level: 1 }))).x)).toBeLessThan(1);
  await shot('new-list');

  // It is the space's from the start, and can be taken out again.
  const goal = page().getByRole('region', { name: 'Goal of Kestrel P2' });
  await expect(goal).toBeVisible();

  // Several pasted at once: what is said about them is clear of the field, also while the next one is typed.
  await field().evaluate((el) => { const data = new DataTransfer(); data.setData('text/plain', '- [ ] Try the installer\n- [ ] Open every app\n- [ ] Write it up by Monday'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); });
  const said = shell().getByText('3 tasks added to Release tests').locator('..');
  await expect(said).toBeVisible();
  const clear = async () => { const s = await box(said), f = await box(page().locator('.ui-foot-field')); return f.y - (s.y + s.height); };
  await expect.poll(clear).toBeGreaterThanOrEqual(4);
  await shell().keyboard.type('Tell the others tomorrow');
  await expect.poll(clear).toBeGreaterThanOrEqual(4);
  await shot('new-list-said');
  await shell().keyboard.press('Enter');
  await expect.poll(() => read('Release tests')).toContain(`- [ ] Tell the others (due ${day(1)})`);

  // With nothing planned yet the space's line is its name and the count; the rest waits under Details, and stays once used.
  await expect(goal).toHaveText(/^Kestrel P2\s*0 of 4 done\s*Details$/);
  await shot('goal-quiet');
  // With the first one done the bar comes, and nothing else.
  await page().getByRole('checkbox', { name: 'Open every app' }).click();
  await expect(goal).toHaveText(/^Kestrel P2\s*1 of 4 done\s*Details$/);
  await expect(goal.locator('.tasks-goal-bar')).toBeVisible();
  await shot('goal-one-done');
  await goal.getByRole('button', { name: 'Details' }).click();
  await shot('new-list-goal');
  await goal.getByLabel('Target day').fill(day(9));
  await goal.getByRole('button', { name: 'Details' }).click();
  await expect(goal.getByLabel(/^Target day, /)).toBeVisible();
  await expect(goal.getByRole('combobox', { name: 'Status' })).toHaveCount(0);
  await goal.getByLabel(/^Target day/).fill('');
  await expect(goal.getByText('Add a day')).toBeVisible();
  await goal.getByRole('button', { name: 'Details' }).click();
  await goal.getByRole('button', { name: 'Take this list out of Kestrel P2' }).click();
  await expect(goal).toBeHidden();
  await expect(page().getByRole('button', { name: 'Use this list for Kestrel P2' })).toBeVisible();

  // In a small window the lists go once the new one is named, and the field has the keyboard there too.
  await resizeWindow(mobius!.app, 720, 800);
  // Pressed before the window has become small, it opens the lists as they stand in a large one, and they go as it does.
  const newList = shell().getByRole('button', { name: 'New list' });
  await expect(async () => {
    if (!await newList.isVisible()) await shell().keyboard.press('Alt+l');
    await expect(newList).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await newList.click();
  await shell().getByRole('textbox', { name: 'List name' }).fill('Later');
  await shell().keyboard.press('Enter');
  await expect(page().getByRole('heading', { level: 1 })).toHaveText('Later');
  await expect(field()).toBeFocused();
  await shot('new-list-small');
});

test('tasks made from a note a space holds go to the space’s list, which stays its own under another name', async () => {
  aDay();
  put('notes/Work/Plan.md', '# Plan\n\nCall the printer about the posters.\n');
  put('notes/Work/Other.md', '# Other\n\nBuy new tires.\n');
  const item = { id: 'i1', app: 'notes', ref: JSON.stringify({ app: 'notes', path: 'Work/Plan.md', title: 'Plan' }), label: 'Plan' };
  fs.writeFileSync(path.join(userData, 'projects.json'), JSON.stringify([{ id: 'kestrel', name: 'Kestrel P2', rules: {}, threads: [], list: 'P2 build', items: [item] }]));
  await start();
  const space = () => (JSON.parse(fs.readFileSync(path.join(userData, 'projects.json'), 'utf8')) as { list?: string }[])[0];
  const lists = shell().getByRole('navigation', { name: 'Lists' });
  await lists.getByRole('button', { name: /^P2 build/ }).click();
  await lists.getByRole('button', { name: 'More for P2 build' }).click({ force: true });
  await shell().getByRole('menuitem', { name: 'Rename…' }).click();
  await shell().getByRole('textbox', { name: 'New name for P2 build' }).fill('Kestrel parts');
  await shell().keyboard.press('Enter');
  await expect(page().getByRole('heading', { level: 1 })).toContainText('Kestrel parts');
  await expect.poll(() => space()?.list).toBe('Kestrel parts');
  await expect(page().getByRole('region', { name: 'Goal of Kestrel P2' })).toBeVisible();

  const makeFrom = async (note: string, words: string) => {
    await shell().getByRole('navigation', { name: 'Places in Notes' }).getByRole('button', { name: /^All notes/ }).click();
    await shell().getByRole('region', { name: 'All notes' }).getByRole('button', { name: new RegExp(`^${note}, `) }).click();
    await shell().getByRole('textbox', { name: 'Note text' }).getByText(words).click({ clickCount: 3 });
    await shell().getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Make a task' }).click();
  };
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await expect(shell().getByRole('option', { name: /^Notes/ }).first()).toBeVisible();
  await shell().keyboard.press('Enter');
  await makeFrom('Plan', 'Call the printer about the posters.');
  await expect(shell().getByRole('status').filter({ hasText: 'Added to Kestrel parts' })).toBeVisible();
  await expect.poll(() => read('Kestrel parts')).toContain('- [ ] Call the printer about the posters.');
  await makeFrom('Other', 'Buy new tires.');
  await expect(shell().getByRole('status').filter({ hasText: 'Added to Inbox' })).toBeVisible();
});
