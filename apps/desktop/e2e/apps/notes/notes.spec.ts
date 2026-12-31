import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barShare, barTools, goTo, launch, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

test.skip(process.env.MOBIUS_SHELL !== 'tauri', 'Notes is built in the Tauri shell');

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-notes-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

async function start(replies: ModelReply[] = []): Promise<Launched> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
  await expect(side()).toBeVisible();
  return mobius;
}
const shell = () => mobius!.shell;
const side = (): Locator => shell().getByRole('complementary', { name: 'Notebooks' });
/** The page as formatted text; `source()` is the Markdown view, the file itself in a text box. */
const text = (): Locator => shell().getByRole('textbox', { name: 'Note text' });
const source = (): Locator => shell().getByRole('textbox', { name: 'Page text' });
/** The note's tools in the one-row bar. */
const tools = (): Locator => barTools(shell());
/** The menu under the app's name, which holds what is done to a whole note. */
const nameMenu = async (item: string, role: 'menuitem' | 'menuitemcheckbox'): Promise<void> => {
  await shell().locator('.one-bar').getByRole('button', { name: /^File: / }).click();
  await shell().locator('.ui-menu').last().getByRole(role, { name: item }).click();
};
const notesMenu = (item: string): Promise<void> => nameMenu(item, 'menuitem');
const viewMenu = async (item: string): Promise<void> => {
  // A choice that is ticked or not is a menuitemcheckbox, as the sort orders and panels are.
  await nameMenu(item, 'menuitemcheckbox');
};
const status = (): Locator => shell().locator('.note-status');
const file = (...parts: string[]) => path.join(userData, 'workspace', 'notes', ...parts);
const onDisk = (...parts: string[]) => fs.readFileSync(file(...parts), 'utf8');
const newNotebook = async (name: string) => {
  await side().getByRole('button', { name: 'New notebook' }).first().click();
  await side().getByRole('textbox', { name: 'Notebook name' }).fill(name);
  await side().getByRole('button', { name: 'Create' }).click();
};
/** Types over the page's title. */
const retitle = async (title: string) => {
  await text().locator('h1').click();
  await shell().keyboard.press('End');
  await shell().keyboard.press('Shift+Home');
  await shell().keyboard.type(title);
};

test('a first notebook and page are real files, and typing is saved as Markdown', async () => {
  await start();
  await expect(side().getByText('No notes yet.')).toBeVisible();
  await newNotebook('Work');
  await expect(text()).toBeFocused();
  await expect(text().locator('h1')).toHaveText('Untitled');
  expect(onDisk('Work', 'Untitled.md')).toBe('# Untitled\n\n');
  await retitle('Launch plan');
  await shell().keyboard.press('End');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('Ship Notes this week.');
  await expect(status()).toHaveText('Saved');
  await expect.poll(() => onDisk('Work', 'Untitled.md')).toBe('# Launch plan\n\nShip Notes this week.\n');
  // The list takes the title from the first heading, and the row says how the page starts; the top strip says Notes,
  // with the notebook beside it.
  await expect(side().getByRole('button', { name: 'Launch plan', exact: true })).toBeVisible();
  await expect(side().getByRole('button', { name: 'Launch plan', exact: true })).toContainText('Ship Notes this week.');
  await expect(shell().locator('.strip-title')).toHaveText('Launch plan');
  await expect(shell().locator('.toolbar-sub')).toContainText('Work');
});

test('pages survive a restart, search finds them, and a deleted page is gone from disk', async () => {
  fs.mkdirSync(file('Home'), { recursive: true });
  fs.writeFileSync(file('Home', 'Groceries.md'), '# Groceries\n- oat milk\n');
  fs.writeFileSync(file('Home', 'Garden.md'), '# Garden\n- tomatoes\n');
  // A page written on Windows: line endings \r\n, and headings with no blank line under them.
  const SUPPLIERS = '# Suppliers\r\n## Veltro\r\n- packs in six weeks\r\n## Axion\r\n- motors\r\n';
  fs.writeFileSync(file('Home', 'Suppliers.md'), SUPPLIERS);
  await start();
  await side().getByRole('button', { name: 'Suppliers', exact: true }).click();
  await expect(text().locator('h2')).toHaveText(['Veltro', 'Axion']);
  await side().getByRole('button', { name: 'Garden', exact: true }).click();
  await expect(text().locator('h1')).toHaveText('Garden');
  await expect(text().locator('li')).toHaveText(['tomatoes']);
  // Coming back to Notes opens the same page again: that does not rewrite it either (checked at the end).
  await goTo(shell(), 'Tasks');
  await goTo(shell(), 'Notes');
  await expect(text().locator('li')).toHaveText(['tomatoes']);
  await side().getByRole('searchbox', { name: 'Search notes' }).fill('oat');
  const results = side().getByRole('region', { name: 'Results' });
  await expect(results.getByRole('list').getByRole('button')).toHaveCount(1);
  await results.getByRole('button', { name: /Groceries/ }).click();
  await expect(text().locator('h1')).toHaveText('Groceries');
  await side().getByRole('searchbox', { name: 'Search notes' }).fill('');
  // Delete is in the row's menu, and goes to the Trash, so it asks nothing more.
  await side().getByRole('button', { name: 'Groceries', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Groceries' }).getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect(side().getByRole('button', { name: 'Groceries', exact: true })).toHaveCount(0);
  expect(fs.existsSync(file('Home', 'Groceries.md'))).toBe(false);
  // Opening a page does not rewrite it: the file stays as it was written.
  expect(onDisk('Home', 'Garden.md')).toBe('# Garden\n- tomatoes\n');
  expect(onDisk('Home', 'Suppliers.md')).toBe(SUPPLIERS);
  await expect(shell().getByRole('region', { name: 'No note open' })).toBeVisible();
});

test('Ctrl+Z takes back what was typed and stops there: never the page as it was before it opened', async () => {
  fs.mkdirSync(file('Home'), { recursive: true });
  fs.writeFileSync(file('Home', 'Groceries.md'), '# Groceries\n- oat milk\n');
  fs.writeFileSync(file('Home', 'Garden.md'), '# Garden\n- tomatoes\n');
  await start();
  await side().getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(text().locator('h1')).toHaveText('Groceries');
  await side().getByRole('button', { name: 'Garden', exact: true }).click();
  await expect(text().locator('h1')).toHaveText('Garden');
  await text().locator('li').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' and basil');
  await expect.poll(() => onDisk('Home', 'Garden.md')).toContain('tomatoes and basil');
  for (let i = 0; i < 8; i++) await shell().keyboard.press('Control+z');
  await expect(text().locator('li')).toHaveText(['tomatoes']);
  await expect(text().locator('h1')).toHaveText('Garden');
  await expect.poll(() => onDisk('Home', 'Garden.md')).not.toContain('basil');
  expect(onDisk('Home', 'Garden.md')).toMatch(/^# Garden\n+- tomatoes\n$/);
  expect(onDisk('Home', 'Groceries.md')).toBe('# Groceries\n- oat milk\n');
});

test('the agent panel sits beside a note, and a change the agent makes shows up in the open page', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n- one\n');
  await start([callsTool('files-edit', { path: 'notes/Work/Plan.md', old: '- one', new: '- one\n- two' }), says(['Added it.'])]);
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(text().locator('li')).toHaveText(['one']);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeVisible();
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('add two');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).toHaveText('Added it.');
  await expect(text().locator('li')).toHaveText(['one', 'two']);
});

