import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, recordedNotices, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-tasks-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
/** The tools in the bar, by name, in order. */
const page = (): Locator => shell().locator('.tasks-page');
/** A shared pop-up in Details (Repeat, List): open it and pick a choice by its words. */
async function choose(scope: Locator, label: string, choice: string): Promise<void> {
  await scope.getByRole('combobox', { name: label, exact: true }).click();
  await shell().getByRole('option', { name: choice, exact: true }).click();
}
const lists = (): Locator => shell().getByRole('navigation', { name: 'Lists' });
/** Details: the right panel while a task is picked. */
const details = (): Locator => shell().getByRole('complementary', { name: 'Details' });
const todo = (): Locator => page().getByRole('list', { name: 'To do' });
const file = (list: string) => path.join(userData, 'workspace', 'tasks', `${list}.md`);
const isoToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Tasks with the lists at the left. */
async function start(replies: ModelReply[] = []): Promise<void> {
  // What a test's Mobius starts with (harness.ts), as those are only written where there are no choices yet.
  fs.writeFileSync(path.join(userData, 'preferences.json'), JSON.stringify({ agentPrivateUrls: true, setupDone: true, approvalMode: 'manual', morningBrief: false, foresight: 'off' }));
  deskFrom(userData);
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  // Room for the whole toolbar: in a narrow window its controls move into the ⋯ menu.
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  await expect(page()).toBeVisible();
  await expect(lists()).toBeVisible();
}

test('a task typed into a list is a line in a real file, and ticking it off folds it away', async () => {
  await start();
  await lists().getByRole('button', { name: /^Inbox/ }).click();
  await expect(shell().locator('.toolbar-sub')).toHaveText('Inbox');
  const field = page().getByRole('textbox', { name: 'New task', exact: true });
  await field.fill('Call the plumber');
  await field.press('Enter');
  await expect(todo().getByRole('checkbox', { name: 'Call the plumber' })).toBeVisible();
  await expect(field).toHaveValue('');
  expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
  expect(fs.readFileSync(file('Inbox'), 'utf8')).toBe('# Inbox\n\n- [ ] Call the plumber\n');
  await expect(lists().getByRole('button', { name: /^Inbox/ })).toContainText('1');

  await todo().getByRole('checkbox', { name: 'Call the plumber' }).click();
  await expect(todo().getByRole('checkbox')).toHaveCount(0);
  await expect(page().getByText('Done 1', { exact: true })).toBeVisible();
  await expect.poll(() => fs.readFileSync(file('Inbox'), 'utf8')).toBe(`# Inbox\n\n- [x] Call the plumber (done ${isoToday()})\n`);
  // Clearing them is in the Completed fold's own menu (and the window's ⋯ menu), not a button in the toolbar.
  await page().getByRole('button', { name: 'More for Completed' }).click({ force: true });
  await shell().getByRole('menuitem', { name: 'Clear 1 completed' }).click();
  await expect(page().getByText('Done 1', { exact: true })).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Inbox'), 'utf8')).toBe('# Inbox\n\n');
});

test('a list file another program adds while Mobius is open is there when Tasks comes back on screen', async () => {
  await start();
  await expect(lists().getByRole('button', { name: /^Inbox/ })).toBeVisible();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  await expect(page()).toBeHidden();
  fs.writeFileSync(file('Errands'), '# Errands\n\n- [ ] Post the parcel\n');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  await expect(lists().getByRole('button', { name: /^Errands/ })).toBeVisible();
});

test('"task …" in Ctrl+K adds a task to Inbox, with the day said at the end, without leaving the app', async () => {
  await start();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('task Water the plants tomorrow');
  const row = shell().getByRole('option', { name: /Add task “Water the plants”/ });
  await expect(row).toContainText('to Inbox, due');
  await row.click();
  await expect(shell().getByText('Added to Inbox')).toBeVisible();
  await expect.poll(() => fs.existsSync(file('Inbox')) ? fs.readFileSync(file('Inbox'), 'utf8') : '').toContain('- [ ] Water the plants');
  await lists().getByRole('button', { name: /^Inbox/ }).click();
  await expect(todo().getByRole('checkbox', { name: 'Water the plants' })).toBeVisible();
});

