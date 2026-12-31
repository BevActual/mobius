import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, rgb } from 'pdf-lib';
import { barTools, runTool, launch, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';
import { startWebDav, type WebDavFixture } from '../../webdav-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-files-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'notes', 'Work'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md'), '# Plan\n');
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
/** The toolbar's title: the open folder's name. */
/** The field under the files that finds one. */
const find = () => shell().locator('.files-find').getByRole('textbox');
const title = () => shell().locator('.strip-title');
/** Files' tools in the bar, and what stands over the files: Back, Forward, the way here and the views. */
const tools = () => barTools(shell());
const over = () => shell().locator('.files-over');

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, stored: { 'mobius.files.view': 'list' }, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
}
async function openFiles(): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Files');
  await shell().keyboard.press('Enter');
}

test('Files shows the workspace as a drive, folder by folder, and a file opens in its app', async () => {
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  // As in Finder: a click selects, a double-click opens.
  const notes = page.getByRole('row', { name: 'Notes', exact: true });
  await notes.click();
  await expect(notes).toHaveAttribute('aria-selected', 'true');
  await expect(notes).toContainText('Notes folder');
  await notes.dblclick();
  await expect(title()).toHaveText('Notes');
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  await expect(page.getByRole('navigation', { name: 'Folder' })).toHaveText('All files › Notes › Work');
  // Back and Forward, over the files, walk the folders visited; the sidebar lists the workspace's folders.
  await over().getByRole('button', { name: 'Back' }).click();
  await expect(title()).toHaveText('Notes');
  await over().getByRole('button', { name: 'Forward' }).click();
  await expect(title()).toHaveText('Work');
  await expect(shell().getByRole('complementary', { name: 'Places' }).getByRole('region', { name: 'Folders' }).getByRole('button', { name: 'Notes' })).toHaveAttribute('aria-current', 'page');
  // The sidebar's search narrows the folder; the keyboard selects and opens.
  await find().fill('nothing like it');
  await expect(shell().getByRole('region', { name: 'Found everywhere' })).toContainText('Nothing in the workspace is called');
  await find().fill('pla');
  const plan = page.getByRole('row', { name: 'Plan.md', exact: true });
  await plan.click();
  await expect(plan).toContainText('Note');
  // Info, on the right, says what the picked file is and where it lives.
  await runTool(shell(), 'Info');
  const info = shell().getByLabel('About Plan.md');
  await expect(info).toContainText('Note');
  await expect(info).toContainText('notes/Work');
  await plan.press('Enter');
  await expect(shell().getByRole('region', { name: 'Note: Plan' })).toBeVisible();
});

test('a file shown beside stays as a piece in other apps, as Space shows it, and Open in Files finds it', async () => {
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md'), '# Plan\n\nBook the ferry\n');
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Plan.md', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Show beside' }).click();
  // Another app: the file is beside it, drawn as Space draws it.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  const piece = shell().getByRole('region', { name: 'Plan.md, from Files' });
  await expect(piece.getByText('Book the ferry')).toBeVisible();
  await expect(piece.getByRole('heading', { name: 'Plan', exact: true })).toBeVisible();
  // Open in Files goes to its folder, narrowed to it.
  await piece.getByRole('button', { name: 'Open in Files' }).click();
  await expect(title()).toHaveText('Work');
  await expect(find()).toHaveValue('Plan.md');
  await expect(page.getByRole('row', { name: 'Plan.md', exact: true })).toBeVisible();
  await piece.getByRole('button', { name: 'Put away Plan.md' }).click();
  await expect(piece).toHaveCount(0);
});

test('the keyboard stays on the list going into and out of folders, and Ctrl+F searches the folder', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'notes', 'Home'), { recursive: true });
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).click();
  await shell().keyboard.press('Enter');
  await expect(title()).toHaveText('Notes');
  // In the folder, the keyboard is on its first row at once: Down moves to the next.
  const first = page.getByRole('row').nth(1);
  await expect(first).toBeFocused();
  await shell().keyboard.press('ArrowDown');
  await expect(page.getByRole('row').nth(2)).toBeFocused();
  // Back out, it is on the folder just left.
  await shell().keyboard.press('Backspace');
  await expect(page.getByRole('row', { name: 'Notes', exact: true })).toBeFocused();
  await shell().keyboard.press('Control+f');
  await expect(find()).toBeFocused();
});