test('when Undo takes away the note Mobius made and it is open, the nearest note opens instead', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nThe plan.\n');
  await start([callsTool('files-write', { path: 'notes/Work/Brief.md', content: '# Brief\n\nFrom Mobius.\n' }), says(['I wrote a brief.'])]);
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('Write a brief');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await expect(log.locator('.msg.assistant').last()).toHaveText('I wrote a brief.');
  await side().getByRole('button', { name: 'Brief', exact: true }).click();
  await expect(text()).toContainText('From Mobius.');
  await log.getByRole('button', { name: /^Undo: / }).click();
  await expect.poll(() => fs.existsSync(file('Work', 'Brief.md'))).toBe(false);
  // The note that is left in its notebook opens, the list stays, and nothing says a page is missing.
  await expect(text()).toContainText('The plan.');
  await expect(side()).toBeVisible();
  await expect(side().getByRole('button', { name: 'Brief', exact: true })).toHaveCount(0);
  await expect(shell().getByText(/not there/)).toHaveCount(0);
});

test("a step's Undo of Mobius's change to the open note takes its review away with it", async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nOne thing.\n');
  await start([callsTool('files-edit', { path: 'notes/Work/Plan.md', old: 'One thing.', new: 'One better thing.' }), says(['Added it.'])]);
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(text()).toContainText('One thing.');
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('add another');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await expect(log.locator('.msg.assistant').last()).toHaveText('Added it.');
  const added = shell().getByRole('button', { name: 'Keep this change' });
  await expect(added).toBeVisible();
  await log.getByRole('button', { name: /^Undo: / }).click();
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nOne thing.\n');
  await expect(text()).not.toContainText('better');
  await expect(added).toHaveCount(0);
  await expect(side().getByRole('button', { name: /^From Mobius/ })).toHaveCount(0);
  // What is typed next is the person's own.
  await text().locator('p', { hasText: 'One thing.' }).click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Mine.');
  // Seen to fail about once in 100 runs, the last letters missing: say then what the page itself shows.
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nOne thing. Mine.\n').catch(async (e: unknown) => {
    console.log(`[notes] on screen: ${JSON.stringify(await text().innerText())}; asks: ${await shell().locator('.note-conflict').count()}; page: ${JSON.stringify(await shell().locator('.note-editor').innerText())}`);
    throw e;
  });
  await expect(added).toHaveCount(0);
});

test('what Mobius wrote can be edited before it is kept, and Discard leaves what you typed elsewhere', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nOne thing.\n\nThe end.\n');
  await start([callsTool('files-edit', { path: 'notes/Work/Plan.md', old: 'One thing.', new: 'One better thing.' }), says(['Added it.']), callsTool('files-edit', { path: 'notes/Work/Plan.md', old: 'The end.', new: 'The very end.' }), says(['Changed the end.'])]);
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(text()).toContainText('One thing.');
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  const added = text().locator('.doc-change-new');
  const bar = shell().getByRole('group', { name: 'A change Mobius made' });
  await composer.fill('better');
  await composer.press('Enter');
  // Edit puts the caret at the end of what it wrote; the edge stays round it, and Keep keeps your version.
  await bar.getByRole('button', { name: 'Edit this change' }).click();
  await shell().keyboard.type(' And mine.');
  await expect(added).toHaveText('One better thing. And mine.');
  await bar.getByRole('button', { name: 'Keep this change' }).click();
  await expect(added).toHaveCount(0);
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nOne better thing. And mine.\n\nThe end.\n');

  await composer.fill('the end');
  await composer.press('Enter');
  await expect(added).toHaveText('The very end.');
  await bar.getByRole('button', { name: 'Edit this change' }).click();
  await shell().keyboard.type(' Really.');
  await text().locator('p', { hasText: 'And mine.' }).click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Too.');
  await expect(added).toHaveText('The very end. Really.');
  await expect(added).toHaveCount(1);
  await bar.getByRole('button', { name: 'Discard this change' }).click();
  await expect(added).toHaveCount(0);
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nOne better thing. And mine. Too.\n\nThe end.\n');
});

test('typing on through a slow look at the page on disk keeps saving, and asks nothing', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nOne thing.\n');
  await start([]);
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await text().locator('p', { hasText: 'One thing.' }).click();
  await shell().keyboard.press('End');
  // Each save has the page looked at again. The first look's answer waits here until told to come.
  await shell().evaluate(() => {
    const notes = window.mobius.notes!;
    const read = notes.read.bind(notes);
    notes.read = async (path) => {
      notes.read = read;
      const got = await read(path);
      document.body.dataset.look = 'read';
      await new Promise((go) => document.body.addEventListener('look-answers', go, { once: true }));
      document.body.dataset.look = 'answered';
      return got;
    };
  });
  await shell().keyboard.type(' Mine.');
  await expect(shell().locator('body[data-look="read"]')).toBeAttached();
  await shell().keyboard.type(' More.');
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nOne thing. Mine. More.\n');
  // The old answer comes with keys typed and not yet saved. The question would show only until their save.
  await shell().evaluate(() => {
    new MutationObserver(() => { if (document.querySelector('.note-conflict')) document.body.dataset.asked = 'yes'; }).observe(document.body, { childList: true, subtree: true });
  });
  await shell().keyboard.type(' Last.');
  await shell().evaluate(() => { document.body.dispatchEvent(new Event('look-answers')); });
  await expect(shell().locator('body[data-look="answered"]')).toBeAttached();
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nOne thing. Mine. More. Last.\n');
  await expect(shell().locator('body[data-asked]')).toHaveCount(0);
});

test("a step's Undo after the person has typed in its note says why it cannot put it back", async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nOne thing.\n');
  await start([
    callsTool('files-edit', { path: 'notes/Work/Plan.md', old: 'One thing.', new: 'One better thing.' }),
    callsTool('files-edit', { path: 'notes/Work/Plan.md', old: 'One better thing.', new: 'One better thing.\n\nTwo things.' }),
    says(['Changed it.']),
  ]);
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('make it better');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await expect(log.locator('.msg.assistant').last()).toHaveText('Changed it.');
  await text().locator('h1').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' mine');
  await expect.poll(() => onDisk('Work', 'Plan.md')).toContain('# Plan mine');
  // Each step says so before it is pressed, and again when it is, the later one first, then the earlier one.
  await expect(log.getByRole('button', { name: /^Undo: / })).toHaveCount(2);
  for (const undo of await log.getByRole('button', { name: /^Undo: / }).all()) {
    await expect(undo).toHaveAttribute('aria-disabled', 'true');
    await expect(undo).toHaveAttribute('title', /changed again/);
  }
  for (const nth of [1, 0]) {
    // Pressed anyway (Playwright waits on an aria-disabled button), it says why.
    await log.getByRole('button', { name: /^Undo: / }).nth(nth).click({ force: true });
    await expect(log.getByRole('alert').nth(nth === 1 ? 0 : 1)).toContainText('changed again');
    await expect(log.getByRole('alert').nth(nth === 1 ? 0 : 1)).toBeInViewport();
  }
  expect(onDisk('Work', 'Plan.md')).toContain('Two things.');
});

test('Esc hides the toolbar over chosen words and leaves the words chosen', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nOne thing to do.\n');
  await start();
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await text().getByText('One thing to do.').dblclick({ position: { x: 5, y: 8 } });
  const bar = shell().getByRole('toolbar', { name: 'Selected text' });
  await expect(bar).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  await expect(text()).toBeFocused();
  expect(await shell().evaluate(() => window.getSelection()?.toString() ?? '')).not.toBe('');
});

test('a note written in another app keeps its front matter, footnotes, HTML and links when it is edited here', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  const before = '---\ntitle: Plan\ntags: [launch]\n---\n\n# Plan\n\nBody text.[^1] See [the brief](<Launch brief.md>).\n\n<details>\n<summary>More</summary>\n\nHidden\n\n</details>\n\nPress <kbd>Ctrl</kbd> to start.\n\n[^1]: The source.\n';
  fs.writeFileSync(file('Work', 'Plan.md'), before);
  await start();
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(text().locator('p', { hasText: 'Body text.' })).toBeVisible();
  // The list shows how the note starts, not its front matter.
  await expect(side().getByRole('button', { name: 'Plan', exact: true })).not.toContainText('title:');
  await text().locator('p', { hasText: 'Press' }).click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Then go.');
  await expect(status()).toHaveText('Saved');
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe(before.replace('to start.', 'to start. Then go.'));
});