test('rewording, dates in plain words, new lists, and Today gathering from every list', async () => {
  fs.mkdirSync(path.dirname(file('Home')), { recursive: true });
  fs.writeFileSync(file('Home'), `# Home\nThoughts stay.\n- [ ] Paint the door (due ${isoToday()})\n- [ ] Fix the tap (due 2001-01-01)\n- [ ] Someday\n`);
  await start();
  // Today opens first and lists what is due or late, from every list, with the list it is in.
  await expect(shell().locator('.toolbar-sub')).toHaveText('Today');
  await expect(todo().getByRole('checkbox')).toHaveCount(2);
  await expect(todo().locator('.task').first()).toContainText('Fix the tap');
  await expect(todo().locator('.task').first().locator('.task-meta .task-due')).toHaveAttribute('data-tone', 'late');
  await expect(todo().locator('.task').nth(1)).toContainText('Home');
  // The Mobius panel's Glance counts the day across every list: one late, one more for today, none flagged.
  await expect(shell().getByRole('region', { name: 'Your day' }).locator('.glance-fact')).toHaveText([/Overdue\s*1/, /Today\s*1/, /Flagged\s*0/]);

  await lists().getByRole('button', { name: /^Home/ }).click();
  await page().getByRole('button', { name: 'Someday', exact: true }).click();
  const edit = page().getByRole('textbox', { name: 'Edit Someday' });
  await edit.fill('Clean the gutters');
  await edit.press('Enter');
  await expect(todo().getByRole('checkbox', { name: 'Clean the gutters' })).toBeVisible();
  await page().getByRole('button', { name: 'Fix the tap', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'No deadline' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toBe(`# Home\nThoughts stay.\n- [ ] Paint the door (due ${isoToday()})\n- [ ] Fix the tap\n- [ ] Clean the gutters\n`);

  // A change another editor makes to the file shows when the list is opened again.
  fs.appendFileSync(file('Home'), '- [ ] Added in another editor\n');
  await lists().getByRole('button', { name: /^Today/ }).click();
  await lists().getByRole('button', { name: /^Home/ }).click();
  await expect(todo().getByRole('checkbox', { name: 'Added in another editor' })).toBeVisible();

  await shell().getByRole('button', { name: 'New list' }).click();
  await shell().getByRole('textbox', { name: 'List name' }).fill('Groceries');
  await shell().getByRole('textbox', { name: 'List name' }).press('Enter');
  await expect(shell().locator('.toolbar-sub')).toHaveText('Groceries');
  expect(fs.existsSync(file('Groceries'))).toBe(true);
});

test('the agent adds a task from the panel beside the list, and it appears without taking focus', async () => {
  await start([callsTool('tasks-add', { list: 'Inbox', text: 'Book the dentist', due: '2001-02-03' }), says(['Added it to your Inbox.'])]);
  await lists().getByRole('button', { name: /^Inbox/ }).click();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Remind me to book the dentist, it was due 3 February 2001');
  await composer.press('Enter');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Added it to your Inbox.');
  const row = todo().locator('.task', { hasText: 'Book the dentist' });
  await expect(row).toBeVisible();
  await expect(row.locator('.task-meta .task-due')).toHaveAttribute('data-tone', 'late');
  expect(fs.readFileSync(file('Inbox'), 'utf8')).toContain('- [ ] Book the dentist (due 2001-02-03)');
  // The list changed under the person, but focus stayed where they were (in the agent panel).
  expect(await page().evaluate((el) => el.contains(document.activeElement))).toBe(false);
});

test('a task Mobius adds is marked as it lands, and Keep comes when the turn ends', async () => {
  // The answer comes slowly, so the turn is still running when the task is in the list.
  await start([callsTool('tasks-add', { list: 'Inbox', text: 'Call the venue' }), says(['Added ', 'it to your Inbox.'], 3000)]);
  await lists().getByRole('button', { name: /^Inbox/ }).click();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Remind me to call the venue');
  await composer.press('Enter');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  const row = todo().locator('.task', { hasText: 'Call the venue' });
  await expect(row).toHaveAttribute('data-proposed', 'true');
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).not.toHaveText('Added it to your Inbox.');
  await expect(page().getByRole('button', { name: 'Keep' })).toHaveCount(0);
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Added it to your Inbox.', { timeout: 15_000 });
  await expect(page().getByRole('button', { name: 'Keep' })).toBeVisible();
  await expect(row).toHaveAttribute('data-proposed', 'true');
});

test('a suggestion in Tasks attaches the open list, so the agent sees what is on it', async () => {
  fs.mkdirSync(path.dirname(file('Inbox')), { recursive: true });
  fs.writeFileSync(file('Inbox'), '# Inbox\n\n- [ ] Write the report\n');
  await start([says(['Start with the report.'])]);
  await lists().getByRole('button', { name: /^Inbox/ }).click();
  await shell().getByRole('group', { name: 'Suggestions' }).getByRole('button', { name: 'Plan my day' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Start with the report.');
  expect(JSON.stringify(model!.requests.at(-1)?.messages ?? [])).toContain('Write the report');
});

test('details beside the list: notes, a flag, subtasks and another list, all plain Markdown in the file', async () => {
  fs.mkdirSync(path.dirname(file('Home')), { recursive: true });
  fs.writeFileSync(file('Home'), '# Home\n\n- [ ] Paint the door\n- [ ] Fix the tap\n');
  fs.writeFileSync(file('Garden'), '# Garden\n\n');
  await start();
  await lists().getByRole('button', { name: /^Home/ }).click();
  // The row's tools show on hover, after its date and flag.
  await page().getByRole('button', { name: 'Paint the door', exact: true }).hover();
  await page().getByRole('button', { name: 'Details for Paint the door' }).click();
  // Hiding the panel puts the task down; picking it again brings Details back.
  await shell().getByRole('button', { name: 'Hide the inspector' }).click();
  await expect(shell().getByRole('complementary', { name: 'Details' })).toHaveCount(0);
  // The row's tools show on hover, after its date and flag.
  await page().getByRole('button', { name: 'Paint the door', exact: true }).hover();
  await page().getByRole('button', { name: 'Details for Paint the door' }).click();
  const details = shell().getByRole('complementary', { name: 'Details' });
  await details.getByRole('textbox', { name: 'Notes' }).fill('White, not gray.');
  await details.getByRole('switch', { name: 'Flagged' }).click();
  await expect(details.getByRole('switch', { name: 'Flagged' })).toBeChecked();
  await details.getByRole('textbox', { name: 'New subtask' }).fill('Buy brushes');
  await details.getByRole('textbox', { name: 'New subtask' }).press('Enter');
  await expect(details.getByRole('checkbox', { name: 'Buy brushes' })).toBeVisible();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toBe('# Home\n\n- [ ] Paint the door (flagged)\n  White, not gray.\n  - [ ] Buy brushes\n- [ ] Fix the tap\n');
  // The row shows the note, the flag and how many subtasks are done; Flagged gathers it.
  const row = todo().locator('.task', { hasText: 'Paint the door' }).first();
  await expect(row.locator('.task-note')).toHaveText('White, not gray.');
  // Open in the details, the row shows its tools where the flag and date were: Unflag says it is flagged.
  await expect(row.getByRole('button', { name: 'Unflag Paint the door' })).toHaveAttribute('aria-pressed', 'true');
  await expect(row.locator('.task-subcount')).toHaveText('0/1');
  await choose(details, 'List', 'Garden');
  await expect.poll(() => fs.readFileSync(file('Garden'), 'utf8')).toBe('# Garden\n\n- [ ] Paint the door (flagged)\n  White, not gray.\n  - [ ] Buy brushes\n');
  // The move writes the new list, then takes the task out of the old one: two writes, so wait for the second.
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toBe('# Home\n\n- [ ] Fix the tap\n');
  await lists().getByRole('button', { name: /^Flagged/ }).click();
  await expect(shell().locator('.toolbar-sub')).toHaveText('Flagged');
  await expect(todo().getByRole('checkbox', { name: 'Paint the door' })).toBeVisible();
});

test('a date said in words becomes the due date, and a deleted task or list comes back with Undo', async () => {
  fs.mkdirSync(path.dirname(file('Home')), { recursive: true });
  fs.writeFileSync(file('Home'), '# Home\n\n- [ ] Paint the door\n  White, not gray.\n- [ ] Fix the tap\n');
  await start();
  await lists().getByRole('button', { name: /^Home/ }).click();
  const field = page().getByRole('textbox', { name: 'New task', exact: true });
  await field.fill('Call the plumber tomorrow');
  await expect(page().getByRole('button', { name: /^Deadline Tomorrow/ })).toBeVisible();
  await field.press('Enter');
  const tomorrow = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain(`- [ ] Call the plumber (due ${tomorrow})`);
  // Taking the chip back keeps the words as they were typed.
  await field.fill('Read Friday');
  await page().getByRole('button', { name: /^Deadline .*Keep “Friday” as words/ }).click();
  await field.press('Enter');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [ ] Read Friday\n');

  // The row's tools show on hover, after its date and flag.
  await page().getByRole('button', { name: 'Paint the door', exact: true }).hover();
  await page().getByRole('button', { name: 'Details for Paint the door' }).click();
  await details().getByRole('button', { name: 'Delete task' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).not.toContain('Paint the door');
  await page().getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [ ] Paint the door\n  White, not gray.\n- [ ] Fix the tap\n');

  await lists().getByRole('button', { name: 'More for Home' }).click({ force: true });
  await shell().getByRole('menuitem', { name: 'Rename…' }).click();
  await shell().getByRole('textbox', { name: 'New name for Home' }).fill('House');
  await shell().getByRole('textbox', { name: 'New name for Home' }).press('Enter');
  await expect(shell().locator('.toolbar-sub')).toHaveText('House');
  expect(fs.existsSync(file('Home'))).toBe(false);
  await lists().getByRole('button', { name: 'More for House' }).click({ force: true });
  await shell().getByRole('menuitem', { name: 'Delete list…' }).click();
  await shell().getByRole('alertdialog', { name: 'Delete House?' }).getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => fs.existsSync(file('House'))).toBe(false);
  await expect(shell().locator('.toolbar-sub')).toHaveText('Today');
  await page().getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.existsSync(file('House'))).toBe(true);
  await expect(shell().locator('.toolbar-sub')).toHaveText('House');
});

test('Upcoming sorts by day, a task has a right-click menu, and the keyboard moves through and acts on tasks', async () => {
  const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  fs.mkdirSync(path.dirname(file('Home')), { recursive: true });
  fs.writeFileSync(file('Home'), `# Home\n\n- [ ] Pay the gas bill (due ${day(-2)})\n- [ ] Fix the tap (due ${day(0)})\n- [ ] Paint the door (due ${day(1)})\n- [ ] Sand the shelf (when ${day(2)}) (due ${day(5)})\n`);
  fs.writeFileSync(file('Garden'), '# Garden\n\n');
  await start();
  await lists().getByRole('button', { name: /^Upcoming/ }).click();
  await expect(shell().locator('.toolbar-sub')).toHaveText('Upcoming');
  // Only what is after today, each on the day it is planned for, else its deadline (late and today's are in Today).
  await expect(page().getByRole('checkbox', { name: 'Pay the gas bill' })).toHaveCount(0);
  await expect(page().getByRole('region', { name: 'Tomorrow' }).getByRole('checkbox', { name: 'Paint the door' })).toBeVisible();
  await expect(page().locator('.tasks-day').nth(1).getByRole('checkbox', { name: 'Sand the shelf' })).toBeVisible();
  // A deadline says it is one, so it never reads as the planned day; how the list shows is under its name.
  await expect(page().locator('.task', { hasText: 'Sand the shelf' })).toContainText(/Due \w+/);
  await expect(page().getByRole('button', { name: /^Show: / })).toHaveCount(0);
  // Its deadline is another day, so the row still says it.
  await expect(page().locator('.task', { hasText: 'Sand the shelf' }).locator('.task-meta .task-due')).toBeVisible();

  // Right-click: flag it, then move it to another list.
  await lists().getByRole('button', { name: /^Home/ }).click();
  const tap = todo().locator('.task-line', { hasText: 'Fix the tap' });
  await tap.click({ button: 'right', position: { x: 4, y: 4 } });
  await shell().getByRole('menuitem', { name: 'Flag', exact: true }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain(`- [ ] Fix the tap (due ${day(0)}) (flagged)`);
  await tap.click({ button: 'right', position: { x: 4, y: 4 } });
  await shell().getByRole('menuitem', { name: 'Deadline tomorrow' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain(`- [ ] Fix the tap (due ${day(1)})`);
  await tap.click({ button: 'right', position: { x: 4, y: 4 } });
  await shell().getByRole('menuitem', { name: 'Move to Garden' }).click();
  await expect.poll(() => fs.readFileSync(file('Garden'), 'utf8')).toContain('Fix the tap');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).not.toContain('Fix the tap');
  // The list has been drawn again without it, so the arrow keys below move through the rows that stay.
  await expect(todo().locator('.task-line', { hasText: 'Fix the tap' })).toHaveCount(0);

  // Keyboard: down from the add field, down again, ⌘/Ctrl+I opens details, Space ticks (Ctrl+Z unticks), Delete deletes.
  await page().getByRole('textbox', { name: 'New task', exact: true }).press('ArrowDown');
  await expect(todo().locator('.task-line', { hasText: 'Pay the gas bill' })).toBeFocused();
  await shell().keyboard.press('ArrowDown');
  const door = todo().locator('.task-line', { hasText: 'Paint the door' });
  await expect(door).toBeFocused();
  await shell().keyboard.press('Control+i');
  await expect(details().getByRole('textbox', { name: 'Task', exact: true })).toHaveValue('Paint the door');
  await door.focus();
  await shell().keyboard.press('Space');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [x] Paint the door');
  // The keyboard stays in the list, on the task after the one that left; Ctrl+Z takes the tick back.
  await expect(todo().locator('.task-line', { hasText: 'Sand the shelf' })).toBeFocused();
  await expect(page().getByRole('status')).toContainText('Completed “Paint the door”');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [ ] Paint the door');
  await todo().locator('.task-line', { hasText: 'Pay the gas bill' }).focus();
  await shell().keyboard.press('Delete');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).not.toContain('Pay the gas bill');
  await page().getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('Pay the gas bill');
});

test('a task can have a time and repeat: typed in words, set in Details, and ticking it off moves it to its next day', async () => {
  const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  fs.mkdirSync(path.dirname(file('Home')), { recursive: true });
  fs.writeFileSync(file('Home'), `# Home\n\n- [ ] Water the plants (due ${day(0)} 08:00) (every week)\n- [ ] Fix the tap\n`);
  await start();
  await lists().getByRole('button', { name: /^Home/ }).click();
  // The row says it repeats; ticking it off moves it a week on and leaves it open.
  await expect(todo().locator('.task', { hasText: 'Water the plants' }).getByRole('img', { name: 'Repeats every week' })).toBeVisible();
  await todo().getByRole('checkbox', { name: 'Water the plants' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain(`- [ ] Water the plants (due ${day(7)} 08:00) (every week)`);
  await expect(todo().getByRole('checkbox', { name: 'Water the plants' })).toBeVisible();

  // A time said after the day sets both.
  const field = page().getByRole('textbox', { name: 'New task', exact: true });
  await field.fill('Call the plumber tomorrow at 3pm');
  await field.press('Enter');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain(`- [ ] Call the plumber (due ${day(1)} 15:00)`);

  // Details: a date, then a time and a repeat; no date clears the time too.
  // The row's tools show on hover, after its date and flag.
  await page().getByRole('button', { name: 'Fix the tap', exact: true }).hover();
  await page().getByRole('button', { name: 'Details for Fix the tap' }).click();
  const details = shell().getByRole('complementary', { name: 'Details' });
  await page().getByRole('button', { name: 'Fix the tap', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Deadline tomorrow' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain(`- [ ] Fix the tap (due ${day(1)})`);
  // Time is the shared time field: type it, and leaving the field keeps it.
  await details.getByRole('combobox', { name: 'Time', exact: true }).fill('09:30');
  await details.getByRole('combobox', { name: 'Time', exact: true }).press('Tab');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain(`- [ ] Fix the tap (due ${day(1)} 09:30)`);
  await choose(details, 'Repeat', 'Every month');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain(`- [ ] Fix the tap (due ${day(1)} 09:30) (every month)`);
  await details.getByRole('button', { name: /^Deadline/ }).click();
  await shell().getByRole('group', { name: 'Quick picks' }).getByRole('button', { name: /^No date/ }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [ ] Fix the tap (every month)\n');
});

test('When and Deadline: Today, Someday and the Logbook, set from Details, the menu and the keyboard', async () => {
  const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  fs.mkdirSync(path.dirname(file('Home')), { recursive: true });
  fs.writeFileSync(file('Home'), `# Home\n\n- [ ] Plan the trip (due ${day(9)})\n- [ ] Learn the banjo\n- [ ] Sweep the yard\n`);
  await start();
  await lists().getByRole('button', { name: /^Home/ }).click();
  // Details: When is apart from the deadline; Today plans it for today and Today lists it, deadline and all.
  await page().getByRole('button', { name: 'Plan the trip', exact: true }).hover();
  await page().getByRole('button', { name: 'Details for Plan the trip' }).click();
  await details().getByRole('button', { name: 'Today', exact: true }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain(`- [ ] Plan the trip (when ${day(0)}) (due ${day(9)})`);
  await lists().getByRole('button', { name: /^Today/ }).click();
  await expect(todo().getByRole('checkbox', { name: 'Plan the trip' })).toBeVisible();

  // The menu puts one off to Someday; the keyboard (Ctrl+O) another, and Ctrl+R brings it back to Anytime.
  await lists().getByRole('button', { name: /^Home/ }).click();
  await page().getByRole('button', { name: 'Learn the banjo', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: /^Someday/ }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [ ] Learn the banjo (when someday)');
  const sweep = todo().locator('.task-line', { hasText: 'Sweep the yard' });
  await sweep.focus();
  await shell().keyboard.press('Control+o');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [ ] Sweep the yard (when someday)');
  await expect(todo().locator('.task', { hasText: 'Sweep the yard' }).locator('.task-plan')).toHaveText('Someday');
  await sweep.focus();
  await shell().keyboard.press('Control+r');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [ ] Sweep the yard\n');
  // Ctrl+↑ moves it above the task before it.
  await sweep.focus();
  await shell().keyboard.press('Control+ArrowUp');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toMatch(/Sweep the yard\n- \[ \] Learn the banjo/);
  // The keyboard stays on it, so it can move again.
  await expect(todo().locator('.task-line').nth(1)).toHaveAttribute('aria-label', 'Sweep the yard');
  await expect(sweep).toBeFocused();
  await shell().keyboard.press('Control+ArrowDown');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toMatch(/Learn the banjo \(when someday\)\n- \[ \] Sweep the yard/);
  await expect(sweep).toBeFocused();
  await lists().getByRole('button', { name: /^Someday/ }).click();
  await expect(todo().getByRole('checkbox')).toHaveCount(1);
  await expect(todo().getByRole('checkbox', { name: 'Learn the banjo' })).toBeVisible();
  await lists().getByRole('button', { name: /^Anytime/ }).click();
  await expect(todo().getByRole('checkbox', { name: 'Learn the banjo' })).toHaveCount(0);

  // A task added in Someday is planned for Someday; ticking one off keeps the day, and the Logbook shows it under Today.
  const field = page().getByRole('textbox', { name: 'New task', exact: true });
  await lists().getByRole('button', { name: /^Someday/ }).click();
  await field.fill('Write a novel');
  await field.press('Enter');
  await expect.poll(() => fs.readFileSync(file('Inbox'), 'utf8')).toContain('- [ ] Write a novel (when someday)');
  await lists().getByRole('button', { name: /^Home/ }).click();
  await todo().getByRole('checkbox', { name: 'Sweep the yard' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain(`- [x] Sweep the yard (done ${day(0)})`);
  await lists().getByRole('button', { name: /^Logbook/ }).click();
  await expect(page().getByRole('region', { name: 'Today' }).getByRole('checkbox', { name: 'Sweep the yard' })).toBeVisible();
});

test('a list shown beside stays as a piece in other apps: tick and add there, open it in Tasks, put it away', async () => {
  fs.mkdirSync(path.dirname(file('Errands')), { recursive: true });
  fs.writeFileSync(file('Errands'), '# Errands\n\n- [ ] Post the parcel\n');
  await start();
  await lists().getByRole('button', { name: /^Errands/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Show beside' }).click();
  const piece = shell().getByRole('region', { name: 'Errands, from Tasks' });
  await expect(piece.getByRole('checkbox', { name: 'Post the parcel' })).toBeVisible();
  // Another app: the piece is still there, at the right, and works there.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  await expect(page()).toBeHidden();
  await expect(piece).toBeVisible();
  const field = piece.getByRole('textbox', { name: 'New task', exact: true });
  await field.fill('Buy stamps');
  await field.press('Enter');
  await expect(piece.getByRole('checkbox', { name: 'Buy stamps' })).toBeVisible();
  await piece.getByRole('checkbox', { name: 'Post the parcel' }).click();
  await expect(piece.getByRole('checkbox', { name: 'Post the parcel' })).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Errands'), 'utf8')).toBe(`# Errands\n\n- [x] Post the parcel (done ${isoToday()})\n- [ ] Buy stamps\n`);
  // It is listed under the open file's name with the app's panels, and kept across a restart of the window's layout.
  await shell().locator('.one-bar').getByRole('button', { name: /^File/ }).click();
  await expect(shell().getByRole('menuitemcheckbox', { name: 'Errands' })).toBeChecked();
  await shell().keyboard.press('Escape');
  // Open in Tasks goes to the list; Put away takes the piece off every app.
  await piece.getByRole('button', { name: 'Open in Tasks' }).click();
  await expect(shell().locator('.toolbar-sub')).toHaveText('Errands');
  // The list open in Tasks is not shown again beside it; another list brings the piece back.
  await expect(piece).toHaveCount(0);
  await lists().getByRole('button', { name: /^Today/ }).click();
  await piece.getByRole('button', { name: 'Put away Errands' }).click();
  await expect(piece).toHaveCount(0);
  expect(await shell().evaluate(() => localStorage.getItem('mobius.pieces'))).toBe('[]');
});

test('Mobius brings up the list it works in beside another app, and puts it away once its change is kept', async () => {
  fs.mkdirSync(path.dirname(file('Errands')), { recursive: true });
  fs.writeFileSync(file('Errands'), '# Errands\n\n- [ ] Post the parcel\n');
  // The answer comes slowly, so the piece comes while the turn still runs.
  await start([callsTool('tasks-add', { list: 'Errands', text: 'Buy stamps' }), says(['Added ', 'it to Errands.'], 3000)]);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  await expect(page()).toBeHidden();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Remind me to buy stamps');
  await composer.press('Enter');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  const piece = shell().locator('section[data-panel="piece:tasks.list:Errands"]');
  await expect(piece.getByRole('checkbox', { name: 'Buy stamps' })).toBeVisible();
  await expect(piece).toHaveAttribute('data-mobius', /.*/);
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Added it to Errands.', { timeout: 15_000 });
  // Still there while the change waits; Keep all takes it away.
  await expect(piece).toBeVisible();
  await shell().getByRole('region', { name: 'Changes from the last turn' }).getByRole('button', { name: /^Keep all changes/ }).click();
  await expect(piece).toHaveCount(0);
  expect(await shell().evaluate(() => localStorage.getItem('mobius.pieces'))).toBe('[]');
});

test('a piece Mobius brought goes when its change is discarded', async () => {
  fs.mkdirSync(path.dirname(file('Errands')), { recursive: true });
  fs.writeFileSync(file('Errands'), '# Errands\n\n- [ ] Post the parcel\n');
  // The answer comes slowly, so the piece comes while the turn still runs.
  await start([callsTool('tasks-add', { list: 'Errands', text: 'Buy stamps' }), says(['Added ', 'it to Errands.'], 3000)]);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  await expect(page()).toBeHidden();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Remind me to buy stamps');
  await composer.press('Enter');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  const piece = shell().locator('section[data-panel="piece:tasks.list:Errands"]');
  await expect(piece.getByRole('checkbox', { name: 'Buy stamps' })).toBeVisible();
  await expect(piece).toHaveAttribute('data-mobius', /.*/);
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Added it to Errands.', { timeout: 15_000 });
  // Discard in Tasks takes it away too, and puts the list back.
  await expect(piece).toBeVisible();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  await lists().getByRole('button', { name: /^Errands/ }).click();
  await page().getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(piece).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Errands'), 'utf8')).toBe('# Errands\n\n- [ ] Post the parcel\n');
  // A piece whose list is gone puts itself away.
  await lists().getByRole('button', { name: /^Today/ }).click();
  await lists().getByRole('button', { name: /^Errands/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Show beside' }).click();
  await expect(piece).toBeVisible();
  await lists().getByRole('button', { name: 'More for Errands' }).click({ force: true });
  await shell().getByRole('menuitem', { name: 'Delete list…' }).click();
  await shell().getByRole('alertdialog', { name: 'Delete Errands?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(piece).toHaveCount(0);
});

test('in a narrow window the piece Mobius brings comes under its reply, and Show beside makes it the person\'s', async () => {
  fs.mkdirSync(path.dirname(file('Errands')), { recursive: true });
  fs.writeFileSync(file('Errands'), '# Errands\n\n- [ ] Post the parcel\n');
  await start([callsTool('tasks-add', { list: 'Errands', text: 'Buy stamps' }), says(['Added it to Errands.'])]);
  await resizeWindow(mobius!.app, 1100, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Remind me to buy stamps');
  await composer.press('Enter');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  const log = shell().getByRole('log', { name: 'Conversation' });
  await expect(log.locator('.msg.assistant')).toHaveText('Added it to Errands.');
  // No third column: the list is under the reply, live, with the new task in it.
  const card = log.getByRole('region', { name: 'Errands, from Tasks' });
  await expect(card.getByRole('checkbox', { name: 'Buy stamps' })).toBeVisible();
  const docked = shell().locator('section[data-panel="piece:tasks.list:Errands"]');
  await expect(docked).toHaveCount(0);
  // Show beside moves it into the dock as the person's: it stays once the change is kept.
  await card.getByRole('button', { name: 'Show beside' }).click();
  await expect(card).toHaveCount(0);
  await expect(docked.getByRole('checkbox', { name: 'Buy stamps' })).toBeVisible();
  await expect(docked).not.toHaveAttribute('data-mobius', /.*/);
  await shell().getByRole('region', { name: 'Changes from the last turn' }).getByRole('button', { name: /^Keep all changes/ }).click();
  await expect(docked).toBeVisible();
});

test('in a narrow window the piece under the reply goes once its change is kept', async () => {
  fs.mkdirSync(path.dirname(file('Errands')), { recursive: true });
  fs.writeFileSync(file('Errands'), '# Errands\n\n- [ ] Post the parcel\n');
  await start([callsTool('tasks-add', { list: 'Errands', text: 'Buy stamps' }), says(['Added it to Errands.'])]);
  await resizeWindow(mobius!.app, 1100, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Remind me to buy stamps');
  await composer.press('Enter');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  const card = shell().getByRole('log', { name: 'Conversation' }).getByRole('region', { name: 'Errands, from Tasks' });
  await expect(card.getByRole('checkbox', { name: 'Buy stamps' })).toBeVisible();
  await shell().getByRole('region', { name: 'Changes from the last turn' }).getByRole('button', { name: /^Keep all changes/ }).click();
  await expect(card).toHaveCount(0);
  expect(await shell().evaluate(() => localStorage.getItem('mobius.pieces'))).toBe('[]');
});

test('a piece Mobius brought stays once the person uses it, and Esc puts away only Mobius\'s', async () => {
  fs.mkdirSync(path.dirname(file('Errands')), { recursive: true });
  fs.writeFileSync(file('Errands'), '# Errands\n\n- [ ] Post the parcel\n');
  await start([callsTool('tasks-add', { list: 'Errands', text: 'Buy stamps' }), says(['Added it to Errands.'])]);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Remind me to buy stamps');
  await composer.press('Enter');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  const piece = shell().locator('section[data-panel="piece:tasks.list:Errands"]');
  await expect(piece.getByRole('checkbox', { name: 'Buy stamps' })).toBeVisible();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Added it to Errands.');
  // Esc away from any field puts Mobius's piece away.
  await shell().locator('body').click({ position: { x: 2, y: 2 } }).catch(() => undefined);
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('Escape');
  await expect(piece).toHaveCount(0);
  // Shown again by the person, it is theirs: Esc leaves it.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  await lists().getByRole('button', { name: /^Today/ }).click();
  await lists().getByRole('button', { name: /^Errands/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Show beside' }).click();
  await expect(piece).toBeVisible();
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await shell().keyboard.press('Escape');
  await expect(piece).toBeVisible();
  await expect(piece).not.toHaveAttribute('data-mobius', /.*/);
});

test('a piece folds to its header, so the others beside it have the room, and opens again', async () => {
  fs.mkdirSync(path.dirname(file('Errands')), { recursive: true });
  fs.writeFileSync(file('Errands'), '# Errands\n\n- [ ] Post the parcel\n');
  fs.writeFileSync(file('Home'), '# Home\n\n- [ ] Fix the gate\n');
  await start();
  for (const list of ['Errands', 'Home']) {
    await lists().getByRole('button', { name: new RegExp(`^${list}`) }).click({ button: 'right' });
    await shell().getByRole('menuitem', { name: 'Show beside' }).click();
  }
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  const errands = shell().locator('section[data-panel="piece:tasks.list:Errands"]');
  const home = shell().locator('section[data-panel="piece:tasks.list:Home"]');
  await expect(errands.getByRole('checkbox', { name: 'Post the parcel' })).toBeVisible();
  const before = (await home.boundingBox())!.height;
  await errands.getByRole('button', { name: 'Fold Errands' }).click();
  await expect(errands.getByRole('checkbox', { name: 'Post the parcel' })).toBeHidden();
  await expect.poll(async () => (await home.boundingBox())!.height).toBeGreaterThan(before + 50);
  await expect(errands.getByRole('button', { name: 'Open Errands' })).toHaveAttribute('aria-expanded', 'false');
  // A double click on its header opens it again.
  await errands.locator('.ui-panel-head').dblclick({ position: { x: 40, y: 10 } });
  await expect(errands.getByRole('checkbox', { name: 'Post the parcel' })).toBeVisible();
});

test('asked to, Mobius shows a list beside the work, and it stays as the person\'s', async () => {
  fs.mkdirSync(path.dirname(file('Errands')), { recursive: true });
  fs.writeFileSync(file('Errands'), '# Errands\n\n- [ ] Post the parcel\n');
  await start([callsTool('show-list', { list: 'errands' }), says(['Errands is beside you now.'])]);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  await expect(page()).toBeHidden();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Show me my errands beside this');
  await composer.press('Enter');
  // Showing reads the list, so it asks as reading Tasks does in this mode.
  await expect(shell().getByText('Mobius wants to show your “errands” list beside your work')).toBeVisible();
  await shell().getByRole('button', { name: 'Allow once' }).click();
  const piece = shell().locator('section[data-panel="piece:tasks.list:Errands"]');
  await expect(piece.getByRole('checkbox', { name: 'Post the parcel' })).toBeVisible();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Errands is beside you now.', { timeout: 15_000 });
  // Nothing changed, so there is nothing to keep: the piece is the person's, with no dashed edge, and it stays.
  await expect(piece).not.toHaveAttribute('data-mobius', /.*/);
  await shell().waitForTimeout(1200);
  await expect(piece).toBeVisible();
});

test('a task with a time reminds at that time: a pill with Open, and the system’s notice while Mobius is in the background', async () => {
  const now = new Date();
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  // The reminder comes for two minutes after its time, so a start near the end of a minute still sees it.
  fs.mkdirSync(path.dirname(file('Home')), { recursive: true });
  fs.writeFileSync(file('Home'), `# Home\n\n- [ ] Call the plumber (due ${isoToday()} ${hm})\n- [ ] Fix the tap\n`);
  await start();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  const pill = shell().locator('.ui-undo', { hasText: 'Call the plumber, due now' });
  await expect(pill).toBeVisible({ timeout: 40_000 });
  await expect(shell().getByRole('combobox', { name: 'Find apps, pages and commands' })).toBeHidden();
  await shell().waitForTimeout(400);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'reminder-pill.png') });
  // The test window never has the focus, so the system's notice is recorded instead of shown.
  await expect.poll(async () => (await recordedNotices<{ kind: string; title: string; body: string }>(mobius!.app)).filter((n) => n.kind === 'reminder').map((n) => `${n.title} | ${n.body.split(' · ')[1]}`)).toEqual(['Call the plumber | Home']);
  // Open goes to the task, picked, in its list.
  await pill.getByRole('button', { name: 'Open' }).click();
  await expect(page()).toBeVisible();
  await expect(shell().locator('.toolbar-sub')).toHaveText('Home');
  await expect(details()).toBeVisible();
  await expect(details().getByRole('textbox', { name: 'Task', exact: true })).toHaveValue('Call the plumber');
  // Once given, it does not come again.
  await shell().waitForTimeout(500);
  expect((await recordedNotices<{ kind: string }>(mobius!.app)).filter((n) => n.kind === 'reminder')).toHaveLength(1);
});

test('#tags in a task’s words: drawn as tags, gathered under Tags, and choosing one lists its open tasks from every list', async () => {
  fs.mkdirSync(path.dirname(file('Home')), { recursive: true });
  fs.writeFileSync(file('Home'), '# Home\n\n- [ ] Buy milk #errands\n- [ ] Fix the tap\n- [x] Old errand #errands (done 2026-12-01)\n');
  fs.writeFileSync(file('Work'), '# Work\n\n- [ ] Post the parcel #errands\n- [ ] Call Sam #calls\n');
  await start();
  const tags = lists().getByRole('button', { name: /^#/ });
  await expect(tags).toHaveText(['#calls1', '#errands2']);
  // A tag typed with a new task is kept in its words and counted at once.
  await lists().getByRole('button', { name: /^Home/ }).click();
  const field = page().getByRole('textbox', { name: 'New task', exact: true });
  await field.fill('Return the books #errands');
  await field.press('Enter');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [ ] Return the books #errands\n');
  await expect(lists().getByRole('button', { name: /^#errands/ })).toContainText('3');
  await expect(todo().locator('.task-tag', { hasText: '#errands' })).toHaveCount(2);

  await lists().getByRole('button', { name: /^#errands/ }).click();
  await expect(page().locator('.tasks-searching')).toContainText('Tagged #errands');
  await expect(lists().getByRole('button', { name: /^#errands/ })).toHaveAttribute('aria-current', 'page');
  await expect(page().locator('.task-text')).toHaveText(['Buy milk #errands', 'Return the books #errands', 'Post the parcel #errands']);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'tasks-tagged.png') }); }
  await page().locator('.tasks-searching').getByRole('button', { name: 'Clear' }).click();
  await expect(page().locator('.tasks-searching')).toHaveCount(0);
});

test('headings make sections in a list: add one, add a task under it, drag a task onto it, rename and remove it', async () => {
  fs.mkdirSync(path.dirname(file('Trip')), { recursive: true });
  fs.writeFileSync(file('Trip'), '# Trip\n\n- [ ] Book flights\n- [ ] Passport\n\n## Day one\n- [ ] Museum\n');
  await start();
  await lists().getByRole('button', { name: /^Trip/ }).click();
  const section = (name: string) => page().getByRole('region', { name, exact: true });
  await expect(section('Day one').getByRole('checkbox', { name: 'Museum' })).toBeVisible();
  await expect(page().getByRole('list', { name: 'To do', exact: true }).getByRole('checkbox')).toHaveCount(2);

  // A new heading from under the name, named in place, goes at the end of the file.
  await shell().getByRole('button', { name: 'File: Tasks' }).click();
  await shell().getByRole('menuitem', { name: 'New heading', exact: true }).click();
  await page().getByRole('textbox', { name: 'Heading name' }).fill('Packing');
  await page().getByRole('textbox', { name: 'Heading name' }).press('Enter');
  await expect.poll(() => fs.readFileSync(file('Trip'), 'utf8')).toBe('# Trip\n\n- [ ] Book flights\n- [ ] Passport\n\n## Day one\n- [ ] Museum\n\n## Packing\n');

  // Its + makes the box above add under it.
  await section('Packing').getByRole('heading').hover();
  await section('Packing').getByRole('button', { name: 'Add a task under Packing' }).click();
  const field = page().getByRole('textbox', { name: 'New task', exact: true });
  await expect(field).toBeFocused();
  await field.fill('Charger');
  await field.press('Enter');
  await expect.poll(() => fs.readFileSync(file('Trip'), 'utf8')).toBe('# Trip\n\n- [ ] Book flights\n- [ ] Passport\n\n## Day one\n- [ ] Museum\n\n## Packing\n- [ ] Charger\n');
  await expect(section('Packing').getByRole('checkbox', { name: 'Charger' })).toBeVisible();

  // A task dragged onto a heading goes to the end of its section.
  await page().getByRole('button', { name: 'Passport', exact: true }).dragTo(section('Packing').getByRole('heading'));
  await expect.poll(() => fs.readFileSync(file('Trip'), 'utf8')).toBe('# Trip\n\n- [ ] Book flights\n\n## Day one\n- [ ] Museum\n\n## Packing\n- [ ] Charger\n- [ ] Passport\n');
  await expect(section('Packing').getByRole('checkbox')).toHaveCount(2);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'tasks-headings.png') }); }

  // Renamed from its menu; removed, its tasks stay in the section above.
  await section('Day one').getByRole('heading').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Rename heading' }).click();
  await page().getByRole('textbox', { name: 'New name for Day one' }).fill('Day 1');
  await page().getByRole('textbox', { name: 'New name for Day one' }).press('Enter');
  await expect.poll(() => fs.readFileSync(file('Trip'), 'utf8')).toContain('\n## Day 1\n');
  await section('Day 1').getByRole('heading').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Remove heading' }).click();
  await expect.poll(() => fs.readFileSync(file('Trip'), 'utf8')).toBe('# Trip\n\n- [ ] Book flights\n\n- [ ] Museum\n\n## Packing\n- [ ] Charger\n- [ ] Passport\n');
  await expect(page().getByRole('list', { name: 'To do', exact: true }).getByRole('checkbox')).toHaveCount(2);
});

test('a custom repeat: every 2 weeks or chosen days from Details, said on the row, and ticking it off moves it on', async () => {
  // 2026-11-16 is a Monday.
  fs.mkdirSync(path.dirname(file('Home')), { recursive: true });
  fs.writeFileSync(file('Home'), '# Home\n\n- [ ] Gym (due 2030-11-18)\n- [ ] Water the ferns (due 2030-11-18)\n');
  await start();
  await lists().getByRole('button', { name: /^Home/ }).click();
  await page().getByRole('button', { name: 'Gym', exact: true }).hover();
  await page().getByRole('button', { name: 'Details for Gym' }).click();

  // Custom…: on chosen days.
  await choose(details(), 'Repeat', 'Custom…');
  const sheet = shell().getByRole('dialog', { name: 'Custom repeat' });
  await sheet.getByRole('radio', { name: 'On days' }).click();
  for (const d of ['Monday', 'Thursday']) {
    const chip = sheet.getByRole('button', { name: d, exact: true });
    if ((await chip.getAttribute('aria-pressed')) !== 'true') await chip.click();
  }
  for (const d of ['Tuesday', 'Wednesday', 'Friday', 'Saturday', 'Sunday']) {
    const chip = sheet.getByRole('button', { name: d, exact: true });
    if ((await chip.getAttribute('aria-pressed')) === 'true') await chip.click();
  }
  await expect(sheet).toContainText('Every Mon, Thu.');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'repeat-days.png') }); }
  await sheet.getByRole('button', { name: 'Set repeat' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [ ] Gym (due 2030-11-18) (every mon, thu)\n');
  await expect(details().getByRole('combobox', { name: 'Repeat', exact: true })).toContainText('Every Mon, Thu');
  // 2030-11-18 is a Monday: ticked off, it moves to Thursday.
  await todo().getByRole('checkbox', { name: 'Gym' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [ ] Gym (due 2030-11-21) (every mon, thu)\n');

  // Every 3 days, counted from when it is done.
  await page().getByRole('button', { name: 'Water the ferns', exact: true }).hover();
  await page().getByRole('button', { name: 'Details for Water the ferns' }).click();
  await choose(details(), 'Repeat', 'Custom…');
  await sheet.getByRole('textbox', { name: 'How many' }).fill('3');
  await sheet.getByRole('combobox', { name: 'Unit' }).click();
  await shell().getByRole('option', { name: 'days', exact: true }).click();
  await sheet.getByRole('checkbox', { name: 'Count from when it’s done' }).click();
  await expect(sheet).toContainText('Every 3 days after done.');
  await sheet.getByRole('button', { name: 'Set repeat' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain('- [ ] Water the ferns (due 2030-11-18) (every 3 days after done)\n');
  await todo().getByRole('checkbox', { name: 'Water the ferns' }).click();
  const in3 = (() => { const d = new Date(); d.setDate(d.getDate() + 3); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toContain(`- [ ] Water the ferns (due ${in3}) (every 3 days after done)\n`);
});

test('choose many tasks with Ctrl- and Shift-click, then do one thing to all of them, and Undo puts a delete back', async () => {
  fs.mkdirSync(path.dirname(file('Home')), { recursive: true });
  fs.writeFileSync(file('Home'), '# Home\n\n- [ ] One\n- [ ] Two\n- [ ] Three\n- [ ] Four\n- [ ] Five\n');
  fs.writeFileSync(file('Work'), '# Work\n\n- [ ] Report\n');
  await start();
  await lists().getByRole('button', { name: /^Home/ }).click();
  const rowOf = (name: string) => page().locator('.task-line', { has: shell().getByRole('button', { name, exact: true }) });

  // Ctrl-click two, then Shift-click extends from the last to Four.
  await rowOf('One').getByRole('button', { name: 'One', exact: true }).click({ modifiers: ['ControlOrMeta'] });
  await rowOf('Two').getByRole('button', { name: 'Two', exact: true }).click({ modifiers: ['ControlOrMeta'] });
  await rowOf('Four').getByRole('button', { name: 'Four', exact: true }).click({ modifiers: ['Shift'] });
  await expect(page().locator('.task[data-chosen]')).toHaveCount(4);
  await expect(shell().getByText('4 chosen')).toBeVisible();
  // Ctrl-click again takes one away.
  await rowOf('One').getByRole('button', { name: 'One', exact: true }).click({ modifiers: ['ControlOrMeta'] });
  await expect(shell().getByText('3 chosen')).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'tasks-chosen.png') }); }

  await shell().getByRole('button', { name: 'Flag', exact: true }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toBe('# Home\n\n- [ ] One\n- [ ] Two (flagged)\n- [ ] Three (flagged)\n- [ ] Four (flagged)\n- [ ] Five\n');
  await expect(page().locator('.task[data-chosen]')).toHaveCount(0);

  // Move two to Work.
  await rowOf('Three').getByRole('button', { name: 'Three', exact: true }).click({ modifiers: ['ControlOrMeta'] });
  await rowOf('Five').getByRole('button', { name: 'Five', exact: true }).click({ modifiers: ['ControlOrMeta'] });
  await shell().getByRole('button', { name: 'Move to a list' }).click();
  await shell().getByRole('menuitem', { name: 'Work', exact: true }).click();
  await expect.poll(() => fs.readFileSync(file('Work'), 'utf8')).toContain('- [ ] Report\n');
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toBe('# Home\n\n- [ ] One\n- [ ] Two (flagged)\n- [ ] Four (flagged)\n');
  expect(fs.readFileSync(file('Work'), 'utf8')).toMatch(/- \[ \] Five\n[\s\S]*- \[ \] Three \(flagged\)\n|- \[ \] Three \(flagged\)\n[\s\S]*- \[ \] Five\n/);

  // Delete three at once; one Undo puts them all back where they were. Esc lets a choice go.
  await rowOf('One').getByRole('button', { name: 'One', exact: true }).click({ modifiers: ['ControlOrMeta'] });
  await shell().keyboard.press('Escape');
  await expect(page().locator('.task[data-chosen]')).toHaveCount(0);
  await rowOf('One').getByRole('button', { name: 'One', exact: true }).click({ modifiers: ['ControlOrMeta'] });
  await rowOf('Four').getByRole('button', { name: 'Four', exact: true }).click({ modifiers: ['Shift'] });
  await shell().getByRole('button', { name: /^Delete \d+ tasks$/ }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toBe('# Home\n\n');
  await shell().locator('.ui-undo', { hasText: 'Deleted 3 tasks' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.readFileSync(file('Home'), 'utf8')).toBe('# Home\n\n- [ ] One\n- [ ] Two (flagged)\n- [ ] Four (flagged)\n');
});

test('a task waits for another: chosen in Details, said on its row, kept in the file, and free once the other is done', async () => {
  await start();
  await lists().getByRole('button', { name: /^Inbox/ }).click();
  const field = page().getByRole('textbox', { name: 'New task', exact: true });
  for (const words of ['Book the hall', 'Send invites']) { await field.fill(words); await field.press('Enter'); }
  const invites = page().locator('.task-line[aria-label="Send invites"]');
  await expect(invites).toBeVisible();
  await invites.click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Wait for another task…' }).click();
  await choose(details(), 'Waits for', 'Book the hall');
  await expect(invites.locator('.task-waits')).toHaveText('Waits for Book the hall');
  await expect.poll(() => fs.readFileSync(file('Inbox'), 'utf8')).toContain('- [ ] Send invites (after "Book the hall")\n');
  // New words for the other are followed.
  await page().getByRole('button', { name: 'Book the hall', exact: true }).click();
  await page().getByRole('textbox', { name: 'Edit Book the hall' }).fill('Book the barn');
  await page().getByRole('textbox', { name: 'Edit Book the hall' }).press('Enter');
  await expect(invites.locator('.task-waits')).toHaveText('Waits for Book the barn');
  // Anytime holds what can be done now.
  await lists().getByRole('button', { name: /^Anytime/ }).click();
  await expect(page().locator('.task-line')).toHaveCount(1);
  await page().getByRole('checkbox', { name: 'Book the barn' }).click();
  await expect(shell().getByText('Completed “Book the barn”. “Send invites” can start')).toBeVisible();
  await expect(invites).toBeVisible();
  await expect(invites.locator('.task-waits')).toHaveCount(0);
});

test('several lines pasted are a task each with one Undo, and a task made from a note opens it from Details', async () => {
  const notes = path.join(userData, 'workspace', 'notes', 'Work');
  fs.mkdirSync(notes, { recursive: true });
  fs.writeFileSync(path.join(notes, 'Open day.md'), '# Open day\n\nCall Ruth about the brackets\n');
  fs.mkdirSync(path.dirname(file('Inbox')), { recursive: true });
  fs.writeFileSync(file('Inbox'), '# Inbox\n\n- [ ] Call Ruth (flagged) (from [Open day](note:Work/Open%20day.md))\n');
  await start();
  await lists().getByRole('button', { name: /^Inbox/ }).click();
  const before = fs.readFileSync(file('Inbox'), 'utf8');
  const field = page().getByRole('textbox', { name: 'New task', exact: true });
  await field.click();
  const paste = (text: string) => field.evaluate((el, words) => { const clipboardData = new DataTransfer(); clipboardData.setData('text/plain', words); return el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })); }, text);
  // One line is the field's own to take.
  expect(await paste('Print the invitation')).toBe(true);
  expect(await paste('- [ ] Print the invitation\n- [x] Book the hall\n- Order plates by 2030-01-07\nAsk Mia')).toBe(false);
  await expect.poll(() => fs.readFileSync(file('Inbox'), 'utf8')).toBe(`${before}- [ ] Print the invitation\n- [ ] Order plates (due 2030-01-07)\n- [ ] Ask Mia\n`);
  const said = shell().locator('.ui-undo', { hasText: '3 tasks added to Inbox' });
  await expect(todo().getByRole('checkbox', { name: 'Ask Mia' })).toBeVisible();
  await said.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.readFileSync(file('Inbox'), 'utf8')).toBe(before);
  await expect(todo().getByRole('checkbox')).toHaveCount(1);
  await expect(said).toHaveCount(0);


  await page().getByRole('button', { name: 'Call Ruth', exact: true }).hover();
  await page().getByRole('button', { name: 'Details for Call Ruth' }).click();
  const from = details().getByRole('region', { name: 'From' });
  await expect(from).toContainText('Open day');
  await from.getByRole('button', { name: /Open day/ }).click();
  await expect(page()).toBeHidden();
  await expect(shell().getByRole('textbox', { name: 'Note text' })).toContainText('Call Ruth about the brackets');
});

test('Set aside time opens a new event for the task on its planned day, and keeps it only once added', async () => {
  const d = new Date(); d.setDate(d.getDate() + 1);
  const tomorrow = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  fs.mkdirSync(path.dirname(file('Inbox')), { recursive: true });
  fs.writeFileSync(file('Inbox'), `# Inbox\n\n- [ ] Send invoice Friday (when ${tomorrow})\n`);
  const calendars = path.join(userData, 'workspace', 'calendar');
  const kept = () => (fs.existsSync(calendars) ? fs.readdirSync(calendars).filter((f) => f.endsWith('.ics')).map((f) => fs.readFileSync(path.join(calendars, f), 'utf8')).join('\n') : '').replace(/\r?\n /g, '');
  await start();
  await lists().getByRole('button', { name: /^Inbox/ }).click();
  await page().locator('.task-line[aria-label="Send invoice Friday"]').click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Set aside time…' }).click();
  const goes = shell().getByRole('region', { name: 'Goes with this' });
  await expect(goes).toContainText('Send invoice Friday');
  expect(kept()).not.toContain('Send invoice Friday');
  await shell().getByRole('button', { name: /^(Add|Save|Add event)$/ }).click();
  await expect.poll(kept).toContain('SUMMARY:Send invoice Friday');
  expect(kept()).toContain('X-MOBIUS-WITH:task Inbox/Send%20invoice%20Friday Send invoice Friday');
  expect(kept()).toMatch(new RegExp(`DTSTART[^\\n]*:${tomorrow.replaceAll('-', '')}T`));
});

/** The day `n` days from today, as a list file keeps it. */
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const timeline = (): Locator => page().getByRole('region', { name: /^Timeline of/ });
const timelineBar = (name: string): Locator => timeline().getByRole('button', { name: new RegExp(`^${name}, `) });

test('a list as a timeline: a bar is dragged, what waits for it moves too, and one Undo puts all of it back', async () => {
  const before = [
    '# P2 build', '', '## Cells', '',
    `- [ ] Pay the deposit (due ${inDays(2)})`,
    `- [ ] Hold 8 packs (when ${inDays(4)}) (due ${inDays(5)}) (after "Pay the deposit")`,
    '', '## Build week', '',
    `- [ ] Collect the packs (when ${inDays(6)}) (after "Hold 8 packs")`,
    `- [ ] Load test (when ${inDays(12)}) (due ${inDays(13)}) (after "Collect the packs")`,
    '- [ ] Check the straps', '',
  ].join('\n');
  fs.mkdirSync(path.dirname(file('P2 build')), { recursive: true });
  fs.writeFileSync(file('P2 build'), before);
  const read = () => fs.readFileSync(file('P2 build'), 'utf8');
  await start();
  await lists().getByRole('button', { name: /^P2 build/ }).click();
  await page().getByRole('radio', { name: 'Timeline' }).click();
  await expect(timeline().getByRole('heading')).toHaveText(['Cells', 'Build week', 'No day yet']);
  await expect(timeline().locator('.tl-bar')).toHaveCount(4);
  await expect(timeline().locator('.tl-lines path')).toHaveCount(3);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'tasks-timeline.png') }); }
  // The lines' layer covers all the days, so none is cut off.
  expect(await timeline().evaluate((el) => el.querySelector('.tl-lines')!.clientWidth >= el.querySelector('.tl-in')!.clientWidth)).toBe(true);

  // Three days later: the two that must move are asked about, the one with room is not.
  const bar = timelineBar('Pay the deposit');
  const box = (await bar.boundingBox())!;
  const day = (await timeline().locator('.tl-day').first().boundingBox())!.width;
  const mouse = shell().mouse;
  await mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await mouse.down();
  await mouse.move(box.x + box.width / 2 + day * 1.5, box.y + 4, { steps: 4 });
  await mouse.move(box.x + box.width / 2 + day * 3, box.y + 4, { steps: 4 });
  await expect(timeline().locator('.tl-bar[data-new]')).toHaveCount(2);
  await mouse.up();
  const ask = page().getByRole('group', { name: 'Tasks that wait for this' });
  await expect(ask).toContainText('2 tasks wait for this and would start too early');
  await expect.poll(read).toContain(`Pay the deposit (due ${inDays(5)})`);
  expect(read()).toContain(`Hold 8 packs (when ${inDays(4)}) (due ${inDays(5)})`);
  await ask.getByRole('button', { name: 'Move them too' }).click();
  await expect.poll(read).toContain(`Hold 8 packs (when ${inDays(6)}) (due ${inDays(7)})`);
  await expect.poll(read).toContain(`Collect the packs (when ${inDays(8)})`);
  expect(read()).toContain(`Load test (when ${inDays(12)}) (due ${inDays(13)})`);
  await expect(page().locator('.ui-undo')).toContainText('Moved 3 tasks');
  await page().locator('.ui-undo').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(read).toBe(before);

  // The keyboard: Shift gives it a longer end, Enter keeps it. Left where they are, the others stay.
  await timelineBar('Hold 8 packs').focus();
  await shell().keyboard.press('Shift+ArrowRight');
  await shell().keyboard.press('Shift+ArrowRight');
  await shell().keyboard.press('Enter');
  await expect(ask).toContainText('1 task waits for this');
  await expect.poll(read).toContain(`Hold 8 packs (when ${inDays(4)}) (due ${inDays(7)})`);
  await shell().keyboard.press('Escape');
  await expect(ask).toHaveCount(0);
  expect(read()).toContain(`Collect the packs (when ${inDays(6)})`);

  // A task with no day goes where its row is pressed, a click on a bar opens its details, and the choice is kept.
  await timeline().locator('.tl-empty').click({ position: { x: 4, y: 10 } });
  await expect(timeline().getByRole('heading')).toHaveText(['Cells', 'Build week']);
  await expect.poll(read).toMatch(/Check the straps \(when \d{4}-\d{2}-\d{2}\)/);
  await timelineBar('Load test').click();
  await expect(details()).toContainText('Load test');
  await lists().getByRole('button', { name: /^Inbox/ }).click();
  await expect(page().getByRole('radio', { name: 'Timeline' })).toBeChecked();
  await shell().keyboard.press('n');
  await expect(page().getByRole('textbox', { name: 'New task', exact: true })).toBeFocused();
});

test('a long list opens at the change that waits in it, clear of the field, and after that where it was left', async () => {
  fs.mkdirSync(path.dirname(file('Errands')), { recursive: true });
  fs.writeFileSync(file('Errands'), `# Errands\n\n${Array.from({ length: 30 }, (_, i) => `- [ ] Errand ${i + 1}`).join('\n')}\n`);
  await start([callsTool('tasks-add', { list: 'Errands', text: 'Buy stamps' }), says(['Added it to Errands.'])]);
  await lists().getByRole('button', { name: /^Errands/ }).click();
  await expect(todo().getByRole('checkbox', { name: 'Errand 1', exact: true })).toBeInViewport();
  await lists().getByRole('button', { name: /^Today/ }).click();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Remind me to buy stamps');
  await composer.press('Enter');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Added it to Errands.', { timeout: 15_000 });

  await lists().getByRole('button', { name: /^Errands/ }).click();
  const added = todo().getByRole('checkbox', { name: 'Buy stamps' }), keep = page().locator('.task-change .change-float-bar');
  const box = async (at: Locator) => (await at.boundingBox())!;
  await expect.poll(async () => { const bar = await box(keep); return (await box(page().locator('.ui-foot-field'))).y - (bar.y + bar.height); }).toBeGreaterThanOrEqual(0);
  await expect(added).toBeInViewport({ ratio: 1 });
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'list-at-change.png') }); }

  // Scrolled away from it, the list stays there, also after another list and another app.
  const scroller = page().locator('.tasks-main');
  await scroller.hover();
  await shell().mouse.wheel(0, -5000);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
  await shell().mouse.wheel(0, 200);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(200);
  await lists().getByRole('button', { name: /^Today/ }).click();
  await expect(page().getByRole('heading', { level: 1 })).toContainText('Today');
  await lists().getByRole('button', { name: /^Errands/ }).click();
  await expect(keep).toBeAttached();
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(200);
  for (const app of ['Notes', 'Tasks']) {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
    await shell().keyboard.press('Enter');
    await (app === 'Notes' ? expect(page()).toBeHidden() : expect(page()).toBeVisible());
  }
  await expect(keep).toBeAttached();
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(200);
  // Look on the Desk goes to the change every time; scrolled away after it, the list is left there again.
  for (let i = 0; i < 2; i++) {
    await shell().keyboard.press('Alt+Home');
    const desk = shell().getByRole('region', { name: 'The Desk' });
    await desk.getByRole('radio', { name: 'Overview', exact: true }).click();
    await desk.getByRole('region', { name: 'Needs you' }).getByRole('button', { name: /^Errands: / }).first().click();
    await expect(added).toBeInViewport({ ratio: 1 });
    await scroller.hover();
    await shell().mouse.wheel(0, -5000);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
  }
  await lists().getByRole('button', { name: /^Today/ }).click();
  await expect(page().getByRole('heading', { level: 1 })).toContainText('Today');
  await lists().getByRole('button', { name: /^Errands/ }).click();
  await expect(keep).toBeAttached();
  await shell().waitForTimeout(400);
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0);
});