test('what Mobius made is in Made by Mobius, dashed in the drive, until it is kept', async () => {
  await start([
    callsTool('files-write', { path: 'notes/Work/Brief.md', content: '# Brief\n\nFrom Mobius.\n' }),
    says(['I wrote a brief.']),
  ]);
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Write a brief');
  await composer.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant')).toContainText('I wrote a brief');
  await openFiles();
  const side = shell().getByRole('complementary', { name: 'Places' });
  await side.getByRole('button', { name: /Made by Mobius/ }).click();
  const made = shell().getByRole('region', { name: 'Made by Mobius', exact: true });
  await expect(made.getByRole('option', { name: 'Work / Brief, from Mobius' })).toHaveAttribute('data-proposed');
  await side.getByRole('button', { name: 'All files' }).click();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  // A folder holding something from Mobius has an indigo dot here, and a count in the sidebar until it is looked in.
  await expect(page.getByRole('row', { name: 'notes, from Mobius' }).getByRole('img', { name: '1 from Mobius' })).toBeVisible();
  const notesSide = side.getByRole('region', { name: 'Folders' }).getByRole('button', { name: 'Notes' });
  await expect(notesSide.locator('.list-count')).toHaveText('1');
  await page.getByRole('row', { name: 'notes, from Mobius' }).dblclick();
  await expect(notesSide.locator('.list-count')).toHaveCount(0);
  await page.getByRole('row', { name: 'Work, from Mobius' }).dblclick();
  await expect(page.getByRole('row', { name: 'Brief.md, from Mobius' })).toHaveAttribute('data-proposed');
  await side.getByRole('button', { name: /Made by Mobius/ }).click();
  await made.getByRole('group', { name: "Mobius's change" }).getByRole('button', { name: 'Keep' }).click();
  await expect(made).toContainText('Nothing is waiting');
  expect(fs.readFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Brief.md'), 'utf8')).toContain('From Mobius.');
});

test('one step of a turn is put back from its own Undo, and the turn\'s other steps stay', async () => {
  await start([
    callsTool('files-write', { path: 'notes/Work/Brief.md', content: '# Brief\n' }),
    callsTool('files-write', { path: 'notes/Work/Plan.md', content: '# Plan\n\nChanged by Mobius.\n' }),
    says(['I wrote a brief and changed the plan.']),
  ]);
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Write a brief and change the plan');
  await composer.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  for (let i = 0; i < 2; i++) await log.getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant')).toContainText('I wrote a brief');
  const undos = log.getByRole('button', { name: /^Undo: / });
  await expect(undos).toHaveCount(2);
  const summary = shell().getByRole('region', { name: 'Changes from the last turn' });
  await expect(summary.locator('.turn-summary-count')).toHaveText('2 changes');
  await undos.nth(1).click();
  await expect(undos).toHaveCount(1);
  // The focus stays on the row, and what happened is said.
  await expect(log.getByRole('button', { name: /^Show details: .*Plan/ })).toBeFocused();
  await expect(log.getByRole('status').filter({ hasText: /^Put back: / })).toHaveCount(1);
  await expect(log.locator('.tool-status', { hasText: 'Put back' })).toHaveCount(1);
  expect(fs.readFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md'), 'utf8')).toBe('# Plan\n');
  expect(fs.existsSync(path.join(userData, 'workspace', 'notes', 'Work', 'Brief.md'))).toBe(true);
  // The step put back leaves the turn's summary; once every step is back, the summary goes.
  await expect(summary.locator('.turn-summary-count')).toHaveText('1 change');
  await undos.first().click();
  await expect(summary).toHaveCount(0);
});

test('a file Mobius makes in the open folder shows dashed as the call lands, before the turn ends', async () => {
  // The answer comes slowly, so the turn is still running when the file is there.
  await start([
    callsTool('files-write', { path: 'notes/Work/Brief.md', content: '# Brief\n' }),
    says(['I wrote ', 'a brief.'], 3000),
  ]);
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  await expect(page.getByRole('row', { name: /^Plan\.md/ })).toBeVisible();
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Write a brief');
  await composer.press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await expect(page.getByRole('row', { name: 'Brief.md, from Mobius' })).toHaveAttribute('data-proposed');
  await expect(log.locator('.msg.assistant')).not.toHaveText('I wrote a brief.');
  await expect(log.locator('.msg.assistant')).toHaveText('I wrote a brief.', { timeout: 15_000 });
  await expect(page.getByRole('row', { name: 'Brief.md, from Mobius' })).toHaveAttribute('data-proposed');
});

test('a new folder is named in place, a file renamed with F2, and Delete moves it to the Trash with Undo', async () => {
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  await runTool(shell(), 'New folder');
  const naming = page.getByRole('textbox', { name: 'New name for New folder' });
  await naming.fill('Battery');
  await naming.press('Enter');
  await expect(page.getByRole('row', { name: 'Battery', exact: true })).toBeVisible();
  expect(fs.statSync(path.join(userData, 'workspace', 'notes', 'Work', 'Battery')).isDirectory()).toBe(true);

  const plan = page.getByRole('row', { name: 'Plan.md', exact: true });
  await plan.click();
  await plan.press('F2');
  const renaming = page.getByRole('textbox', { name: 'New name for Plan.md' });
  await renaming.fill('Build plan.md');
  await renaming.press('Enter');
  const renamed = page.getByRole('row', { name: 'Build plan.md', exact: true });
  await expect(renamed).toBeVisible();
  expect(fs.existsSync(path.join(userData, 'workspace', 'notes', 'Work', 'Build plan.md'))).toBe(true);

  await renamed.click();
  await renamed.press('Delete');
  await expect(page.getByRole('status')).toContainText('Moved “Build plan.md” to the Trash');
  await expect(renamed).toHaveCount(0);
  expect(fs.existsSync(path.join(userData, 'workspace', 'notes', 'Work', 'Build plan.md'))).toBe(false);
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(renamed).toBeVisible();
  expect(fs.readFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Build plan.md'), 'utf8')).toBe('# Plan\n');

  // Ctrl+Z does the same, one step back at a time, also once the notice has gone.
  await renamed.click();
  await renamed.press('Delete');
  await page.getByRole('status').getByRole('button', { name: 'Dismiss' }).click();
  await expect(renamed).toHaveCount(0);
  await shell().keyboard.press('Control+z');
  await expect(renamed).toBeVisible();
  await shell().keyboard.press('Control+z');
  await expect(plan).toBeVisible();
  await expect(renamed).toHaveCount(0);

  // An app's own folder cannot be renamed or thrown away from Files.
  await over().getByRole('button', { name: 'Back' }).click();
  await over().getByRole('button', { name: 'Back' }).click();
  await page.getByRole('row', { name: 'Notes', exact: true }).click({ button: 'right' });
  const menu = shell().getByRole('menu', { name: 'notes' });
  await expect(menu.getByRole('menuitem', { name: 'Open' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /Rename|Move to Trash/ })).toHaveCount(0);
});

test('a file dragged onto a folder moves into it with Undo, and Cut and Paste move one too', async () => {
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  await runTool(shell(), 'New folder');
  const naming = page.getByRole('textbox', { name: 'New name for New folder' });
  await naming.fill('Archive');
  await naming.press('Enter');
  const work = path.join(userData, 'workspace', 'notes', 'Work');

  // The drag as the webview sees it: start on the file, hover the folder, drop.
  const plan = page.getByRole('row', { name: 'Plan.md', exact: true });
  const archive = page.getByRole('row', { name: 'Archive', exact: true });
  const dataTransfer = await shell().evaluateHandle(() => new DataTransfer());
  await plan.dispatchEvent('dragstart', { dataTransfer });
  await archive.dispatchEvent('dragover', { dataTransfer });
  await expect(archive).toHaveAttribute('data-drop', 'true');
  await archive.dispatchEvent('drop', { dataTransfer });
  await expect(page.getByRole('status')).toContainText('Moved “Plan.md” to Archive');
  await expect(plan).toHaveCount(0);
  expect(fs.readFileSync(path.join(work, 'Archive', 'Plan.md'), 'utf8')).toBe('# Plan\n');
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(plan).toBeVisible();
  expect(fs.existsSync(path.join(work, 'Plan.md'))).toBe(true);

  // Cut here, Paste in the folder above.
  await plan.click();
  await plan.press('Control+x');
  await expect(plan).toHaveAttribute('data-cut', 'true');
  await page.getByRole('navigation', { name: 'Folder' }).getByRole('button', { name: 'notes' }).click();
  const workRow = page.getByRole('row', { name: 'Work', exact: true });
  await workRow.click();
  await workRow.press('Control+v');
  await expect(page.getByRole('row', { name: 'Plan.md', exact: true })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Moved “Plan.md” to Notes');
  expect(fs.readFileSync(path.join(userData, 'workspace', 'notes', 'Plan.md'), 'utf8')).toBe('# Plan\n');
});

test('a listing that comes late does not hide a file made since', async () => {
  const work = path.join(userData, 'workspace', 'notes', 'Work');
  fs.writeFileSync(path.join(work, 'Budget.md'), '# Budget\n');
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  const row = (name: string) => page.getByRole('row', { name, exact: true });
  await row('Budget.md').click();
  await row('Plan.md').click({ modifiers: ['Control'] });
  await expect(page.locator('[role=row][aria-selected="true"]')).toHaveCount(2);
  // The folder is listed after each copy: the first listing's answer, with one copy in it, comes last.
  await shell().evaluate(() => {
    const files = window.mobius.files!;
    const list = files.list.bind(files);
    let first = true;
    files.list = async (folder) => {
      const slow = first;
      first = false;
      const got = await list(folder);
      if (slow) { await new Promise((r) => setTimeout(r, 1500)); document.body.dataset.lateListing = 'here'; }
      return got;
    };
  });
  await row('Plan.md').press('Control+d');
  await expect(row('Plan - Copy.md')).toBeVisible();
  await expect(shell().locator('body[data-late-listing]')).toBeAttached();
  await shell().waitForTimeout(200);
  await expect(row('Budget - Copy.md')).toBeVisible();
  await expect(row('Plan - Copy.md')).toBeVisible();
});

test('several files are picked with Ctrl, Shift and Ctrl+A; Duplicate, Copy and Paste make copies; Delete trashes all with one Undo', async () => {
  const work = path.join(userData, 'workspace', 'notes', 'Work');
  fs.writeFileSync(path.join(work, 'Budget.md'), '# Budget\n');
  fs.writeFileSync(path.join(work, 'Notes.md'), '# Notes\n');
  fs.mkdirSync(path.join(work, 'Archive'));
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).last().dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  const row = (name: string) => page.getByRole('row', { name, exact: true });
  const picked = page.locator('[role=row][aria-selected="true"]');

  // Typing a name goes to it, as in Explorer.
  await row('Archive').click();
  await row('Archive').press('n');
  await expect(row('Notes.md')).toBeFocused();
  // Shift+click picks the rows between; Ctrl+click takes one out.
  await row('Budget.md').click();
  await row('Plan.md').click({ modifiers: ['Shift'] });
  await expect(picked).toHaveCount(3);
  await row('Notes.md').click({ modifiers: ['Control'] });
  await expect(picked).toHaveCount(2);
  await expect(shell().getByLabel('About 2 items')).toContainText('2 items');
  // With one left picked, Info is about that one, not the row Ctrl+click took out.
  await row('Plan.md').click({ modifiers: ['Control'] });
  await expect(picked).toHaveCount(1);
  await expect(shell().getByLabel('About Budget.md')).toHaveCount(1);
  await row('Plan.md').click({ modifiers: ['Control'] });

  // Duplicate (Ctrl+D) copies each beside itself, as Explorer names them, and Undo takes the copies away.
  await row('Plan.md').press('Control+d');
  await expect(row('Budget - Copy.md')).toBeVisible();
  await expect(row('Plan - Copy.md')).toBeVisible();
  await expect(page.getByRole('status')).toContainText('Copied 2 items to Work');
  expect(fs.readFileSync(path.join(work, 'Plan - Copy.md'), 'utf8')).toBe('# Plan\n');
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(row('Plan - Copy.md')).toHaveCount(0);
  expect(fs.existsSync(path.join(work, 'Budget - Copy.md'))).toBe(false);

  // Copy, then Paste in another folder: the originals stay.
  await row('Budget.md').click();
  await row('Notes.md').click({ modifiers: ['Control'] });
  await row('Notes.md').press('Control+c');
  await row('Archive').dblclick();
  await expect(page.getByRole('navigation', { name: 'Folder' })).toHaveText('All files › Notes › Work › Archive');
  // Alt+Up goes up a folder and back down, as in Explorer.
  await shell().keyboard.press('Alt+ArrowUp');
  await expect(page.getByRole('navigation', { name: 'Folder' })).toHaveText('All files › Notes › Work');
  await row('Archive').dblclick();
  await page.getByRole('grid', { name: 'Files in this folder' }).or(page.getByText('This folder is empty')).first().waitFor();
  await shell().keyboard.press('Control+v');
  await expect(row('Budget.md')).toBeVisible();
  await expect(row('Notes.md')).toBeVisible();
  expect(fs.existsSync(path.join(work, 'Archive', 'Budget.md'))).toBe(true);
  expect(fs.existsSync(path.join(work, 'Budget.md'))).toBe(true);

  // Ctrl+A and Delete: all of them to the Trash, and one Undo puts all back.
  await row('Budget.md').click();
  await row('Budget.md').press('Control+a');
  await expect(picked).toHaveCount(2);
  await row('Budget.md').press('Delete');
  await expect(page.getByRole('status')).toContainText('Moved 2 items to the Trash');
  expect(fs.readdirSync(path.join(work, 'Archive'))).toEqual([]);
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(row('Notes.md')).toBeVisible();
  expect(fs.readdirSync(path.join(work, 'Archive')).sort()).toEqual(['Budget.md', 'Notes.md']);
});

test('a box dragged from empty space picks the items it touches, Ctrl adds to them, and a click on empty space picks nothing', async () => {
  const work = path.join(userData, 'workspace', 'notes', 'Work');
  for (const n of ['Budget', 'Notes']) fs.writeFileSync(path.join(work, `${n}.md`), `# ${n}\n`);
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).last().dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  const row = (name: string) => page.getByRole('row', { name, exact: true });
  const picked = page.locator('[role=row][aria-selected="true"]');
  await expect(row('Plan.md')).toBeVisible();
  const mouse = shell().mouse;
  const at = async (name: string) => (await row(name).boundingBox())!;

  // Up from under the list, over the last two.
  const last = await at('Plan.md');
  const under = { x: last.x + last.width / 2, y: last.y + last.height + 60 };
  await mouse.move(under.x, under.y);
  await mouse.down();
  const notes = await at('Notes.md');
  await mouse.move(under.x - 80, notes.y + 10, { steps: 6 });
  await expect(shell().locator('.files-box')).toBeVisible();
  await expect(picked).toHaveCount(2);
  await mouse.up();
  await expect(shell().locator('.files-box')).toHaveCount(0);
  await expect(picked).toHaveCount(2);
  await expect(shell().getByLabel('About 2 items')).toContainText('2 items');

  // With Ctrl, from the empty part of a row that is not picked: the row joins them.
  const budget = await at('Budget.md');
  await shell().keyboard.down('Control');
  await mouse.move(budget.x + budget.width / 2, budget.y + 8);
  await mouse.down();
  await mouse.move(budget.x + budget.width / 2 + 30, budget.y + 20, { steps: 4 });
  await mouse.up();
  await shell().keyboard.up('Control');
  await expect(picked).toHaveCount(3);

  // The keyboard works on what was picked, and a click on empty space lets it all go.
  await mouse.click(under.x, under.y);
  await expect(picked).toHaveCount(0);
});

test('Rename 3 Items: words replaced in every name with the extension kept, a clash said before anything changes, and names swapped safely', async () => {
  const work = path.join(userData, 'workspace', 'notes', 'Work');
  for (const n of ['IMG_01.md', 'IMG_02.md', 'IMG_03.md']) fs.writeFileSync(path.join(work, n), `# ${n}\n`);
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  const row = (name: string) => page.getByRole('row', { name, exact: true });
  await row('IMG_01.md').click();
  await row('IMG_03.md').click({ modifiers: ['Shift'] });
  await row('IMG_03.md').press('F2');
  const dialog = shell().getByRole('dialog', { name: 'Rename 3 items' });
  // "Plan.md" is in the folder already: the first new name would land on it.
  await dialog.getByRole('textbox', { name: 'Find' }).fill('IMG_01');
  await dialog.getByRole('textbox', { name: 'Replace with' }).fill('Plan');
  await expect(dialog.getByRole('status')).toHaveText('“Plan.md” is already in this folder.');
  await expect(dialog.getByRole('button', { name: 'Rename' })).toBeDisabled();
  await dialog.getByRole('textbox', { name: 'Find' }).fill('IMG_');
  await dialog.getByRole('textbox', { name: 'Replace with' }).fill('Lisbon ');
  await expect(dialog.getByRole('list', { name: 'New names' }).getByRole('listitem')).toHaveText(['IMG_01.md → Lisbon 01.md', 'IMG_02.md → Lisbon 02.md', 'IMG_03.md → Lisbon 03.md']);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'files-rename-many.png') }); }
  await dialog.getByRole('button', { name: 'Rename' }).click();
  await expect(row('Lisbon 03.md')).toBeVisible();
  expect(fs.readdirSync(work).sort()).toEqual(['Lisbon 01.md', 'Lisbon 02.md', 'Lisbon 03.md', 'Plan.md']);
  expect(fs.readFileSync(path.join(work, 'Lisbon 02.md'), 'utf8')).toBe('# IMG_02.md\n');
  await expect(page.locator('[role=row][aria-selected="true"]')).toHaveCount(3);

  // Name and number, from the menu: Lisbon 1 to 3, then from 2, where each new name is another's old one.
  const numbered = async (from: string, first: string) => {
    await row('Lisbon 3.md').or(row('Lisbon 03.md')).click({ button: 'right' });
    await shell().getByRole('menuitem', { name: 'Rename 3 Items…' }).click();
    await dialog.getByRole('combobox', { name: 'Change' }).click();
    await shell().getByRole('option', { name: 'Name and number' }).click();
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Lisbon');
    await dialog.getByRole('textbox', { name: 'Start at' }).fill(from);
    await expect(dialog.getByRole('listitem').first()).toHaveText(first);
    await dialog.getByRole('button', { name: 'Rename' }).click();
    await expect(dialog).toBeHidden();
  };
  await numbered('1', 'Lisbon 01.md → Lisbon 1.md');
  await expect(row('Lisbon 3.md')).toBeVisible();
  await numbered('2', 'Lisbon 1.md → Lisbon 2.md');
  await expect(row('Lisbon 4.md')).toBeVisible();
  expect(fs.readdirSync(work).sort()).toEqual(['Lisbon 2.md', 'Lisbon 3.md', 'Lisbon 4.md', 'Plan.md']);
  expect(fs.readFileSync(path.join(work, 'Lisbon 3.md'), 'utf8')).toBe('# IMG_02.md\n');
});