test('a change Mobius makes to the open page is marked as it lands, and its Keep comes when the turn ends', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nOne thing.\n');
  // The answer comes slowly, so the turn is still running when the page has changed.
  await start([callsTool('files-edit', { path: 'notes/Work/Plan.md', old: 'One thing.', new: 'One thing.\n\nAnother thing.' }), says(['Added ', 'it.'], 3000)]);
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(text()).toContainText('One thing.');
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('add another');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  const added = shell().getByRole('group', { name: 'Words Mobius added' });
  await expect(added).toBeVisible();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).not.toHaveText('Added it.');
  await expect(added.getByRole('button', { name: 'Keep this change' })).toHaveCount(0);
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).toHaveText('Added it.', { timeout: 15_000 });
  await expect(shell().getByRole('group', { name: 'Words Mobius added' }).getByRole('button', { name: 'Keep this change' })).toBeVisible();
});

test('if the agent changes the page while the person is typing, in the same words, nothing is lost and the person chooses', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Trip plan\n');
  fs.writeFileSync(file('Work', 'Other.md'), '# Other\n');
  await start();
  await side().getByRole('button', { name: 'Trip plan', exact: true }).click();
  await expect(text().locator('h1')).toHaveText('Trip plan');
  // The window has not saved yet when the change lands: simulate by holding the save back.
  await shell().evaluate(() => {
    const notes = window.mobius.notes!;
    const real = notes.save;
    (window as unknown as { releaseSave: () => void }).releaseSave = () => { notes.save = real; };
    notes.save = () => new Promise(() => {});
  });
  await text().locator('h1').click();
  await shell().keyboard.press('End');
  await shell().keyboard.press('Control+ArrowLeft');
  await shell().keyboard.type('mine ');
  fs.writeFileSync(file('Work', 'Plan.md'), '# Journey\nfrom the agent\n');
  await mobius!.shell.evaluate(() => (window as unknown as { releaseSave: () => void }).releaseSave());
  // The disk change comes from outside Mobius here, so ask the editor to save; the stale save is refused.
  await shell().keyboard.press('End');
  await shell().keyboard.type('!');
  await expect(shell().getByRole('alert')).toContainText('This note was changed somewhere else');
  await expect(text().locator('h1')).toHaveText('Trip mine plan!');
  expect(onDisk('Work', 'Plan.md')).toBe('# Journey\nfrom the agent\n');
  // Another page waits until the person has chosen: leaving now would drop what they typed.
  await side().getByRole('button', { name: 'Other', exact: true }).click();
  await expect(status()).toHaveText('Choose Keep mine or Use that version first.');
  await expect(text().locator('h1')).toHaveText('Trip mine plan!');
  await shell().getByRole('button', { name: 'Keep mine' }).click();
  // Once saved, the status line says so again, not the earlier message.
  await expect(status()).toHaveText('Saved');
  expect(onDisk('Work', 'Plan.md')).toBe('# Trip mine plan!\n');
});

test('a note written again elsewhere with the same words asks nothing, and what you type is saved', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nOne thing.\n');
  await start();
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(text()).toContainText('One thing.');
  await text().locator('p', { hasText: 'One thing.' }).click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Min');
  // A backup or a sync program puts the same file down again while you type: a new date, the same words.
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nOne thing.\n');
  await shell().keyboard.type('e.');
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nOne thing. Mine.\n');
  await expect(shell().locator('.note-conflict')).toHaveCount(0);
});

test('the bar makes a checklist you tick, and clips a web page where the cursor is', async () => {
  await start();
  await newNotebook('Trip');
  await retitle('Offsite');
  await shell().keyboard.press('End');
  await shell().keyboard.press('Enter');
  await tools().getByRole('button', { name: 'Checklist' }).click();
  await shell().keyboard.type('Book flights');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('Pack');
  await expect.poll(() => onDisk('Trip', 'Untitled.md')).toBe('# Offsite\n\n- [ ] Book flights\n- [ ] Pack\n');
  // Ticking a box is saved as [x], and the item shows as done.
  await text().getByRole('checkbox', { name: 'Task item checkbox for Book flights' }).check();
  await expect.poll(() => onDisk('Trip', 'Untitled.md')).toBe('# Offsite\n\n- [x] Book flights\n- [ ] Pack\n');
  // Out of the list (Enter on an empty item), then a clipped page goes in where the cursor is.
  await text().getByText('Pack', { exact: true }).click();
  await shell().keyboard.press('End');
  await shell().keyboard.press('Enter');
  await shell().keyboard.press('Enter');
  await runTool(shell(), 'Clip a web page…');
  await shell().getByRole('textbox', { name: 'Address to clip' }).fill(`${fixture.origin}/casa-amora`);
  await shell().getByRole('button', { name: 'Clip', exact: true }).click();
  await expect(text().locator('blockquote')).toContainText('Nine rooms in Príncipe Real.');
  await expect(text().getByRole('link', { name: 'Casa Amora' })).toBeVisible();
  await expect(status()).toHaveText('Saved');
  await expect.poll(() => onDisk('Trip', 'Untitled.md')).toMatch(/- \[ \] Pack\n\n> Nine rooms in Príncipe Real\.\n>\n> Breakfast included\.\n\n— \[Casa Amora\]\(/);
});

test('Style sets the paragraph style, and undo takes it back', async () => {
  await start();
  await newNotebook('Ideas');
  await retitle('Garden');
  await shell().keyboard.press('End');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('Beds');
  await runTool(shell(), /^Heading$/);
  await expect(text().getByRole('heading', { name: 'Beds', level: 2 })).toBeVisible();
  await expect.poll(() => onDisk('Ideas', 'Untitled.md')).toBe('# Garden\n\n## Beds\n');
  // Undo is the bar's own, pinned at the start of the tools.
  await shell().getByRole('group', { name: 'History' }).getByRole('button', { name: 'Undo' }).click();
  await expect(text().getByRole('heading', { level: 2 })).toHaveCount(0);
  await expect.poll(() => onDisk('Ideas', 'Untitled.md')).not.toContain('## ');
});

test('/ on an empty line opens the insert menu, and words can be highlighted and underlined', async () => {
  await start();
  await newNotebook('Ideas');
  await retitle('Trip');
  await shell().keyboard.press('End');
  await shell().keyboard.press('Enter');
  // / on an empty line: a menu of what the line can become; a checklist is chosen.
  await shell().keyboard.type('/');
  const insert = shell().getByRole('menu', { name: 'Insert' });
  await insert.getByRole('menuitem', { name: 'Checklist', exact: true }).click();
  await shell().keyboard.type('Passports');
  await expect.poll(() => onDisk('Ideas', 'Untitled.md')).toBe('# Trip\n\n- [ ] Passports\n');
  // Closed without a choice, the / stays as typed.
  await shell().keyboard.press('Enter');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('/');
  await expect(insert).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(insert).toBeHidden();
  await shell().keyboard.type('r/travel');
  await expect.poll(() => onDisk('Ideas', 'Untitled.md')).toContain('\n/r/travel\n');
  // A divider from the menu.
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('/');
  await insert.getByRole('menuitem', { name: 'Divider', exact: true }).click();
  await expect(text().locator('hr')).toHaveCount(1);
  // Highlight and underline on chosen words, kept as ==words== and ++words++.
  await shell().keyboard.type('Book early');
  await shell().keyboard.press('Shift+Home');
  const marks = shell().getByRole('toolbar', { name: 'Selected text' });
  await marks.getByRole('button', { name: 'Highlight' }).click();
  await expect(marks.getByRole('button', { name: 'Highlight' })).toHaveAttribute('aria-pressed', 'true');
  await expect(text().locator('mark')).toHaveText('Book early');
  await marks.getByRole('button', { name: 'Underline' }).click();
  await expect.poll(() => onDisk('Ideas', 'Untitled.md')).toMatch(/(==\+\+Book early\+\+==|\+\+==Book early==\+\+)\n$/);
  if (process.env.MOBIUS_SCREENS) {
    // Off the chosen words first (the editor reads the moved caret a moment after the key).
    await shell().keyboard.press('ArrowRight');
    await shell().waitForTimeout(150);
    await shell().keyboard.press('Enter');
    await shell().keyboard.type('/');
    await expect(insert).toBeVisible();
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'notes-slash.png') });
    await shell().keyboard.press('Escape');
  }
});

