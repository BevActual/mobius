import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { barShare, expectOnApp, launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { startMailServers, type MailFixture } from '../../mail-fixture';

/** What a note hands to the other apps: its lines to Tasks, its times to Calendar, its numbers to a call, itself to Mail. */
let fixture: Fixture;
let servers: MailFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
let called: string;
const now = new Date();
const DAY = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 20);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const said = `${DAY.toLocaleDateString('en-US', { month: 'long' })} ${DAY.getDate()}`;

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-note-todo-'));
  called = path.join(userData, 'opened.txt');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await servers?.close();
  servers = undefined;
  await fixture.close();
  removeTestData(userData);
});
const shell = () => mobius!.shell;
const text = (): Locator => shell().getByRole('textbox', { name: 'Note text' });
const file = (...parts: string[]) => path.join(userData, 'workspace', ...parts);
const inbox = () => fs.readFileSync(file('tasks', 'Inbox.md'), 'utf8');

/** Mobius with one note, open. */
async function start(note: string): Promise<void> {
  fs.mkdirSync(file('notes', 'Home'), { recursive: true });
  fs.writeFileSync(file('notes', 'Home', 'Porch.md'), note);
  fs.mkdirSync(file('tasks'), { recursive: true });
  fs.writeFileSync(file('tasks', 'Inbox.md'), `# Inbox\n\n- [ ] Existing\n`);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_TEST_OPENED: called } });
  await resizeWindow(mobius.app, 1440, 900);
}
async function openNote(): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  await shell().getByRole('complementary', { name: 'Notebooks' }).getByRole('button', { name: 'Porch', exact: true }).click();
  await expect(text().locator('h1')).toHaveText('Porch');
}
async function openTasks(): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  await expectOnApp(shell(), 'Tasks');
}
/** Chooses from the start of one line to the end of another. */
async function choose(from: string, to: string): Promise<void> {
  await text().getByText(from, { exact: true }).click();
  await shell().keyboard.press('Home');
  const end = (await text().getByText(to, { exact: true }).boundingBox())!;
  await shell().keyboard.down('Shift');
  await shell().mouse.click(end.x + end.width - 1, end.y + end.height / 2);
  await shell().keyboard.up('Shift');
}
const makeTask = () => shell().getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Make a task' }).click();
const notice = () => shell().locator('.ui-undo').filter({ hasText: /added to/i });