test('the Trash lists what was trashed and where it was, puts it back there, and empties only after asking', async () => {
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  const plan = page.getByRole('row', { name: 'Plan.md', exact: true });
  await plan.click();
  await plan.press('Delete');
  await expect(plan).toHaveCount(0);

  const side = shell().getByRole('complementary', { name: 'Places' });
  await side.getByRole('button', { name: 'Trash', exact: true }).click();
  await expect(title()).toHaveText('Trash');
  const trash = shell().getByRole('region', { name: 'Trash', exact: true });
  const held = trash.getByRole('row', { name: 'Plan.md', exact: true });
  await expect(held).toContainText('Notes › Work');
  await held.click();
  await tools().getByRole('button', { name: 'Put back' }).click();
  await expect(trash).toContainText('The Trash is empty');
  expect(fs.readFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md'), 'utf8')).toBe('# Plan\n');

  // Gone for good only after saying so: Cancel keeps it, Delete empties the Trash.
  await side.getByRole('button', { name: 'All files' }).click();
  await page.getByRole('row', { name: 'Notes', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Plan.md', exact: true }).click();
  await page.getByRole('row', { name: 'Plan.md', exact: true }).press('Delete');
  await side.getByRole('button', { name: 'Trash', exact: true }).click();
  await tools().getByRole('button', { name: 'Empty Trash…' }).click();
  const ask = trash.getByRole('alertdialog', { name: 'Delete for good?' });
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(trash.getByRole('row', { name: 'Plan.md', exact: true })).toBeVisible();
  await tools().getByRole('button', { name: 'Empty Trash…' }).click();
  await ask.getByRole('button', { name: 'Delete' }).click();
  await expect(trash).toContainText('The Trash is empty');
  expect(fs.readdirSync(path.join(userData, 'workspace', '.trash')).filter((n) => !n.startsWith('.'))).toEqual([]);
});

test('a folder on this computer shows under This computer: browsed like a drive, deleting asks for the Recycle Bin, and removing it leaves the folder', async () => {
  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-place-'));
  try {
    fs.mkdirSync(path.join(place, 'Invoices'));
    fs.writeFileSync(path.join(place, 'Budget.csv'), 'Item,Cost\nVenue,900\n');
    await start();
    type Bridge = { drives: { addPlace?(p: string): Promise<{ id: string; name: string }> } };
    const added = await shell().evaluate((p) => (window as unknown as { mobius: Bridge }).mobius.drives.addPlace!(p), place);
    await openFiles();
    const side = shell().getByRole('complementary', { name: 'Places' });
    const row = side.getByRole('button', { name: added.name, exact: true });
    await row.click();
    const folder = shell().getByRole('region', { name: `${added.name} folder` });
    await expect(folder.getByRole('row', { name: 'Invoices', exact: true })).toBeVisible();
    await expect(folder.getByRole('row', { name: 'Budget.csv', exact: true })).toBeVisible();
    // On this computer a delete goes to the Recycle Bin, so it says so; cancelled, the file stays.
    await folder.getByRole('row', { name: 'Budget.csv', exact: true }).click({ button: 'right' });
    await shell().getByRole('menuitem', { name: /^Move to (Recycle Bin|Trash)/ }).click();
    await expect(shell().getByRole('alertdialog')).toContainText(/Move “Budget.csv” to the (Recycle Bin|Trash)\?/);
    await shell().getByRole('button', { name: 'Cancel' }).click();
    expect(fs.existsSync(path.join(place, 'Budget.csv'))).toBe(true);
    // Taken off the list, the folder and its files stay on the disk.
    await row.click({ button: 'right' });
    await shell().getByRole('menuitem', { name: 'Remove from this computer…' }).click();
    await shell().getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(row).toBeHidden();
    expect(fs.existsSync(path.join(place, 'Budget.csv'))).toBe(true);
  } finally {
    fs.rmSync(place, { recursive: true, force: true });
  }
});

test('a drive on the person\'s own server: added from its address, browsed, and files copied both ways', async () => {
  let dav: WebDavFixture | undefined;
  try {
    dav = await startWebDav('ana', 'app-pass');
    dav.folders.add('Shared');
    dav.files.set('Shared/Budget.csv', { body: Buffer.from('Item,Cost\nVenue,900\n'), version: 1 });
    await start();
    await openFiles();
    const side = shell().getByRole('complementary', { name: 'Places' });
    await side.getByRole('button', { name: 'Add a drive' }).click();
    const form = shell().getByRole('form', { name: 'New drive' });
    // A wrong password is said plainly, and nothing is kept.
    await form.getByRole('textbox', { name: 'Server address', exact: true }).fill(dav.origin);
    await form.getByRole('textbox', { name: 'User name', exact: true }).fill('ana');
    await form.getByLabel('App password', { exact: true }).fill('wrong');
    await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Home cloud');
    await form.getByRole('button', { name: 'Add drive' }).click();
    await expect(form.getByRole('alert')).toContainText('did not accept');
    // The server's address alone is enough: Files finds Nextcloud's folder for the account.
    await form.getByLabel('App password', { exact: true }).fill('app-pass');
    await form.getByRole('button', { name: 'Add drive' }).click();
    const drive = shell().getByRole('region', { name: 'Home cloud drive' });
    await expect(drive.getByRole('row', { name: 'Shared', exact: true })).toBeVisible();
    await expect(side.getByRole('button', { name: 'Home cloud', exact: true })).toHaveAttribute('aria-current', 'page');

    // Browse into a folder, and drag its file out onto the workspace in the sidebar: a copy lands there.
    await drive.getByRole('row', { name: 'Shared', exact: true }).dblclick();
    await expect(title()).toHaveText('Shared');
    const budget = drive.getByRole('row', { name: 'Budget.csv', exact: true });
    await expect(budget).toContainText('CSV');
    const workspaceRow = side.getByRole('button', { name: 'All files', exact: true });
    let dataTransfer = await shell().evaluateHandle(() => new DataTransfer());
    await budget.dispatchEvent('dragstart', { dataTransfer });
    await workspaceRow.dispatchEvent('dragover', { dataTransfer });
    await expect(workspaceRow).toHaveAttribute('data-drop', 'true');
    await workspaceRow.dispatchEvent('drop', { dataTransfer });
    await expect(shell().getByRole('status').filter({ hasText: 'Copied “Budget.csv” to Workspace' })).toBeVisible();
    await expect.poll(() => fs.existsSync(path.join(userData, 'workspace', 'Budget.csv'))).toBe(true);
    expect(fs.readFileSync(path.join(userData, 'workspace', 'Budget.csv'), 'utf8')).toBe('Item,Cost\nVenue,900\n');

    // A workspace file dragged onto the drive in the sidebar goes to the drive's top, never over one there.
    await workspaceRow.click();
    const files = shell().getByRole('region', { name: 'Files', exact: true });

    // The copy, changed here, is saved back over the drive's file: it is still the version that was copied.
    fs.writeFileSync(path.join(userData, 'workspace', 'Budget.csv'), 'Item,Cost\nVenue,900\nFood,300\n');
    await files.getByRole('row', { name: 'Budget.csv', exact: true }).click({ button: 'right' });
    await shell().getByRole('menu', { name: 'Budget.csv' }).getByRole('menuitem', { name: 'Save back to Home cloud' }).click();
    await expect(shell().getByRole('status').filter({ hasText: 'Saved “Budget.csv” back to Home cloud' })).toBeVisible();
    expect(dav.files.get('Shared/Budget.csv')?.body.toString()).toBe('Item,Cost\nVenue,900\nFood,300\n');
    // Changed on the server by someone else since, it is not replaced, and the message says so.
    dav.touch('Shared/Budget.csv', 'Item,Cost\nVenue,925\n');
    await files.getByRole('row', { name: 'Budget.csv', exact: true }).click({ button: 'right' });
    await shell().getByRole('menu', { name: 'Budget.csv' }).getByRole('menuitem', { name: 'Save back to Home cloud' }).click();
    await expect(shell().getByText('“Budget.csv” has changed on Home cloud since it was copied, so it was not replaced.')).toBeVisible();
    expect(dav.files.get('Shared/Budget.csv')?.body.toString()).toBe('Item,Cost\nVenue,925\n');

    await files.getByRole('row', { name: 'Notes', exact: true }).dblclick();
    await files.getByRole('row', { name: 'Work', exact: true }).dblclick();
    const driveRow = side.getByRole('button', { name: 'Home cloud', exact: true });
    dataTransfer = await shell().evaluateHandle(() => new DataTransfer());
    await files.getByRole('row', { name: 'Plan.md', exact: true }).dispatchEvent('dragstart', { dataTransfer });
    await driveRow.dispatchEvent('dragover', { dataTransfer });
    await expect(driveRow).toHaveAttribute('data-drop', 'true');
    await driveRow.dispatchEvent('drop', { dataTransfer });
    await expect(shell().getByRole('status').filter({ hasText: 'Copied “Plan.md” to Home cloud' })).toBeVisible();
    await expect.poll(() => dav!.files.get('Plan.md')?.body.toString()).toBe('# Plan\n');
    expect(fs.existsSync(path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md'))).toBe(true);

    // Someone changes the file on the server after Files listed it: Delete is refused, said plainly, and nothing is lost.
    await driveRow.click();
    await drive.getByRole('row', { name: 'Shared', exact: true }).dblclick();
    await expect(budget).toBeVisible();
    dav.touch('Shared/Budget.csv', 'Item,Cost\nVenue,950\n');
    await budget.click();
    await budget.press('Delete');
    await shell().getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(drive.getByRole('alert')).toContainText('changed on the server since Files listed it, so nothing was changed');
    expect(dav.files.get('Shared/Budget.csv')?.body.toString()).toBe('Item,Cost\nVenue,950\n');
  } finally {
    await dav?.close();
  }
});

test('a workspace folder synced with a drive: both ways, a sign-in that stopped working, and signing in again', async () => {
  const dav = await startWebDav('ana', 'app-pass');
  try {
    await start();
    type Bridge = { drives: { add(d: object): Promise<{ id: string }>; syncAdd(f: string, d: string, r: string): Promise<{ id: string }>; syncPairs(): Promise<{ id: string; status: { state: string } }[]>; signIn(id: string, p: string): Promise<{ ok: boolean }> } };
    const drive = await shell().evaluate((origin) => (window as unknown as { mobius: Bridge }).mobius.drives.add({ name: 'Cloud', server: origin, username: 'ana', password: 'app-pass' }), dav.origin);
    const pair = await shell().evaluate((id) => (window as unknown as { mobius: Bridge }).mobius.drives.syncAdd('notes', id, 'Notes'), drive.id);
    expect(pair.id).toBeTruthy();
    const local = path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md');
    const there = (p: string) => dav.files.get(p)?.body.toString('utf8');
    // The first round sends the folder.
    await expect.poll(() => there('Notes/Work/Plan.md'), { timeout: 20_000 }).toBe('# Plan\n');
    // Someone changes it on the server: it comes in.
    dav.touch('Notes/Work/Plan.md', '# Plan\nFrom the server\n');
    await expect.poll(() => fs.readFileSync(local, 'utf8'), { timeout: 20_000 }).toBe('# Plan\nFrom the server\n');
    // An edit here goes out.
    fs.writeFileSync(local, '# Plan\nFrom here\n');
    await expect.poll(() => there('Notes/Work/Plan.md'), { timeout: 20_000 }).toBe('# Plan\nFrom here\n');
    // The app password is revoked: the pair says so and stops, until signing in again.
    dav.setPassword('new-pass');
    dav.touch('Notes/Work/Later.md', 'later');
    const state = () => shell().evaluate(() => (window as unknown as { mobius: Bridge }).mobius.drives.syncPairs()).then((p) => p[0]?.status.state);
    await expect.poll(state, { timeout: 20_000 }).toBe('signIn');
    expect(await shell().evaluate((id) => (window as unknown as { mobius: Bridge }).mobius.drives.signIn(id, 'wrong'), drive.id)).toMatchObject({ ok: false });
    expect(await shell().evaluate((id) => (window as unknown as { mobius: Bridge }).mobius.drives.signIn(id, 'new-pass'), drive.id)).toEqual({ ok: true });
    await expect.poll(() => fs.existsSync(path.join(userData, 'workspace', 'notes', 'Work', 'Later.md')), { timeout: 20_000 }).toBe(true);
    await expect.poll(state).toBe('idle');
  } finally {
    await dav.close();
  }
});

test('Files pairs a folder with a drive, says how its sync stands, pauses, signs in again and stops', async () => {
  const dav = await startWebDav('ana', 'app-pass');
  try {
    await start();
    await openFiles();
    const side = shell().getByRole('complementary', { name: 'Places' });
    await side.getByRole('button', { name: 'Add a drive' }).click();
    const form = shell().getByRole('form', { name: 'New drive' });
    await form.getByRole('textbox', { name: 'Server address', exact: true }).fill(dav.origin);
    await form.getByRole('textbox', { name: 'User name', exact: true }).fill('ana');
    await form.getByLabel('App password', { exact: true }).fill('app-pass');
    await form.getByRole('textbox', { name: 'Name', exact: true }).fill('Cloud');
    await form.getByRole('button', { name: 'Add drive' }).click();
    await expect(shell().getByRole('region', { name: 'Cloud drive' })).toBeVisible();

    // Sync is off until the person pairs a folder: right-click it, Sync with a drive…, Start syncing.
    await side.getByRole('button', { name: 'All files', exact: true }).click();
    const files = shell().getByRole('region', { name: 'Files', exact: true });
    await files.getByRole('row', { name: 'Notes', exact: true }).click({ button: 'right' });
    await shell().getByRole('menuitem', { name: 'Sync with a drive…' }).click();
    const dialog = shell().getByRole('dialog', { name: 'Sync Notes with a drive' });
    await expect(dialog.getByRole('textbox', { name: 'Folder on the drive' })).toHaveValue('Notes');
    await dialog.getByRole('button', { name: 'Start syncing' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => dav.files.get('Notes/Work/Plan.md')?.body.toString('utf8'), { timeout: 20_000 }).toBe('# Plan\n');

    // The synced folder wears the glyph, and its page says how it stands in the line under the title.
    await expect(side.getByRole('img', { name: /^Synced with Cloud/ })).toBeVisible();
    await files.getByRole('row', { name: 'Notes', exact: true }).dblclick();
    const line = shell().locator('.sync-sub');
    await expect(line).toContainText('Up to date', { timeout: 20_000 });
    await tools().getByRole('button', { name: 'Pause syncing' }).click();
    await expect(line).toContainText('Paused');
    await tools().getByRole('button', { name: 'Resume syncing' }).click();
    await expect(line).toContainText('Up to date', { timeout: 20_000 });

    // The server stops taking the password: the line says so, and its link signs in again; what waited comes in.
    dav.setPassword('new-pass');
    dav.touch('Notes/Work/Later.md', 'later');
    const signIn = line.getByRole('button', { name: 'Sign in to Cloud again' });
    await expect(signIn).toBeVisible({ timeout: 20_000 });
    await expect(side.getByRole('img', { name: /^Synced with Cloud: Sign in/ })).toBeVisible();
    await signIn.click();
    const again = shell().getByRole('dialog', { name: 'Sign in to Cloud again' });
    await again.getByLabel('App password', { exact: true }).fill('new-pass');
    await again.getByRole('button', { name: 'Sign in' }).click();
    await expect(again).toHaveCount(0);
    await expect.poll(() => fs.existsSync(path.join(userData, 'workspace', 'notes', 'Work', 'Later.md')), { timeout: 20_000 }).toBe(true);
    await expect(line).toContainText('Up to date', { timeout: 20_000 });

    // Stop syncing asks first, and changes no files on either side.
    await side.getByRole('button', { name: 'All files', exact: true }).click();
    await files.getByRole('row', { name: 'Notes', exact: true }).click({ button: 'right' });
    await shell().getByRole('menuitem', { name: 'Stop syncing…' }).click();
    await shell().getByRole('alertdialog').getByRole('button', { name: 'Stop syncing' }).click();
    await expect(side.getByRole('img', { name: /^Synced with Cloud/ })).toHaveCount(0);
    expect(dav.files.get('Notes/Work/Plan.md')?.body.toString('utf8')).toBe('# Plan\n');
    expect(fs.existsSync(path.join(userData, 'workspace', 'notes', 'Work', 'Plan.md'))).toBe(true);
  } finally {
    await dav.close();
  }
});

test('the bar follows what is picked: one file’s actions, and Rename names it in place', async () => {
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  const named = (names: string[]) => expect.poll(() => tools().getByRole('button').evaluateAll((all) => all.filter((b) => b.checkVisibility()).map((b) => b.getAttribute('aria-label')))).toEqual(names);
  await named(['Add', 'Undo']);
  await page.getByRole('row', { name: 'Plan.md', exact: true }).click();
  await named(['Add', 'Undo', 'Rename', 'Copy', 'Cut', 'Duplicate', 'Move to Trash']);
  if (process.env.MOBIUS_SCREENS) {
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'files-selection.png') });
  }
  await tools().getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByRole('textbox', { name: 'New name for Plan.md' })).toBeVisible();
});

test('Recents, search everywhere, favorites, adding files from the computer, and .zip archives', async () => {
  const work = path.join(userData, 'workspace');
  fs.mkdirSync(path.join(work, 'Trips', '2026'), { recursive: true });
  fs.writeFileSync(path.join(work, 'Trips', '2026', 'Lisbon plan.txt'), 'Day one: Alfama');
  fs.writeFileSync(path.join(work, 'Budget.csv'), 'a,b\n');
  await start();
  await openFiles();
  const side = () => shell().getByRole('complementary', { name: 'Places' });
  const page = shell().getByRole('region', { name: 'Files', exact: true });

  // Recents: files from every folder, newest first, each saying where it is.
  await side().getByRole('button', { name: 'Recents' }).click();
  const recents = shell().getByRole('grid', { name: 'Recents' });
  await expect(recents.getByRole('row', { name: 'Lisbon plan.txt' })).toContainText('2026');
  await expect(recents.getByRole('row', { name: 'Budget.csv' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'files-recents.png') }); }

  // Search everywhere: from the Workspace, a file two folders down; Show in folder goes to it, picked.
  await side().getByRole('button', { name: 'All files' }).click();
  await find().fill('lisbon');
  await shell().getByRole('radiogroup', { name: 'Search in' }).getByRole('radio', { name: 'Everywhere' }).click();
  const found = shell().getByRole('grid', { name: 'Found everywhere' });
  await expect(found.getByRole('row', { name: 'Lisbon plan.txt' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'files-search-everywhere.png') }); }
  await found.getByRole('row', { name: 'Lisbon plan.txt' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Show in folder' }).click();
  await expect(title()).toHaveText('2026');
  await expect(page.getByRole('row', { name: 'Lisbon plan.txt' })).toBeVisible();
  await find().fill('');
  await shell().getByRole('radiogroup', { name: 'Search in' }).waitFor({ state: 'detached' });

  // Favourites: a folder pinned to the sidebar from its menu, and taken off again.
  await side().getByRole('button', { name: 'All files' }).click();
  await page.getByRole('row', { name: 'Trips', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Add to Favorites' }).click();
  const favourites = side().getByRole('region', { name: 'Favorites' });
  await expect(favourites.getByRole('button', { name: 'Trips' })).toBeVisible();
  await favourites.getByRole('button', { name: 'Trips' }).click();
  await expect(title()).toHaveText('Trips');

  // Files from this computer: Add files copies them into the folder open, with Undo.
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Files from this computer');
  await (await chooser).setFiles([{ name: 'ticket.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fake') }, { name: 'map.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71]) }]);
  await expect(shell().locator('.ui-undo-text')).toHaveText('Added 2 items to Trips');
  await expect(page.getByRole('row', { name: 'ticket.pdf' })).toBeVisible();
  expect(fs.readFileSync(path.join(work, 'Trips', 'ticket.pdf'), 'utf8')).toBe('%PDF-1.4 fake');

  // Compress makes Name.zip beside it; Extract unpacks into a folder of its name.
  await page.getByRole('row', { name: '2026', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Compress' }).click();
  await expect(page.getByRole('row', { name: '2026.zip' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('row', { name: '2026.zip' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Extract' }).click();
  await expect(page.getByRole('row', { name: '2026 2', exact: true })).toBeVisible();
  expect(fs.readFileSync(path.join(work, 'Trips', '2026 2', '2026', 'Lisbon plan.txt'), 'utf8')).toBe('Day one: Alfama');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'files-zip.png') }); }
});

test('color tags: put on from the right-click menu, shown as dots, listed under Tags, and kept through a rename and the Trash', async () => {
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Budget.md'), '# Budget\n');
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  const plan = page.getByRole('row', { name: 'Plan.md', exact: true });
  await plan.click({ button: 'right' });
  await shell().getByRole('menu').getByRole('menuitemcheckbox', { name: 'Red' }).click();
  await shell().keyboard.press('Escape');
  await plan.click({ button: 'right' });
  await expect(shell().getByRole('menu').getByRole('menuitemcheckbox', { name: 'Red' })).toBeChecked();
  await shell().getByRole('menu').getByRole('menuitemcheckbox', { name: 'Blue' }).click();
  await shell().keyboard.press('Escape');
  await expect(plan.getByRole('img', { name: 'Tags: Red, Blue' })).toBeVisible();

  // Under Tags in the sidebar: each colour is a place listing what wears it, wherever it is.
  const side = shell().getByRole('complementary', { name: 'Places' });
  await side.getByRole('button', { name: /^Red/ }).click();
  const tagged = shell().getByRole('grid', { name: 'Tagged Red' });
  await expect(tagged.getByRole('row', { name: 'Plan.md' })).toBeVisible();
  await expect(tagged.getByRole('row')).toHaveCount(2); // the header and Plan.md
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'files-tags.png') }); }

  // Renamed, it keeps its tags; trashed, they go; Undo brings them back.
  await tagged.getByRole('row', { name: 'Plan.md' }).getByRole('button', { name: 'Work' }).click();
  await plan.click();
  await plan.press('F2');
  await page.getByRole('textbox', { name: 'New name for Plan.md' }).fill('Build plan.md');
  await page.getByRole('textbox', { name: 'New name for Plan.md' }).press('Enter');
  const renamed = page.getByRole('row', { name: 'Build plan.md', exact: true });
  await expect(renamed.getByRole('img', { name: 'Tags: Red, Blue' })).toBeVisible();
  await renamed.click();
  await renamed.press('Delete');
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(renamed.getByRole('img', { name: 'Tags: Red, Blue' })).toBeVisible();
  await renamed.click();
  await renamed.press('Delete');
  await expect(renamed).toHaveCount(0);
  // With nothing wearing it any more, the color is not listed.
  await expect(side.getByRole('button', { name: /^Blue/ })).toHaveCount(0);
  // The file itself never changed.
  expect(fs.existsSync(path.join(userData, 'workspace', 'notes', 'Work', 'Budget.md'))).toBe(true);
});

test('column view: a column for each folder on the way down, the chosen folder’s contents after it, and the arrows move across', async () => {
  fs.writeFileSync(path.join(userData, 'workspace', 'notes', 'Work', 'Budget.md'), '# Budget\n');
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await runTool(shell(), 'As columns');
  await page.getByRole('row', { name: 'Notes', exact: true }).click();
  // The chosen folder's contents show in the next column.
  const next = page.getByRole('list', { name: 'Notes' });
  await expect(next.getByRole('listitem', { name: 'Work' })).toBeVisible();
  // → goes into it: the workspace becomes the column before, Notes marked in it.
  await page.getByRole('row', { name: 'Notes', exact: true }).press('ArrowRight');
  await expect(title()).toHaveText('Notes');
  await expect(page.getByRole('list', { name: 'All files' }).getByRole('listitem', { name: 'Notes' })).toHaveAttribute('aria-current', 'true');
  await page.getByRole('row', { name: 'Work', exact: true }).press('ArrowRight');
  await expect(page.getByRole('row', { name: 'Plan.md', exact: true })).toBeVisible();
  await page.getByRole('row', { name: 'Plan.md', exact: true }).click();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'files-columns.png') }); }
  // ← goes back a column with the folder it came from chosen.
  await page.getByRole('row', { name: 'Plan.md', exact: true }).press('ArrowLeft');
  await expect(page.getByRole('row', { name: 'Work', exact: true })).toHaveAttribute('aria-selected', 'true');
  // A row in an earlier column: its folder opens with it chosen.
  await page.getByRole('list', { name: 'All files' }).getByRole('listitem', { name: 'Notes' }).click();
  await expect(title()).toHaveText('All files');
  await expect(page.getByRole('row', { name: 'Notes', exact: true })).toHaveAttribute('aria-selected', 'true');
  // The view is remembered.
  await shell().getByRole('button', { name: /^File: / }).click();
  await expect(shell().getByRole('menuitemcheckbox', { name: 'As columns' })).toBeChecked();
});

test("a file in a shared folder shows its version history and puts an earlier one back; the folder shows who changed what", async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'docs', 'Trip'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'docs', 'Trip', 'Days.md'), '# Days\n\nFly out on Monday.\n');
  await start();
  // The folder's server, stood in for: a shared folder docs/Trip with three versions of one file.
  await shell().evaluate(() => {
    const now = Date.now();
    // Today and yesterday by the calendar, so the labels hold just after midnight too.
    const midnight = new Date(now).setHours(0, 0, 0, 0);
    const mine = Math.max(now - 5 * 60_000, midnight + 1000);
    const anns = midnight - 12 * 3_600_000;
    const share = { id: 's1', folder: 'docs/Trip', name: 'Trip', role: 'owner' as const, from: '', server: 'https://sync.example' };
    const versions = [
      { n: 3, at: mine, by: 'me', name: 'You', bytes: 31 },
      { n: 2, at: anns, by: 'a', name: 'Ann', bytes: 29 },
      { n: 1, at: now - 5 * 86_400_000, by: 'me', name: 'You', bytes: 8 },
    ];
    const texts: Record<number, string> = { 3: '# Days\n\nFly out on Monday.\n', 2: '# Days\n\nFly out on Sunday.\n', 1: '# Days\n' };
    const w = window as unknown as { restored: number[] };
    w.restored = [];
    Object.assign(window.mobius.serverSync!, {
      status: async () => ({ on: true, folders: ['docs', 'notes'] }),
      shares: async () => ({ shares: [share] }),
      versions: async () => ({ versions }),
      version: async (_p: string, n: number) => ({ text: texts[n] ?? '' }),
      restoreVersion: async (_p: string, n: number) => { w.restored.push(n); return { ok: true as const }; },
      activity: async () => ({ activity: [
        { path: 'docs/Trip/Days.md', gone: false, n: 3, at: mine, by: 'me', name: 'You' },
        { path: 'docs/Trip/Days.md', gone: false, n: 2, at: anns, by: 'a', name: 'Ann' },
        { path: 'docs/Trip/Old.md', gone: true, n: 4, at: now - 2 * 86_400_000, by: 'a', name: 'Ann' },
      ] }),
    });
  });
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Docs', exact: true }).dblclick();
  // The shared folder: Activity… says who changed what, and when.
  await page.getByRole('row', { name: 'Trip', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Activity…' }).click();
  const activity = shell().getByRole('dialog', { name: 'Activity in Trip' });
  await expect(activity.getByRole('list', { name: 'Changes' }).getByRole('listitem')).toHaveText([/You changed Days\.md.*Today/, /Ann changed Days\.md.*Yesterday/, /Ann removed Old\.md/]);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(600); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'activity.png') }); }
  // A line's file opens that file's versions.
  await activity.getByRole('button', { name: 'Days.md' }).first().click();
  const history = shell().getByRole('dialog', { name: 'Version history of Days.md' });
  const list = history.getByRole('listbox', { name: 'Versions' });
  await expect(list.getByRole('option')).toHaveCount(3);
  await expect(list.getByRole('option').first()).toContainText('Now');
  await expect(history.getByLabel('This version')).toContainText('Fly out on Monday.');
  // The newest is what the file is now, so there is nothing to restore until an earlier one is chosen.
  await expect(history.getByRole('button', { name: 'Restore this version' })).toHaveCount(0);
  await list.getByRole('option').filter({ hasText: 'Ann' }).click();
  await expect(history.getByLabel('This version')).toContainText('Fly out on Sunday.');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'history.png') });
  await history.getByRole('button', { name: 'Restore this version' }).click();
  await expect(history).toHaveCount(0);
  expect(await shell().evaluate(() => (window as unknown as { restored: number[] }).restored)).toEqual([2]);

  // The same from the file's own menu; a picture keeps no versions, so it has no such entry.
  await page.getByRole('row', { name: 'Trip', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Days.md', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Version history…' }).click();
  await expect(shell().getByRole('dialog', { name: 'Version history of Days.md' })).toBeVisible();
});