test('typing "[ ] " at the start of a bullet makes that bullet a checklist item, as in other notes apps', async () => {
  await start();
  await newNotebook('Home');
  await retitle('Shop');
  await shell().keyboard.press('End');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('- Milk');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('[ ] Call the bakery');
  await expect(text().getByRole('checkbox', { name: 'Task item checkbox for Call the bakery' })).toBeVisible();
  // The bullet before it stays a bullet.
  await expect.poll(() => onDisk('Home', 'Untitled.md')).toBe('# Shop\n\n- Milk\n\n- [ ] Call the bakery\n');
  // Ctrl+N, from the page, starts another one (it presses New note in the Notebooks panel).
  await shell().keyboard.press('Control+n');
  await expect(text().locator('h1')).toHaveText('Untitled');
  await expect(side().getByRole('button', { name: /^Shop/ })).toBeVisible();
});

test('#tags in pages show under Tags, and a tag lists the pages that carry it', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.mkdirSync(file('Home'), { recursive: true });
  fs.writeFileSync(file('Work', 'Packs.md'), '# Packs\n\nVeltro holds the price until Friday. #supplier #kestrel/p2\n');
  fs.writeFileSync(file('Work', 'Motors.md'), '# Motors\n\nAxion quote #Supplier\n');
  fs.writeFileSync(file('Home', 'Garden.md'), '# Garden\n\nTomatoes, not a #2 tag.\n');
  await start();
  const tags = side().getByRole('region', { name: 'Tags' });
  // The section's rows (not its fold button); a tag written in two cases is one tag, with its first spelling.
  await expect(tags.getByRole('list').getByRole('button')).toHaveText(['#kestrel/p21', /^#supplier2$/i]);
  // Each row says how its page starts.
  await expect(side().getByRole('button', { name: 'Packs', exact: true })).toContainText('Veltro holds the price');
  await tags.getByRole('button', { name: /^#supplier/i }).click();
  const tagged = side().getByRole('region', { name: /^#supplier$/i });
  // One row per page (each row also has its pin and delete buttons).
  await expect(tagged.getByRole('listitem')).toHaveCount(2);
  await tagged.getByRole('button', { name: 'Packs', exact: true }).click();
  // The tags are marked in the page, and listed under its title.
  await expect(text().locator('.note-tag')).toHaveText(['#supplier', '#kestrel/p2']);
  await shell().locator('.note-meta').getByRole('button', { name: '#kestrel/p2' }).click();
  await expect(side().getByRole('region', { name: '#kestrel/p2' }).getByRole('listitem')).toHaveCount(1);
  await side().getByRole('button', { name: 'Show every note' }).click();
  await expect(side().getByRole('region', { name: 'Work' })).toBeVisible();
});

test('smart folders: a search or a tag saved as a smart folder lists what fits, by its words and tags, and is deleted without its notes', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.mkdirSync(file('Home'), { recursive: true });
  fs.writeFileSync(file('Work', 'Packs.md'), '# Packs\n\nVeltro holds the price until Friday. #supplier\n');
  fs.writeFileSync(file('Work', 'Motors.md'), '# Motors\n\nAxion quote, price on request #Supplier\n');
  fs.writeFileSync(file('Home', 'Garden.md'), '# Garden\n\nSeed price list\n');
  await start();
  // A tag saved as a smart folder.
  await side().getByRole('region', { name: 'Tags' }).getByRole('button', { name: /^#supplier/i }).click();
  await side().getByRole('button', { name: 'Save as smart folder' }).click();
  const named = side().getByRole('textbox', { name: 'Smart folder name' });
  await expect(named).toHaveValue('#supplier');
  await named.fill('Suppliers');
  await named.press('Enter');
  const open = side().getByRole('region', { name: 'Suppliers' });
  await expect(open.getByText('#supplier', { exact: true })).toBeVisible();
  await expect(open.getByRole('button', { name: /^(Packs|Motors)$/ })).toHaveCount(2);
  await side().getByRole('button', { name: 'Show every note' }).click();

  // A search with a tag in it: only the notes with the word and the tag.
  await side().getByRole('searchbox', { name: 'Search notes' }).fill('price #supplier');
  await side().getByRole('region', { name: 'Results' }).getByRole('button', { name: 'Save as smart folder' }).click();
  await named.fill('Prices from suppliers');
  await named.press('Enter');
  const prices = side().getByRole('region', { name: 'Prices from suppliers' });
  await expect(prices.getByText('“price” · #supplier')).toBeVisible();
  await expect(prices.getByRole('button', { name: /^(Packs|Motors|Garden)$/ })).toHaveText([/Packs|Motors/, /Packs|Motors/]);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'notes-smart-folder.png') }); }
  await side().getByRole('button', { name: 'Show every note' }).click();

  // Both are listed under Smart folders, kept between openings of the app.
  const folders = side().getByRole('region', { name: 'Smart folders' });
  await expect(folders.getByRole('list').getByRole('button')).toHaveText([/^Prices from suppliers/, /^Suppliers.*2$/]);
  await folders.getByRole('button', { name: /^Suppliers/ }).click();
  await side().getByRole('button', { name: 'Delete smart folder Suppliers' }).click();
  await expect(folders.getByRole('list').getByRole('button')).toHaveText([/^Prices from suppliers/]);
  expect(fs.existsSync(file('Work', 'Packs.md'))).toBe(true);
});

test('the Markdown view shows the file as it is kept, and typing there is saved', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\n- [ ] Call Sam\n');
  await start();
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(text().getByRole('checkbox', { name: 'Task item checkbox for Call Sam' })).not.toBeChecked();
  await notesMenu('Show Markdown');
  await expect(source()).toHaveValue('# Plan\n\n- [ ] Call Sam\n');
  await source().press('Control+End');
  await source().pressSequentially('- [x] Book the sled\n');
  await expect(status()).toHaveText('Saved');
  expect(onDisk('Work', 'Plan.md')).toBe('# Plan\n\n- [ ] Call Sam\n- [x] Book the sled\n');
  // Back to the formatted page, which shows what was typed; the choice is kept for the next page.
  await shell().locator('.one-bar').getByRole('button', { name: 'Markdown', exact: true }).click();
  await expect(text().getByRole('checkbox', { name: 'Task item checkbox for Book the sled' })).toBeChecked();
});

test('a pinned page is listed first, under Pinned, as well as in its notebook', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Packs.md'), '# Packs\n');
  fs.writeFileSync(file('Work', 'Motors.md'), '# Motors\n');
  await start();
  await expect(side().getByRole('region', { name: 'Pinned' })).toHaveCount(0);
  await side().getByRole('button', { name: 'Pin Motors' }).click();
  const pinned = side().getByRole('region', { name: 'Pinned' });
  await expect(pinned.getByRole('button', { name: 'Motors', exact: true })).toBeVisible();
  await expect(side().getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Motors', exact: true })).toBeVisible();
  await pinned.getByRole('button', { name: 'Unpin Motors' }).click();
  await expect(side().getByRole('region', { name: 'Pinned' })).toHaveCount(0);
});

test('a section folds under its heading and stays folded when the note is opened again; the file keeps every line', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  const md = '# Trip\n\n## Pack\n\nPassports\n\n## Book\n\nHotel\n';
  fs.writeFileSync(file('Work', 'Trip.md'), md);
  fs.writeFileSync(file('Work', 'Other.md'), '# Other\n');
  await start();
  await side().getByRole('button', { name: 'Trip', exact: true }).click();
  await text().getByRole('heading', { name: 'Pack' }).hover();
  await text().getByRole('button', { name: 'Fold Pack' }).click();
  await expect(text().getByText('Passports')).toBeHidden();
  await expect(text().getByText('Hotel')).toBeVisible();
  if (process.env.MOBIUS_SCREENS) {
    await shell().waitForTimeout(300);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'notes-fold.png') });
  }
  // Another note and back: still folded. Nothing changed in the file.
  await side().getByRole('button', { name: 'Other', exact: true }).click();
  await expect(text().locator('h1')).toHaveText('Other');
  await side().getByRole('button', { name: 'Trip', exact: true }).click();
  await expect(text().getByRole('button', { name: 'Unfold Pack' })).toBeVisible();
  await expect(text().getByText('Passports')).toBeHidden();
  expect(onDisk('Work', 'Trip.md')).toBe(md);
  await text().getByRole('button', { name: 'Unfold Pack' }).click();
  await expect(text().getByText('Passports')).toBeVisible();
});