/** A plain grey picture of a size, as a PNG file. */
function greyPng(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  const rows = Buffer.alloc((width + 1) * height, 0x88);
  for (let y = 0; y < height; y++) rows[y * (width + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** What a task keeps of the note it was made from. */
const FROM = ' (from [Porch](note:Home/Porch.md))';
const LIST = `# Porch\n\n- [ ] Print the invitation\n- [ ] Ask Mia to bring lights\n- [x] Buy paint\n- [ ] Call Ruth about the brackets by ${said}\n`;

test('each line of a checklist becomes a task of its own, with its day; Undo takes them all out, and Open shows them', async () => {
  await start(LIST);
  await openNote();
  await choose('Print the invitation', `Call Ruth about the brackets by ${said}`);
  await makeTask();
  await expect(notice()).toContainText('3 tasks added to Inbox');
  await expect.poll(inbox).toBe(`# Inbox\n\n- [ ] Existing\n- [ ] Print the invitation${FROM}\n- [ ] Ask Mia to bring lights${FROM}\n- [ ] Call Ruth about the brackets (due ${iso(DAY)})${FROM}\n`);
  // The buttons stand apart from the press that brought the notice up, so it is meant.
  await notice().getByRole('button', { name: 'Undo' }).click();
  await expect.poll(inbox).toBe('# Inbox\n\n- [ ] Existing\n');
  await expect(notice()).toHaveCount(0);

  await choose('Print the invitation', 'Ask Mia to bring lights');
  await makeTask();
  await expect(notice()).toContainText('2 tasks added to Inbox');
  await notice().getByRole('button', { name: 'Open' }).click();
  await expectOnApp(shell(), 'Tasks');
  await expect(shell().getByRole('checkbox', { name: 'Ask Mia to bring lights' })).toBeVisible();
  await expect(notice()).toHaveCount(0);
  // The note itself is as it was.
  expect(fs.readFileSync(file('notes', 'Home', 'Porch.md'), 'utf8')).toBe(LIST);
});

test('a task made from a note’s line and its checkbox are ticked together, and the task opens the note', async () => {
  fs.mkdirSync(file('notes', 'Home'), { recursive: true });
  fs.writeFileSync(file('notes', 'Home', 'Other.md'), '# Other\n');
  await start(LIST);
  await openNote();
  await choose('Print the invitation', 'Ask Mia to bring lights');
  await makeTask();
  await expect(notice()).toContainText('2 tasks added to Inbox');
  const note = () => fs.readFileSync(file('notes', 'Home', 'Porch.md'), 'utf8');

  // Ticked in the note, and cleared again.
  const box = text().locator('li', { hasText: 'Ask Mia to bring lights' }).getByRole('checkbox');
  await box.click();
  await expect.poll(inbox).toMatch(/- \[x\] Ask Mia to bring lights/);
  expect(inbox()).toMatch(/- \[ \] Print the invitation/);
  await box.click();
  await expect.poll(inbox).toMatch(/- \[ \] Ask Mia to bring lights/);
  await expect.poll(note).toBe(LIST);

  // Ticked in Tasks: the note open in Notes has it.
  await notice().getByRole('button', { name: 'Open' }).click();
  await shell().getByRole('checkbox', { name: 'Ask Mia to bring lights' }).click();
  await expect.poll(note).toBe(LIST.replace('[ ] Ask', '[x] Ask'));

  // Undo there clears both, and they stay so.
  await shell().locator('.ui-undo').filter({ hasText: 'Ask Mia' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(note).toBe(LIST);
  await expect.poll(inbox).toMatch(/- \[ \] Ask Mia to bring lights/);
  await shell().waitForTimeout(1500);
  expect(note()).toBe(LIST);
  expect(inbox()).toMatch(/- \[ \] Ask Mia to bring lights/);
  await shell().getByRole('checkbox', { name: 'Ask Mia to bring lights' }).click();
  await expect.poll(note).toBe(LIST.replace('[ ] Ask', '[x] Ask'));

  // The task's details lead back to the note. A note that is not open is ticked too.
  await shell().getByRole('button', { name: 'Details for Print the invitation' }).click();
  await shell().getByRole('region', { name: 'From' }).getByRole('button', { name: /^Porch/ }).click();
  await expectOnApp(shell(), 'Notes');
  await expect(text().locator('h1')).toHaveText('Porch');
  await expect(box).toBeChecked();
  await shell().getByRole('complementary', { name: 'Notebooks' }).getByRole('button', { name: 'Other', exact: true }).click();
  await expect(text().locator('h1')).toHaveText('Other');
  await openTasks();
  await shell().getByRole('checkbox', { name: 'Print the invitation' }).click();
  await expect.poll(note).toBe(LIST.replace('[ ] Ask', '[x] Ask').replace('[ ] Print', '[x] Print'));
});

test('a repeating task made from a note’s line moves to its next day, and the line stays open', async () => {
  await start('# Porch\n\n- [ ] Water plants every week\n');
  await openNote();
  await text().getByText('Water plants every week', { exact: true }).click({ clickCount: 3 });
  await makeTask();
  await expect.poll(inbox).toMatch(/- \[ \] Water plants .*every week/);
  const first = inbox();
  const box = text().getByRole('checkbox');
  await box.click();
  await expect.poll(inbox).not.toBe(first);
  expect(inbox()).toMatch(/- \[ \] Water plants .*every week/);
  await expect(box).not.toBeChecked();
  const second = inbox();
  await notice().getByRole('button', { name: 'Open' }).click();
  await shell().getByRole('checkbox', { name: 'Water plants' }).click();
  await expect.poll(inbox).not.toBe(second);
  await shell().waitForTimeout(1500);
  expect(fs.readFileSync(file('notes', 'Home', 'Porch.md'), 'utf8')).toBe('# Porch\n\n- [ ] Water plants every week\n');
});

test('the notice stays one line in a narrow window, however long it is', async () => {
  await start(LIST);
  await openNote();
  await choose('Print the invitation', 'Ask Mia to bring lights');
  await makeTask();
  await expect(notice()).toBeVisible();
  await resizeWindow(mobius!.app, 760, 700);
  // At rest, not still sliding in.
  await notice().evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await notice().locator('.ui-undo-text').evaluate((el) => { el.textContent = `3 tasks added to ${'the long list for the porch '.repeat(6)}`; });
  const pill = (await notice().boundingBox())!;
  const open = (await notice().getByRole('button', { name: 'Open' }).boundingBox())!;
  const undo = (await notice().getByRole('button', { name: 'Undo' }).boundingBox())!;
  const close = (await notice().getByRole('button', { name: 'Dismiss' }).boundingBox())!;
  expect(pill.height).toBeLessThan(50);
  expect([Math.round(undo.y), Math.round(close.y)]).toEqual([Math.round(open.y), Math.round(open.y)]);
  expect(open.x + open.width).toBeLessThanOrEqual(undo.x);
  expect(close.x + close.width).toBeLessThanOrEqual(pill.x + pill.width);
  expect(await notice().locator('.ui-undo-text').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
});

test('a time in a note opens its day and goes to Calendar with a way back; a phone number can be called', async () => {
  const line = `Fitting on ${said} at 3pm with Ruth, +44 7700 900123`;
  const note = `# Porch\n\n${line}\n\nTomorrow at 10:00 was written long ago.\n`;
  await start(note);
  await openNote();
  await expect(text().locator('.note-said-time')).toHaveText([`${said} at 3pm`]);
  await text().locator('.note-said-time').click();
  const glance = shell().getByRole('dialog');
  await expect(glance.getByRole('textbox', { name: 'Event name' })).toHaveValue('Fitting with Ruth');
  await glance.getByRole('button', { name: 'Add to Calendar' }).click();
  await expect(glance.getByRole('status')).toHaveText('Added');
  const events = await shell().evaluate((d) => window.mobius.calendar!.events(d, d), iso(DAY));
  expect(events).toEqual([expect.objectContaining({ start: `${iso(DAY)}T15:00`, with: [{ kind: 'note', id: 'Home/Porch.md', title: 'Porch' }] })]);
  await shell().keyboard.press('Escape');
  await expect(glance).toHaveCount(0);

  await text().locator('.note-said-phone').click();
  await shell().getByRole('menuitem', { name: 'Call +44 7700 900123' }).click();
  await expect.poll(() => { try { return fs.readFileSync(called, 'utf8'); } catch { return ''; } }).toBe('tel:+447700900123');

  // A line written now can say tomorrow. None of the marks are in the file.
  await text().getByText('was written long ago').click();
  // The editor takes the caret from the page a moment after a press; a key sent in the same instant would still go
  // where the caret was before, by the phone number.
  await expect.poll(() => text().evaluate((el) => (el as unknown as { editor: { state: { selection: { $from: { parent: { textContent: string } } } } } }).editor.state.selection.$from.parent.textContent)).toContain('was written long ago');
  await shell().keyboard.press('End');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('Paint tomorrow at 11:30');
  await expect(text().locator('.note-said-time')).toHaveText([`${said} at 3pm`, 'tomorrow at 11:30']);
  await expect.poll(() => fs.readFileSync(file('notes', 'Home', 'Porch.md'), 'utf8')).toBe(`${note}\nPaint tomorrow at 11:30\n`);
});

test('Share emails a note as Word, on a new message', async () => {
  servers = await startMailServers('app-pass', []);
  await start(LIST);
  await shell().evaluate(async ({ imap, smtp }) => {
    const done = await window.mobius.mail!.connect({ preset: 'other', email: 'ana@example.com', password: 'app-pass', imapHost: '127.0.0.1', imapPort: imap, smtpHost: '127.0.0.1', smtpPort: smtp });
    if ('ok' in done && done.ok === false) throw new Error(JSON.stringify(done));
  }, { imap: servers.imapPort, smtp: servers.smtpPort });
  await openNote();
  await barShare(shell()).click();
  await expect(shell().getByRole('menuitem', { name: 'Email as PDF' })).toBeVisible();
  await shell().getByRole('menuitem', { name: 'Email as Word' }).click();
  await expectOnApp(shell(), 'Mail');
  await expect(shell().getByText('Porch.docx')).toBeVisible();
  await expect(shell().getByRole('textbox', { name: 'Subject' })).toHaveValue('Porch');
});

test('a picture of a whole scrolled page keeps the width of the text; an ordinary one keeps to the screen', async () => {
  fs.mkdirSync(file('notes', 'Home', 'Porch files'), { recursive: true });
  fs.writeFileSync(file('notes', 'Home', 'Porch files', 'page.png'), greyPng(600, 6000));
  fs.writeFileSync(file('notes', 'Home', 'Porch files', 'door.png'), greyPng(600, 900));
  await start('# Porch\n\n![The page](Porch%20files/page.png)\n\n![The door](Porch%20files/door.png)\n');
  await openNote();
  const height = (name: string) => text().getByRole('img', { name }).evaluate((el) => Math.round(el.getBoundingClientRect().height));
  await expect.poll(() => height('The page')).toBeGreaterThan(4000);
  await expect.poll(() => height('The door')).toBe(520);
});

test('a paragraph that starts with a space, after a checklist, keeps every letter however often Mobius is started', async () => {
  let page = '# Porch\n\n- [ ] Buy seed\n\n Made-up\n';
  for (const n of [1, 2, 3]) {
    if (n === 1) await start(page);
    else { mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top' }); await resizeWindow(mobius.app, 1440, 900); }
    await openNote();
    await text().getByText(n === 1 ? 'Made-up' : `R-${n - 1}.`, { exact: true }).click();
    await shell().keyboard.press('Control+End');
    await shell().keyboard.press('Enter');
    await shell().keyboard.type(` R-${n}.`);
    page += `\n R-${n}.\n`;
    await expect.poll(() => fs.readFileSync(file('notes', 'Home', 'Porch.md'), 'utf8')).toBe(page);
    await mobius!.close({ keepUserData: true });
    mobius = undefined;
    expect(fs.readFileSync(file('notes', 'Home', 'Porch.md'), 'utf8')).toBe(page);
  }
});