test('Go to folder takes a typed path, in any case, offers the folders that fit, and says when one is not there', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'notes', 'Work', 'Q4 plans'), { recursive: true });
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await expect(page.getByRole('row', { name: 'Notes', exact: true })).toBeVisible();
  await shell().keyboard.press('Control+Shift+g');
  const dialog = shell().getByRole('dialog', { name: 'Go to folder' });
  const box = dialog.getByRole('textbox', { name: 'Folder' });
  // A top folder by the name it shows as, then the folders in it offered as the path is typed.
  await box.fill('/Notes/w');
  await expect(dialog.getByRole('list', { name: 'Folders' }).getByRole('button')).toHaveText(['Work']);
  await dialog.getByRole('button', { name: 'Work' }).click();
  await expect(box).toHaveValue('/Notes/Work/');
  await expect(dialog.getByRole('list', { name: 'Folders' }).getByRole('button')).toHaveText(['Q4 plans']);
  // A part that is not there is named.
  await box.fill('notes/work/nope');
  await box.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('There is no folder “nope” in Notes › Work.');
  await box.fill('NOTES/work/q4 PLANS');
  await box.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Folder' })).toHaveText('All files › Notes › Work › Q4 plans');
  // The field under the files takes a folder's path too; other words stay a search.
  const search = find();
  await search.fill('notes/work');
  await search.press('Enter');
  await expect(page.getByRole('navigation', { name: 'Folder' })).toHaveText('All files › Notes › Work');
  await expect(search).toHaveValue('');
  // From the folder's name too; ".." goes up from here.
  await runTool(shell(), 'Go to folder…');
  await box.fill('..');
  await box.press('Enter');
  await expect(page.getByRole('navigation', { name: 'Folder' })).toHaveText('All files › Notes');
});