test('View attachments shows every note’s pictures and files, and choosing one opens its note', async () => {
  fs.mkdirSync(file('Work', 'Battery files'), { recursive: true });
  fs.writeFileSync(file('Work', 'Battery files', 'cell.png'), DOT);
  fs.writeFileSync(file('Work', 'Battery files', 'spec.pdf'), 'pdf');
  fs.writeFileSync(file('Work', 'Battery.md'), '# Battery\n\n![cell](Battery%20files/cell.png)\n\n[spec.pdf](Battery%20files/spec.pdf)\n');
  fs.writeFileSync(file('Work', 'Plain.md'), '# Plain\n\nNo files, a [link](https://example.com).\n');
  await start();
  await side().getByRole('button', { name: 'Plain', exact: true }).click();
  await notesMenu('View attachments…');
  const sheet = shell().getByRole('dialog', { name: 'Attachments' });
  await expect(sheet).toContainText('1 picture and 1 file in your notes.');
  await expect(sheet.getByRole('list', { name: 'Pictures' }).locator('img')).toHaveCount(1);
  if (process.env.MOBIUS_SCREENS) {
    await shell().waitForTimeout(300);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'notes-attachments.png') });
  }
  await sheet.getByRole('list', { name: 'Files' }).getByRole('button', { name: /spec\.pdf/ }).click();
  await expect(sheet).toBeHidden();
  await expect(text().locator('h1')).toHaveText('Battery');
});

test('a note locked with a password is sealed on disk, opens with its password, and its lock can be taken off', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Diary.md'), '# Diary\n\nThe safe code is 4471.\n');
  await start();
  await side().getByRole('button', { name: 'Diary', exact: true }).click();
  await notesMenu('Lock note…');
  const sheet = shell().getByRole('dialog', { name: 'Lock this note' });
  await sheet.getByRole('textbox', { name: 'Password', exact: true }).fill('tulip-7');
  await sheet.getByRole('textbox', { name: 'Password again' }).fill('tulip-7');
  await sheet.getByRole('button', { name: 'Lock note' }).click();
  await expect(sheet).toBeHidden();
  await expect.poll(() => onDisk('Work', 'Diary.md')).toContain('<!-- mobius-locked: ');
  expect(onDisk('Work', 'Diary.md')).not.toContain('4471');
  expect(onDisk('Work', 'Diary.md').startsWith('# Diary\n')).toBe(true);
  // Still open to read and write; what is typed is written sealed.
  await text().getByText('The safe code is 4471.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Spare key under the pot.');
  await expect(status()).toHaveText('Saved');
  expect(onDisk('Work', 'Diary.md')).not.toContain('Spare key');
  await expect(side().getByRole('button', { name: 'Diary', exact: true })).toContainText('Locked');
  // Lock now: the note shows its lock until its password is given.
  await notesMenu('Lock now');
  const locked = shell().getByRole('form', { name: 'Locked note' });
  await expect(locked).toBeVisible();
  await expect(shell().getByText('Spare key')).toHaveCount(0);
  if (process.env.MOBIUS_SCREENS) {
    await shell().waitForTimeout(300);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'notes-locked.png') });
  }
  await locked.getByRole('textbox', { name: 'Password' }).fill('wrong');
  await locked.getByRole('button', { name: 'Open note' }).click();
  await expect(locked).toContainText("That password isn't right.");
  await locked.getByRole('textbox', { name: 'Password' }).fill('tulip-7');
  await locked.getByRole('button', { name: 'Open note' }).click();
  await expect(text()).toContainText('The safe code is 4471. Spare key under the pot.');
  // Remove lock: written in the open again.
  await notesMenu('Remove lock');
  await expect.poll(() => onDisk('Work', 'Diary.md')).toBe('# Diary\n\nThe safe code is 4471. Spare key under the pot.\n');
});

test('Duplicate makes a copy of a note beside it, titled as a copy, from the list or the Notes menu', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\n- [ ] Call Sam\n');
  await start();
  await side().getByRole('button', { name: 'Plan', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Plan' }).getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(text().locator('h1')).toHaveText('Plan copy');
  await expect.poll(() => fs.readdirSync(file('Work')).sort()).toEqual(['Plan copy.md', 'Plan.md']);
  expect(onDisk('Work', 'Plan copy.md')).toBe('# Plan copy\n\n- [ ] Call Sam\n');
  expect(onDisk('Work', 'Plan.md')).toBe('# Plan\n\n- [ ] Call Sam\n');
  // Again from the open copy, by the Notes menu: the next one is numbered.
  await notesMenu('Duplicate');
  await expect(text().locator('h1')).toHaveText('Plan copy 2');
  await expect.poll(() => fs.readdirSync(file('Work')).length).toBe(3);
});

test('History shows what the page was, compared with now, and Restore puts it back (and Undo undoes that)', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nCall Sam.\n');
  await start();
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await text().getByText('Call Sam.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Book the sled.');
  await expect(status()).toHaveText('Saved');
  expect(onDisk('Work', 'Plan.md')).toBe('# Plan\n\nCall Sam. Book the sled.\n');
  await notesMenu('Version history…');
  // The note itself first, slid back: the words that came in are marked. Then every version, compared, in the list.
  const bar = shell().getByRole('group', { name: 'Back through time' });
  await expect(shell().getByRole('document', { name: 'The note as it was' }).locator('.past-new')).toHaveText(' Book the sled.');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'notes-time.png') });
  await bar.getByRole('button', { name: 'List' }).click();
  const history = shell().getByRole('region', { name: 'History' });
  await expect(history.getByRole('navigation', { name: 'Versions' }).getByRole('button')).toHaveCount(1);
  await expect(history.getByRole('list', { name: 'What restoring changes' })).toContainText('Call Sam.');
  await history.getByRole('button', { name: 'Whole page' }).click();
  await expect(history.getByLabel('That version')).toHaveText('# Plan\n\nCall Sam.\n');
  await history.getByRole('button', { name: 'Restore this version' }).click();
  await expect(history).toHaveCount(0);
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nCall Sam.\n');
  await shell().getByRole('status').filter({ hasText: 'Restored the version from' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nCall Sam. Book the sled.\n');

  // From the slider, straight after going back, Ctrl+Z brings the newer words back too.
  await notesMenu('Version history…');
  await expect(bar.getByRole('slider', { name: 'Moment' })).toBeFocused();
  await shell().keyboard.press('Home');
  await bar.getByRole('button', { name: 'Go back to here' }).click();
  await expect(text()).toBeFocused();
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nCall Sam.\n');
  await shell().keyboard.press('Control+z');
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nCall Sam. Book the sled.\n');
});