test('the pictures view says what it is sorted by, and its menu changes it', async () => {
  const work = path.join(userData, 'workspace', 'notes', 'Work');
  fs.writeFileSync(path.join(work, 'Budget.md'), '# Budget, with rather more to say than the plan has\n');
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Notes', exact: true }).dblclick();
  await page.getByRole('row', { name: 'Work', exact: true }).dblclick();
  await expect(page.getByRole('row', { name: 'Budget.md', exact: true })).toBeVisible();
  await shell().getByRole('group', { name: 'Look' }).getByRole('button', { name: 'Pictures' }).click();
  const names = () => page.locator('[role="row"][data-path]').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')));
  expect(await names()).toEqual(['Budget.md', 'Plan.md']);
  await page.getByRole('button', { name: 'Sort: Name' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Size' }).click();
  // The largest first, as size is mostly wanted; the other way round is in the same menu.
  await expect(page.getByRole('button', { name: 'Sort: Size' })).toBeVisible();
  await expect.poll(names).toEqual(['Budget.md', 'Plan.md']);
  await page.getByRole('button', { name: 'Sort: Size' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Smallest first' }).click();
  await expect.poll(names).toEqual(['Plan.md', 'Budget.md']);
});

test('the pictures view shows what is inside each file, in a folder and in Recents', async () => {
  const at = (...parts: string[]) => { const file = path.join(userData, 'workspace', ...parts); fs.mkdirSync(path.dirname(file), { recursive: true }); return file; };
  fs.writeFileSync(at('Trip', 'Packing.csv'), 'Item,Count\nBoots,2\n');
  fs.writeFileSync(at('Trip', 'Tune.wav'), 'x');
  fs.writeFileSync(at('slides', 'Decks', 'Trail.md'), '# The High Trail\n\nForty miles above the tree line\n');
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 400]).drawRectangle({ x: 0, y: 0, width: 300, height: 400, color: rgb(0.1, 0.4, 0.3) });
  fs.writeFileSync(at('Trip', 'Guide.pdf'), await pdf.save());
  await start();
  await openFiles();
  const page = shell().getByRole('region', { name: 'Files', exact: true });
  await page.getByRole('row', { name: 'Trip', exact: true }).dblclick();
  await shell().getByRole('group', { name: 'Look' }).getByRole('button', { name: 'Pictures' }).click();
  const tile = (where: Locator, name: string) => where.getByRole('row', { name, exact: true }).locator('.files-tile');
  await expect(tile(page, 'Guide.pdf').locator('img')).toHaveAttribute('src', /^data:image\/webp/);
  await expect(tile(page, 'Packing.csv')).toContainText('Boots');
  await expect(tile(page, 'Tune.wav').locator('.files-icon')).toBeVisible();
  // Space shows a PDF's first page.
  await page.getByRole('row', { name: 'Guide.pdf', exact: true }).click();
  await shell().keyboard.press('Space');
  await expect(shell().getByRole('dialog', { name: 'Preview of Guide.pdf' }).getByRole('img', { name: 'The first page of Guide.pdf' })).toBeVisible();
  await shell().keyboard.press('Escape');

  // Recents keeps the same view, with work from every app; the arrows go along the row.
  await shell().getByRole('complementary', { name: 'Places' }).getByRole('button', { name: 'Recents' }).click();
  const recents = shell().getByRole('region', { name: 'Recents' });
  await expect(tile(recents, 'Trail').locator('.slide-title')).toHaveText('The High Trail');
  await expect(tile(recents, 'Plan')).toContainText('Plan');
  const rows = recents.locator('[role="row"][data-path]');
  await rows.first().click();
  await shell().keyboard.press('ArrowRight');
  await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true');
  await shell().getByRole('group', { name: 'Look' }).getByRole('button', { name: 'List' }).click();
  await expect(recents.getByRole('columnheader', { name: 'Where' })).toBeVisible();
});

/** A 2 by 2 red picture. */
const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==';

test('a picture saved beside a part opens as itself, and copied from Recents it pastes on a slide', async () => {
  const work = path.join(userData, 'workspace');
  fs.mkdirSync(path.join(work, 'cad', 'Parts', 'Bracket files'), { recursive: true });
  fs.writeFileSync(path.join(work, 'cad', 'Parts', 'Bracket files', 'Bracket.png'), Buffer.from(DOT, 'base64'));
  fs.mkdirSync(path.join(work, 'contacts', 'Contacts'), { recursive: true });
  fs.writeFileSync(path.join(work, 'contacts', 'Contacts', '1a2-0.vcf'), 'BEGIN:VCARD\r\nVERSION:3.0\r\nUID:1a2-0\r\nFN:Jonas Weber\r\nEMAIL:jonas@aldercafe.example\r\nEND:VCARD\r\n');
  fs.mkdirSync(path.join(work, 'slides', 'Decks'), { recursive: true });
  fs.writeFileSync(path.join(work, 'slides', 'Decks', 'Launch.md'), '# Launch\n\nHello\n');
  fs.mkdirSync(path.join(work, 'docs', 'Work'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', 'Work', 'Site visit.md'), '# Site visit\n\nMounted on Friday\n');
  // The card is the newest, so it is among the few shown at the top.
  fs.utimesSync(path.join(work, 'contacts', 'Contacts', '1a2-0.vcf'), new Date(Date.now() + 60_000), new Date(Date.now() + 60_000));
  await start();
  await openFiles();
  // A person's card goes by their name, and shows them rather than the file's text.
  await shell().getByRole('group', { name: 'Look' }).getByRole('button', { name: 'Pictures' }).click();
  const cards = shell().getByRole('rowgroup', { name: 'Lately' });
  await expect(cards.getByRole('row', { name: /Jonas Weber/ })).toContainText('jonas@aldercafe.example');
  await expect(cards).not.toContainText('BEGIN:VCARD');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'files-cards.png') });

  await shell().getByRole('complementary', { name: 'Places' }).getByRole('button', { name: 'Recents' }).click();
  const picture = shell().getByRole('grid', { name: 'Recents' }).getByRole('row', { name: 'Bracket.png' });
  await picture.dblclick();
  const look = shell().getByRole('dialog', { name: 'Preview of Bracket.png' });
  await expect(look.getByRole('img')).toBeVisible();
  await expect(look.getByRole('button', { name: 'Open in Photo' })).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(look).toHaveCount(0);

  await picture.click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Copy Ctrl+C' }).click();
  await shell().getByRole('grid', { name: 'Recents' }).getByRole('row', { name: 'Launch' }).dblclick();
  await expect(shell().locator('.slide-page, .slides-stage, [aria-label^="Slide"]').first()).toBeVisible();
  await shell().keyboard.press('Control+v');
  await expect.poll(() => fs.readFileSync(path.join(work, 'slides', 'Decks', 'Launch.md'), 'utf8'), { timeout: 15_000 }).toContain('Bracket');
  // The same copy goes into a document.
  await openFiles();
  await shell().getByRole('grid', { name: 'Recents' }).getByRole('row', { name: 'Site visit' }).dblclick();
  await shell().getByRole('textbox', { name: 'Document text' }).getByText('Mounted on Friday').click();
  await shell().keyboard.press('Control+v');
  await expect.poll(() => fs.readFileSync(path.join(work, 'docs', 'Work', 'Site visit.md'), 'utf8'), { timeout: 15_000 }).toContain('Bracket');
  // A field that takes only words gets where the file is, as other programs do.
  await openFiles();
  const search = shell().getByRole('complementary', { name: 'Places' }).getByRole('searchbox');
  await search.click();
  await shell().keyboard.press('Control+v');
  await expect(search).toHaveValue('cad/Parts/Bracket files/Bracket.png');
});

test('From Mobius offers work as others open it, and answers with real files', async () => {
  const work = path.join(userData, 'workspace');
  fs.mkdirSync(path.join(work, 'docs', 'Trips'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', 'Trips', 'Untitled.md'), '# Lisbon plan\n\nDay one: Alfama\n');
  fs.mkdirSync(path.join(work, 'sheets', 'Budget'), { recursive: true });
  fs.writeFileSync(path.join(work, 'sheets', 'Budget', 'Sheet 1.csv'), 'Item,Cost\nTrain,40\n');
  fs.mkdirSync(path.join(work, 'slides', 'Decks'), { recursive: true });
  fs.writeFileSync(path.join(work, 'slides', 'Decks', 'Launch.md'), '# Launch\n\nHello\n');
  fs.mkdirSync(path.join(work, 'cad', 'Parts', 'Bracket files'), { recursive: true });
  fs.writeFileSync(path.join(work, 'cad', 'Parts', 'Bracket.json'), '{}');
  fs.writeFileSync(path.join(work, 'cad', 'Parts', 'Bracket files', 'Bracket.png'), Buffer.from(DOT, 'base64'));
  await start();
  // Asked as an app asks (PickFromMobius.tsx): what comes back is kept on the window for the test to read.
  const ask = (detail: object) => shell().evaluate((d) => {
    const w = window as unknown as { got?: unknown };
    w.got = undefined;
    window.dispatchEvent(new CustomEvent('mobius:pick-from-mobius', { cancelable: true, detail: { ...d, done: async (files: File[]) => {
      w.got = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type.split('/')[0], start: [...new Uint8Array(await f.slice(0, 2).arrayBuffer())] })));
    } } }));
  }, detail);
  const got = () => shell().evaluate(() => (window as unknown as { got?: unknown }).got);
  const picker = shell().getByRole('dialog', { name: 'From Mobius' });
  await ask({ many: true });
  await expect(picker.getByRole('option')).toHaveCount(5);
  await expect(picker.getByRole('option', { name: /Lisbon plan/ })).toContainText('as Word');
  await picker.getByRole('option', { name: /Lisbon plan/ }).click();
  await picker.getByRole('option', { name: /Budget/ }).click();
  await picker.getByRole('option', { name: /Launch/ }).click();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'from-mobius.png') }); }
  await picker.getByRole('button', { name: 'Add 3' }).click();
  await expect.poll(got).toEqual([
    { name: 'Lisbon plan.docx', type: 'application', start: [80, 75] },
    { name: 'Budget.xlsx', type: 'application', start: [80, 75] },
    { name: 'Launch.pptx', type: 'application', start: [80, 75] },
  ]);
  await expect(picker).toHaveCount(0);
  // Nothing is left behind in Exports.
  expect(fs.existsSync(path.join(work, 'Exports')) ? fs.readdirSync(path.join(work, 'Exports')) : []).toEqual([]);

  // Only pictures, found by typing, taken with Enter; closing answers with none.
  await ask({ accept: 'picture' });
  await expect(picker.getByRole('option')).toHaveCount(1);
  await picker.getByRole('searchbox').fill('brack');
  await picker.getByRole('searchbox').press('Enter');
  await expect.poll(got).toEqual([{ name: 'Bracket.png', type: 'image', start: [137, 80] }]);
  await ask({});
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(got).toEqual([]);
  // One that weighs too much is refused in words, with the picker still open.
  await ask({ accept: 'picture', most: 10 });
  await picker.getByRole('option', { name: /Bracket/ }).dblclick();
  await expect(picker.getByRole('alert')).toContainText('could not be used');
});

test('a photo goes out of Files with its edits, and shows them there', async () => {
  const album = path.join(userData, 'workspace', 'photos', 'Trip');
  fs.mkdirSync(album, { recursive: true });
  fs.writeFileSync(path.join(album, 'Red.png'), Buffer.from(DOT, 'base64'));
  fs.writeFileSync(path.join(album, 'Red.png.edits.json'), JSON.stringify({ version: 1, adjustments: [{ id: 'a1', name: 'Grey', saturation: -100 }] }));
  await start();
  await openFiles();
  // How far a picture is from grey: 0 when its edits are on it, over 200 for the photo as it was taken.
  const colour = (src: string) => shell().evaluate(async (from) => {
    const img = new Image(); img.src = from; await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = 1;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0, 1, 1);
    const [r = 0, gr = 0, b = 0] = g.getImageData(0, 0, 1, 1).data;
    return Math.max(r, gr, b) - Math.min(r, gr, b);
  }, src);
  expect(await colour(`data:image/png;base64,${DOT}`)).toBeGreaterThan(100);
  await shell().getByRole('group', { name: 'Look' }).getByRole('button', { name: 'Pictures' }).click();
  const card = shell().getByRole('rowgroup', { name: 'Lately' }).getByRole('row', { name: /^Red/ }).first();
  await expect(card.locator('img')).toBeVisible();
  expect(await colour((await card.locator('img').getAttribute('src'))!)).toBeLessThan(12);

  await shell().evaluate(() => {
    const w = window as unknown as { got?: unknown };
    window.dispatchEvent(new CustomEvent('mobius:pick-from-mobius', { cancelable: true, detail: { accept: 'picture', done: async ([file]: File[]) => {
      w.got = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok({ name: file!.name, src: r.result }); r.readAsDataURL(file!); });
    } } }));
  });
  await shell().getByRole('dialog', { name: 'From Mobius' }).getByRole('option', { name: /Red/ }).dblclick();
  const got = () => shell().evaluate(() => (window as unknown as { got?: { name: string; src: string } }).got);
  await expect.poll(async () => (await got())?.name).toMatch(/^Red\.(png|jpg)$/);
  expect(await colour((await got())!.src)).toBeLessThan(12);
});