// A four-pixel PNG.
const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAEAgMAAADUn3btAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAJUExURX+z5m+PTv///yURNH0AAAABYktHRAJmC3xkAAAAB3RJTUUH6gsICzIQNf0gTgAAABBJREFUCNdjYGBgYAhlCAUAAVwAq6n8OZAAAAAASUVORK5CYII=', 'base64');

test('a picture added to a page is kept beside it, linked in its Markdown, and shown in the page', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Battery.md'), '# Battery\n\nThe cell:\n');
  fs.writeFileSync(file('Work', 'Missing.md'), '# Missing\n\n![gone](Missing%20files/gone.png)\n');
  await start();
  await side().getByRole('button', { name: 'Battery', exact: true }).click();
  await text().getByText('The cell:').click();
  await shell().keyboard.press('End');
  await shell().getByLabel('Choose files to add').setInputFiles({ name: 'cell photo.png', mimeType: 'image/png', buffer: DOT });
  await expect.poll(() => onDisk('Work', 'Battery.md')).toBe('# Battery\n\nThe cell:\n\n![cell photo.png](Battery%20files/cell%20photo.png)\n');
  expect(fs.readFileSync(file('Work', 'Battery files', 'cell photo.png'))).toEqual(DOT);
  await expect(text().locator('img')).toHaveJSProperty('naturalWidth', 4);
  // A page whose picture is not there says so, rather than showing a broken image.
  await side().getByRole('button', { name: 'Missing', exact: true }).click();
  await expect(text().locator('figure[data-missing="true"]')).toBeVisible();
  // Deleting the page takes its files with it (into the Trash).
  await side().getByRole('button', { name: 'Battery', exact: true }).click();
  await side().getByRole('button', { name: 'Battery', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Battery' }).getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect.poll(() => fs.existsSync(file('Work', 'Battery files'))).toBe(false);
});

test('a notebook is renamed and a note moved with links following them, and a deleted note comes back from the Trash', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.mkdirSync(file('Home'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nShopping: [the list](../Home/Groceries.md)\n');
  fs.writeFileSync(file('Home', 'Groceries.md'), '# Groceries\n\n- [ ] Oats\n');
  await start();
  // Rename, from the notebook's own menu: the name is typed in place, and the link to its page follows it.
  await side().getByRole('button', { name: 'Notebook options for Home' }).click();
  await shell().getByRole('menu', { name: 'Home' }).getByRole('menuitem', { name: 'Rename', exact: true }).click();
  await side().getByRole('textbox', { name: 'New name for Home' }).fill('Kitchen');
  await side().getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(side().getByRole('region', { name: 'Kitchen' })).toBeVisible();
  await expect.poll(() => fs.existsSync(file('Kitchen', 'Groceries.md'))).toBe(true);
  expect(fs.existsSync(file('Home'))).toBe(false);
  expect(onDisk('Work', 'Plan.md')).toBe('# Plan\n\nShopping: [the list](../Kitchen/Groceries.md)\n');
  // Move to another notebook, from the note's menu: the open note stays open where it now is.
  await side().getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect(text().locator('h1')).toHaveText('Groceries');
  await side().getByRole('button', { name: 'Groceries', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Groceries' }).getByRole('menuitem', { name: 'Move to Work' }).click();
  await expect.poll(() => fs.existsSync(file('Work', 'Groceries.md'))).toBe(true);
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nShopping: [the list](Groceries.md)\n');
  await expect(side().getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Groceries', exact: true })).toBeVisible();
  await expect(text().locator('h1')).toHaveText('Groceries');
  // Delete goes to the Trash, and Put back brings the note back where it was, open.
  await side().getByRole('button', { name: 'Groceries', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Groceries' }).getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect.poll(() => fs.existsSync(file('Work', 'Groceries.md'))).toBe(false);
  await expect(shell().getByRole('region', { name: 'No note open' })).toBeVisible();
  await expect(shell().getByRole('status').filter({ hasText: 'Moved “Groceries” to the Trash' })).toBeVisible();
  const trash = side().getByRole('region', { name: 'Trash' });
  await trash.getByRole('button', { name: 'Trash', exact: true }).click();
  await expect(trash.getByRole('button', { name: 'Trash', exact: true })).toHaveAttribute('aria-expanded', 'true');
  // The Trash folds itself: its rows show once its button says it is open (it was folded a second time, out of step).
  const groceries = trash.getByRole('button', { name: 'Groceries', exact: true });
  await expect(groceries).toBeVisible();
  await expect(groceries).toHaveAccessibleDescription(/^From Work · \d+ days left$/);
  await trash.getByRole('button', { name: 'Groceries', exact: true }).click();
  await shell().getByRole('menu', { name: 'Groceries' }).getByRole('menuitem', { name: 'Put back' }).click();
  await expect.poll(() => fs.existsSync(file('Work', 'Groceries.md'))).toBe(true);
  expect(onDisk('Work', 'Groceries.md')).toBe('# Groceries\n\n- [ ] Oats\n');
  await expect(text().locator('h1')).toHaveText('Groceries');
  await expect(trash).toHaveCount(0);
  // A whole notebook goes to the Trash too, and Empty Trash ends it for good.
  await side().getByRole('button', { name: 'Notebook options for Kitchen' }).click();
  await shell().getByRole('menu', { name: 'Kitchen' }).getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect(side().getByRole('region', { name: 'Kitchen' })).toHaveCount(0);
  // The Undo pill brings it straight back; then it goes again.
  await shell().getByRole('status').filter({ hasText: 'Moved “Kitchen” to the Trash' }).getByRole('button', { name: 'Undo' }).click();
  await expect(side().getByRole('region', { name: 'Kitchen' })).toBeVisible();
  await side().getByRole('button', { name: 'Notebook options for Kitchen' }).click();
  await shell().getByRole('menu', { name: 'Kitchen' }).getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect(side().getByRole('region', { name: 'Kitchen' })).toHaveCount(0);
  await side().getByRole('region', { name: 'Trash' }).getByRole('button', { name: 'Empty Trash' }).click();
  await side().getByRole('button', { name: 'Confirm empty Trash' }).click();
  await expect(side().getByRole('region', { name: 'Trash' })).toHaveCount(0);
  expect(fs.existsSync(file('.deleted'))).toBe(false);
});

test('Ctrl+O opens the launcher narrowed to Notes: recent notes, a note by its title, and New note when none has it', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.mkdirSync(file('Home'), { recursive: true });
  fs.writeFileSync(file('Work', 'Launch brief.md'), '# Launch brief\n\nShip on Friday.\n');
  fs.writeFileSync(file('Home', 'Groceries.md'), '# Groceries\n\n- [ ] Oats\n');
  await start();
  await shell().keyboard.press('Control+o');
  const box = shell().getByRole('combobox', { name: 'Search in Notes' });
  await expect(box).toBeFocused();
  const results = shell().getByRole('listbox', { name: 'Results' });
  // With nothing typed, the notes edited last.
  await expect(results.getByRole('option', { name: /Launch brief/ })).toBeVisible();
  await expect(results.getByRole('option', { name: /Groceries/ })).toBeVisible();
  await box.fill('launch');
  await expect(results.getByRole('option', { name: /Launch brief/ }).first()).toBeVisible();
  await shell().keyboard.press('Enter');
  await expect(text().locator('h1')).toHaveText('Launch brief');
  // A title no note has: the first row makes it, in the notebook that is open.
  await shell().keyboard.press('Control+o');
  await box.fill('Standup');
  await expect(results.getByRole('option').first()).toHaveAccessibleName(/New note “Standup”/);
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.existsSync(file('Work', 'Standup.md'))).toBe(true);
  await expect(text().locator('h1')).toHaveText('Standup');
  // Backspace in the empty box widens it to everything again.
  await shell().keyboard.press('Control+o');
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('');
  await shell().keyboard.press('Backspace');
  await expect(shell().getByRole('combobox', { name: 'Find apps, pages and commands' })).toBeVisible();
  await shell().keyboard.press('Escape');
});

test('[[ links another note, the link opens it, and that note lists where it is linked from', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.mkdirSync(file('Home'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nShopping:\n');
  fs.writeFileSync(file('Home', 'Groceries.md'), '# Groceries\n\n- [ ] Oats\n');
  await start();
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await text().getByText('Shopping:').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' [[gro');
  await expect(shell().getByRole('listbox', { name: 'Notes to link' }).getByRole('option')).toHaveText([/Groceries/]);
  await shell().keyboard.press('Enter');
  await expect.poll(() => onDisk('Work', 'Plan.md')).toBe('# Plan\n\nShopping: [Groceries](../Home/Groceries.md)\n');
  await text().getByRole('link', { name: 'Groceries' }).click();
  await expect(text().locator('h1')).toHaveText('Groceries');
  // Linked from is one quiet line at the end of the page, opened to list the notes.
  const linked = shell().getByRole('region', { name: 'Linked from' });
  await linked.getByRole('button', { name: 'Linked from 1' }).click();
  await linked.getByRole('button', { name: /Plan/ }).click();
  await expect(text().locator('h1')).toHaveText('Plan');
});

test('a comment on chosen words is kept beside the page, marks the words, and can be resolved', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n\nThe price hold lasts until Friday.\n');
  await start();
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await text().getByText('The price hold lasts until Friday.').dblclick({ position: { x: 5, y: 8 } });
  await shell().getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Comment' }).click();
  const composer = shell().getByRole('dialog', { name: 'New comment' });
  await composer.getByRole('textbox', { name: 'Comment' }).fill('Is that firm?');
  await composer.getByRole('button', { name: 'Comment' }).click();
  const comments = shell().getByRole('region', { name: 'Comments' });
  await expect(comments.getByRole('listitem')).toHaveCount(1);
  await expect(comments).toContainText('Is that firm?');
  await expect(text().locator('.note-commented')).toHaveCount(1);
  // Kept beside the page; the page itself is only what was written.
  const kept = path.join(userData, 'workspace', 'notes', 'Work', '.comments', 'Plan.json');
  await expect.poll(() => fs.existsSync(kept) && JSON.parse(fs.readFileSync(kept, 'utf8'))[0]?.text).toBe('Is that firm?');
  expect(onDisk('Work', 'Plan.md')).toBe('# Plan\n\nThe price hold lasts until Friday.\n');
  await comments.getByRole('button', { name: 'Resolve' }).click();
  await expect(text().locator('.note-commented')).toHaveCount(0);
  await expect(comments.getByRole('button', { name: 'Show 1 resolved' })).toBeVisible();
  await expect.poll(() => JSON.parse(fs.readFileSync(kept, 'utf8'))[0]?.resolved).toBe(true);
});

test('Share exports the page as Markdown, with its pictures, and as one web page', async () => {
  fs.mkdirSync(file('Work', 'Battery files'), { recursive: true });
  fs.writeFileSync(file('Work', 'Battery files', 'cell.png'), DOT);
  fs.writeFileSync(file('Work', 'Battery.md'), '# Battery\n\n![cell](Battery%20files/cell.png)\n');
  await start();
  await side().getByRole('button', { name: 'Battery', exact: true }).click();
  await expect(text().locator('img')).toHaveJSProperty('naturalWidth', 4);
  const exports = path.join(userData, 'workspace', 'Exports');
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Markdown' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Battery.md' })).toBeVisible();
  expect(fs.readFileSync(path.join(exports, 'Battery.md'), 'utf8')).toBe('# Battery\n\n![cell](Battery%20files/cell.png)\n');
  expect(fs.readFileSync(path.join(exports, 'Battery files', 'cell.png'))).toEqual(DOT);
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as web page' }).click();
  await expect.poll(() => fs.existsSync(path.join(exports, 'Battery.html'))).toBe(true);
  const html = fs.readFileSync(path.join(exports, 'Battery.html'), 'utf8');
  expect(html).toContain('<title>Battery</title>');
  expect(html).toContain('src="data:image/png;base64,');
});

test("Today's note makes a dated page in Journal once, and opens that same page after", async () => {
  await start();
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await notesMenu('Today’s note');
  await expect(text().locator('h1')).toHaveText(day);
  await expect.poll(() => (fs.existsSync(file('Journal')) ? fs.readdirSync(file('Journal')).filter((f) => f.endsWith('.md')) : [])).toEqual([`${day}.md`]);
  await text().locator('h1').click();
  await shell().keyboard.press('End');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('Called Veltro.');
  await expect.poll(() => onDisk('Journal', `${day}.md`)).toContain('Called Veltro.');
  // From anywhere, Ctrl+K "Today's note" opens the same page rather than making another.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Today’s note');
  await shell().getByRole('option', { name: /Today’s note/ }).first().click();
  await expect(text()).toContainText('Called Veltro.');
  expect(fs.readdirSync(file('Journal')).filter((f) => f.endsWith('.md'))).toEqual([`${day}.md`]);
});

test('a notebook lists its notes by last edit, by when they were made, or by title, pinned ones first', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  for (const [name, edited] of [['Beta', 3], ['Alpha', 1], ['Gamma', 2]] as const) {
    fs.writeFileSync(file('Work', `${name}.md`), `# ${name}\n`);
    const at = new Date(Date.UTC(2026, 10, edited));
    fs.utimesSync(file('Work', `${name}.md`), at, at);
  }
  // When each was made, as Notes keeps it: Gamma first, Beta last.
  fs.writeFileSync(file('.created.json'), JSON.stringify({ 'Work/Gamma.md': Date.UTC(2026, 9, 1), 'Work/Alpha.md': Date.UTC(2026, 9, 2), 'Work/Beta.md': Date.UTC(2026, 9, 3) }));
  await start();
  const work = side().getByRole('region', { name: 'Work' });
  const order = () => work.locator('button.list-row').evaluateAll((rows) => rows.map((r) => r.getAttribute('aria-label')));
  await expect.poll(order).toEqual(['Beta', 'Gamma', 'Alpha']);
  await viewMenu('Sort notes by title');
  await expect.poll(order).toEqual(['Alpha', 'Beta', 'Gamma']);
  await viewMenu('Sort notes by date created');
  await expect.poll(order).toEqual(['Beta', 'Alpha', 'Gamma']);
  await work.getByRole('button', { name: 'Pin Gamma' }).click();
  await expect.poll(order).toEqual(['Gamma', 'Beta', 'Alpha']);
  // The choice is kept for the next visit.
  expect(await shell().evaluate(() => window.localStorage.getItem('mobius.notes.sort'))).toBe('created');
});