test('a file in Downloads opens in the app for its kind, as one copy', async () => {
  const work = path.join(userData, 'workspace');
  fs.mkdirSync(path.join(work, 'Downloads'), { recursive: true });
  fs.writeFileSync(path.join(work, 'Downloads', 'prices.csv'), 'Item,Price\nBolt,2\n');
  fs.writeFileSync(path.join(work, 'Downloads', 'Site.png'), Buffer.from(DOT, 'base64'));
  await start();
  const downloads = async () => {
    await openFiles();
    // Files comes back to the folder it was in, once that has been read.
    const folder = shell().getByRole('row', { name: /^Downloads/ }), file = shell().getByRole('row', { name: /prices/ });
    await expect(folder.or(file).first()).toBeVisible();
    if (await folder.isVisible()) await folder.dblclick();
  };
  const books = () => (fs.existsSync(path.join(work, 'sheets')) ? fs.readdirSync(path.join(work, 'sheets')).filter((n) => n.startsWith('prices')) : []);
  await downloads();
  await shell().getByRole('row', { name: /prices/ }).dblclick();
  await expect(shell().getByText('This is a copy in Sheets. The file in Downloads stays as it is.')).toBeVisible();
  await expect(shell().getByRole('gridcell', { name: 'A2', exact: true })).toHaveText('Bolt');
  expect(books()).toEqual(['prices']);
  await downloads();
  await shell().getByRole('row', { name: /prices/ }).dblclick();
  await expect(shell().getByRole('gridcell', { name: 'A2', exact: true })).toHaveText('Bolt');
  expect(books()).toEqual(['prices']);
  // A newer file under the same name is not the copy made before.
  fs.writeFileSync(path.join(work, 'Downloads', 'prices.csv'), 'Item,Price\nScrew,3\n');
  await downloads();
  await shell().getByRole('row', { name: /prices/ }).dblclick();
  await expect(shell().getByRole('gridcell', { name: 'A2', exact: true })).toHaveText('Screw');
  expect(books().length).toBe(2);
  // A picture is looked at first, and nothing is copied until it is asked for.
  await downloads();
  await shell().getByRole('row', { name: /Site/ }).dblclick();
  const look = shell().getByRole('dialog', { name: 'Preview of Site.png' });
  await expect(look.getByRole('img')).toBeVisible();
  expect(fs.existsSync(path.join(work, 'photos', 'From Files'))).toBe(false);
  await look.getByRole('button', { name: 'Open in Photo' }).click();
  await expect.poll(() => fs.existsSync(path.join(work, 'photos', 'From Files', 'Site.png'))).toBe(true);
  expect(fs.existsSync(path.join(work, 'Downloads', 'Site.png'))).toBe(true);
});

test('From Mobius with a lot of work keeps every name to read, and scrolls', async () => {
  const folder = path.join(userData, 'workspace', 'docs', 'Work');
  fs.mkdirSync(folder, { recursive: true });
  for (let i = 1; i <= 45; i++) fs.writeFileSync(path.join(folder, `Report ${i}.md`), `# Report ${i}\n\nLine\n`);
  await start();
  await shell().evaluate(() => { window.dispatchEvent(new CustomEvent('mobius:pick-from-mobius', { cancelable: true, detail: { many: true, done: () => undefined } })); });
  const tiles = shell().getByRole('dialog', { name: 'From Mobius' }).getByRole('option');
  await expect.poll(() => tiles.count()).toBeGreaterThanOrEqual(45);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(800); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'from-mobius-many.png') }); }
  // The name is inside its tile, not cut away under it.
  const cut = await tiles.evaluateAll((all) => all.filter((t) => t.querySelector('.files-recent-name')!.getBoundingClientRect().bottom > t.getBoundingClientRect().bottom).length);
  expect(cut).toBe(0);
  await expect(tiles.last()).not.toBeInViewport();
  await tiles.last().scrollIntoViewIfNeeded();
  await expect(tiles.last().locator('.files-recent-name')).toBeInViewport({ ratio: 1 });
});

test('From Mobius in a space shows what the space holds first', async () => {
  const folder = path.join(userData, 'workspace', 'docs', 'Work');
  fs.mkdirSync(folder, { recursive: true });
  for (const [i, name] of ['Brackets', 'Family trip', 'Fourth visit'].entries()) {
    fs.writeFileSync(path.join(folder, `${name}.md`), `# ${name}\n\nLine\n`);
    const at = new Date(Date.now() + (i + 1) * 60_000);
    fs.utimesSync(path.join(folder, `${name}.md`), at, at);
  }
  fs.writeFileSync(path.join(userData, 'projects.json'), JSON.stringify([{ id: 'p1', name: 'Alder Cafe', rules: {}, threads: [], items: [{ id: 'i1', app: 'docs', ref: JSON.stringify({ app: 'docs', path: 'Work/Brackets.md', title: 'Brackets' }), label: 'Brackets' }] }]));
  await start();
  const ask = () => shell().evaluate(() => { window.dispatchEvent(new CustomEvent('mobius:pick-from-mobius', { cancelable: true, detail: { done: () => undefined } })); });
  const picker = shell().getByRole('dialog', { name: 'From Mobius' });
  const names = picker.getByRole('option').locator('.files-recent-name');
  await ask();
  await expect(names.first()).toHaveText('Fourth visit');
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await shell().evaluate(() => localStorage.setItem('mobius.work.space', 'p1'));
  await shell().reload();
  await shell().waitForSelector('html[data-keys-ready]', { state: 'attached' });
  await expect.poll(async () => { if (await picker.count() === 0) await ask(); return names.first().textContent({ timeout: 2000 }).catch(() => ''); }).toBe('Brackets');
  await expect(names.nth(1)).toHaveText('Fourth visit');
});