test('a new note starts from a kept template, dated today, and a note saved as a template is offered next time', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Standup.md'), '# Standup\n\n## Yesterday\n\n## Today\n');
  await start();
  await side().getByRole('button', { name: 'Standup', exact: true }).click();
  await expect(text()).toContainText('Yesterday');
  await notesMenu('New from Meeting');
  await expect(text()).toContainText('Agenda');
  await expect(text()).toContainText('Next steps');
  const meeting = () => fs.readdirSync(file('Work')).filter((f) => f.startsWith('Meeting, '));
  await expect.poll(meeting).toHaveLength(1);
  expect(meeting()[0]).not.toContain('{{');
  // The note open is kept as a template, and New from it starts a note with its words.
  await side().getByRole('button', { name: 'Standup', exact: true }).click();
  await notesMenu('Save as template');
  await expect.poll(() => fs.existsSync(file('Templates', 'Standup.md'))).toBe(true);
  // The note stays open, so a new one goes beside it and not among the templates.
  await expect(shell().getByText(/^Saved as a template/)).toBeVisible();
  await expect(text()).toContainText('Yesterday');
  await shell().keyboard.press('Control+n');
  await expect.poll(() => fs.existsSync(file('Work', 'Untitled.md'))).toBe(true);
  // Nor does one started while a template is open.
  await side().getByRole('button', { name: 'Standup', exact: true }).first().click();
  await notesMenu('Edit templates…');
  await expect.poll(() => fs.existsSync(file('Templates', 'Project.md'))).toBe(true);
  await expect(shell().locator('.toolbar-sub')).toContainText('Templates');
  await expect(text()).toContainText('Yesterday');
  await shell().keyboard.press('Control+n');
  await expect.poll(() => fs.readdirSync(file('Work')).filter((f) => f.startsWith('Untitled')).length).toBe(2);
  expect(fs.readdirSync(file('Templates')).filter((f) => f.startsWith('Untitled'))).toEqual([]);
  await notesMenu('New from Standup');
  await expect.poll(() => fs.readdirSync(file('Work')).filter((f) => f.startsWith('Standup')).length).toBe(2);
});

test('Edit templates puts the kept ones in Templates to change, and Today\'s note starts from a saved Daily', async () => {
  fs.mkdirSync(file('Templates'), { recursive: true });
  fs.writeFileSync(file('Templates', 'Daily.md'), '# Daily\n\n## Top three\n\n- [ ] \n');
  await start();
  await notesMenu('Edit templates…');
  await expect.poll(() => fs.readdirSync(file('Templates')).sort()).toEqual(['Daily.md', 'Meeting.md', 'Project.md']);
  expect(onDisk('Templates', 'Meeting.md')).toContain('## Next steps');
  await expect(text().locator('h1')).toHaveText('Daily');
  await notesMenu("Today’s note");
  await expect(text().locator('h1')).not.toHaveText('Daily');
  await expect(text()).toContainText('Top three');
});

test('keys typed straight after clicking into a note from the message box all land, while Mobius is still working', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work', 'Plan.md'), '# Plan\n');
  const read = callsTool('files-read', { path: 'notes/Work/Plan.md' });
  // The next step comes slowly: a tool call starts, then nothing for a while.
  const slow = { chunks: [{ ...read.chunks[0]!, pauseMs: 2500 }, read.chunks[1]!] };
  await start([read, slow, says(['Read it.'])]);
  await side().getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(text().locator('h1')).toHaveText('Plan');
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('Tidy my plan');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  await expect.poll(() => model!.requests.length).toBe(2);
  // Clicked into from the message box, which had the keys: typed at once, nothing is lost.
  await text().click();
  await shell().keyboard.type('xz');
  await expect(text()).toContainText('xz');
});

test('a page shown beside stays as a piece in other apps: it reads as it does, a line jotted there goes on its end', async () => {
  fs.mkdirSync(file('Personal'), { recursive: true });
  fs.writeFileSync(file('Personal', 'Groceries.md'), '# Groceries\n\n- Milk\n- Bread\n');
  fs.writeFileSync(file('Personal', 'Ideas.md'), '# Ideas\n\nA shed for the bikes\n');
  await start();
  await side().getByRole('button', { name: 'Groceries', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Show beside' }).click();
  // Another app: the page is beside it, as it reads.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  const piece = shell().getByRole('region', { name: 'Groceries, from Notes' });
  await expect(piece.getByText('Bread')).toBeVisible();
  // A line jotted at its foot goes on the page's end, and shows there.
  const add = piece.getByRole('textbox', { name: 'Add to this note' });
  await add.fill('Eggs for Sunday');
  await add.press('Enter');
  await expect.poll(() => onDisk('Personal', 'Groceries.md')).toBe('# Groceries\n\n- Milk\n- Bread\n\nEggs for Sunday\n');
  await expect(piece.getByText('Eggs for Sunday')).toBeVisible();
  await expect(add).toHaveValue('');
  // Open in Notes goes to the page; with it on screen there, the piece beside it is not shown twice.
  await piece.getByRole('button', { name: 'Open in Notes' }).click();
  await expect(text()).toContainText('Eggs for Sunday');
  await expect(piece).toHaveCount(0);
  // Back in another app it is there again, until it is put away.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  await expect(piece).toBeVisible();
  await piece.getByRole('button', { name: 'Put away Groceries' }).click();
  await expect(piece).toHaveCount(0);
});

test('asked to, Mobius shows a page of notes beside the work, and it stays as the person\'s', async () => {
  fs.mkdirSync(file('Personal'), { recursive: true });
  fs.writeFileSync(file('Personal', 'Groceries.md'), '# Groceries\n\n- Milk\n- Bread\n');
  await start([callsTool('show-note', { path: 'notes/Personal/Groceries.md' }), says(['Groceries is beside you now.'])]);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Show me my groceries note beside this');
  await composer.press('Enter');
  // Showing reads the page, so it asks as reading Notes does in this mode.
  await expect(shell().getByText('Mobius wants to show a page of your notes beside your work')).toBeVisible();
  await shell().getByRole('button', { name: 'Allow once' }).click();
  const piece = shell().getByRole('region', { name: 'Groceries, from Notes' });
  await expect(piece.getByText('Bread')).toBeVisible();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('Groceries is beside you now.', { timeout: 15_000 });
  await expect(piece).not.toHaveAttribute('data-mobius', /.*/);
});

test('Add puts a table in the note, and its rows and columns are changed from the bar', async () => {
  await start();
  await newNotebook('Work');
  await expect(text()).toBeFocused();
  await shell().keyboard.press('End');
  await shell().keyboard.press('Enter');
  await expect(tools().getByRole('button', { name: 'Table', exact: true })).toHaveCount(0);
  await runTool(shell(), 'Table');
  await expect(text().locator('table')).toBeVisible();
  await expect(text().locator('tr')).toHaveCount(3);
  // The caret is in the table, so its own tool stands in the bar.
  const table = async (item: string): Promise<void> => {
    await expect(shell().locator('.ui-menu')).toHaveCount(0);
    await tools().getByRole('button', { name: 'Table', exact: true }).click();
    await shell().getByRole('menuitem', { name: item }).click();
  };
  await table('Add a row below');
  await expect(text().locator('tr')).toHaveCount(4);
  await table('Add a column after');
  await expect(text().locator('tr').first().locator('th, td')).toHaveCount(3);
  if (process.env.MOBIUS_SCREENS) {
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'notes-table.png') });
  }
  await table('Delete the table');
  await expect(text().locator('table')).toHaveCount(0);
  await expect(tools().getByRole('button', { name: 'Table', exact: true })).toHaveCount(0);
});

test('with nothing open, the latest notes are small pictures to carry on with; a click opens one', async () => {
  fs.mkdirSync(file('Home'), { recursive: true });
  const old = new Date(Date.now() - 3 * 86_400_000);
  fs.writeFileSync(file('Home', 'Garden.md'), '# Garden\n- tomatoes\n');
  fs.utimesSync(file('Home', 'Garden.md'), old, old);
  fs.writeFileSync(file('Home', 'Draft.md'), '# Draft\nNot needed\n');
  await start();
  await side().getByRole('button', { name: 'Draft', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Draft' }).getByRole('menuitem', { name: 'Move to Trash' }).click();
  const carry = shell().getByRole('region', { name: 'No note open' }).getByRole('group', { name: 'Carry on' });
  await expect(carry.getByRole('button', { name: /^Garden, / })).toContainText('tomatoes');
  await expect(carry.getByRole('button', { name: /^Draft/ })).toHaveCount(0);
  await carry.getByRole('button', { name: /^Garden, / }).click();
  await expect(text().locator('h1')).toHaveText('Garden');
});
