import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTool, goTo, goToPlace, launch, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../model-fixture';

// The new look (src/new-look.ts), in Docs: the one-row bar, the Ask box and comments beside their words.
let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-look-'));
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
const page = (): Locator => shell().getByRole('textbox', { name: 'Document text' });
const tools = (): Locator => shell().getByRole('toolbar', { name: 'Tools' });
const file = (p: string) => path.join(userData, 'workspace', 'docs', p);
/** The names of the tools on screen in the bar, which shows icons alone. */
const named = (names: string[]) => expect.poll(() => tools().getByRole('button').evaluateAll((all) => all.filter((b) => b.checkVisibility()).map((b) => b.getAttribute('aria-label')))).toEqual(names);
/** The small bar beside what is chosen in the page. */
const beside = (name: string): Locator => shell().getByRole('toolbar', { name });
const BRIEF = '# Offsite brief\n\nWe have been talking about getting out of the office together.\n\n- Arrive on the 12th\n- Plan on the 13th\n';

async function start(replies: ModelReply[] = [], newPerson = false): Promise<void> {
  fs.mkdirSync(path.dirname(file('Documents/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Documents/Offsite brief.md'), BRIEF);
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false, newPerson, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await shell().setViewportSize({ width: 1400, height: 860 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Docs');
  await shell().keyboard.press('Enter');
  await expect(tools()).toBeVisible();
  await expect(shell().getByRole('tablist', { name: 'Toolbar' })).toHaveCount(0);
  if (!(await page().isVisible())) await shell().getByRole('button', { name: 'Offsite brief', exact: true }).first().click();
  await expect(page()).toContainText('We have been talking');
}
const choose = async (text: string) => { await page().getByText(text).click({ clickCount: 3 }); };

test('the bar stays still, the tools for what is chosen stand beside it, and Ctrl+K finds the rest by name', async () => {
  await start();
  const still = ['Add', 'Style', 'Review'];
  await page().getByText('We have been talking').click();
  await named(still);
  await expect(beside('Chosen words')).toHaveCount(0);
  // Icons alone: no words in the bar, and each says its name when the pointer rests on it.
  await expect(tools()).toHaveText('');
  await expect(tools().getByRole('button', { name: 'Style' })).toHaveAttribute('title', /^Style/);

  await choose('We have been talking');
  await named(still);
  const chosen = beside('Chosen words');
  await chosen.getByRole('button', { name: 'Bold' }).click();
  await expect(page().locator('strong')).toContainText('We have been talking');
  await expect(chosen.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
  // Over the words, not on them, and under the bar.
  const at = (await chosen.boundingBox())!, line = (await page().locator('strong').boundingBox())!;
  expect(at.y + at.height).toBeLessThanOrEqual(line.y + 2);
  expect(at.y).toBeGreaterThan((await tools().boundingBox())!.y + 36);
  // The bar's own Undo takes it back.
  await shell().getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page().locator('strong')).toHaveCount(0);

  // Every tool by name, run on the words still chosen.
  await choose('We have been talking');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('strikethrough');
  await expect(shell().getByRole('option', { selected: true })).toContainText('Strikethrough');
  await shell().keyboard.press('Enter');
  await expect(page().locator('s')).toContainText('We have been talking');

  // A table brings its rows and columns, over the table.
  await page().getByText('We have been talking').click();
  await shell().keyboard.press('Control+End');
  await runTool(shell(), 'Table');
  await beside('Table').getByRole('button', { name: 'Rows' }).click();
  await shell().getByRole('menuitem', { name: 'Add a row below' }).click();
  await expect(page().locator('tr')).toHaveCount(4);
  await named(still);
});

test('what is for the whole document is under its name, and nothing in the bar runs under Ask in a small window', async () => {
  await start();
  await shell().getByRole('button', { name: /^File: / }).click();
  for (const name of ['Rename', 'Duplicate', 'Page setup…']) await expect(shell().getByRole('menuitem', { name })).toBeVisible();
  await shell().keyboard.press('Escape');
  for (const width of [1000, 760]) {
    await shell().setViewportSize({ width, height: 700 });
    await named(['Add', 'Style', 'Review']);
    const bar = (await tools().boundingBox())!, ask = (await shell().getByRole('button', { name: 'Ask Mobius' }).boundingBox())!;
    expect(bar.x + bar.width).toBeLessThanOrEqual(ask.x);
  }
  // The outline slides over the page: the page keeps its place and width.
  await shell().setViewportSize({ width: 900, height: 700 });
  const sheet = shell().getByRole('region', { name: /^Document: / });
  const box = async () => { const b = (await sheet.boundingBox())!; return { x: Math.round(b.x), width: Math.round(b.width) }; };
  const before = await box();
  await runTool(shell(), /^Outline|^Show the outline/);
  const side = shell().getByRole('complementary', { name: 'Inspector' });
  await expect(side).toBeVisible();
  expect(await box()).toEqual(before);
  const over = (await side.boundingBox())!;
  expect(Math.round(over.x + over.width)).toBe(900);
});

test('Ctrl+K finds printing first, and a tool that is also a command only once', async () => {
  await start();
  const find = async (words: string) => {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(words);
  };
  const rows = shell().getByRole('listbox').getByRole('option');
  await find('print');
  await expect(rows.and(shell().locator('[aria-selected="true"]'))).toHaveAccessibleName(/^Print/);
  await shell().keyboard.press('Escape');
  await find('new look');
  await expect(rows.filter({ hasText: /^New look/ })).toHaveCount(1);
});

test('Ask answers in its box, and a change shows in the page to keep or discard', async () => {
  await start([
    says(['Nobody has booked the lodge.']),
    callsTool('files-edit', { path: 'docs/Documents/Offsite brief.md', old: 'We have been talking about getting out of the office together.', new: 'We are leaving the office together.' }),
    says(['Shorter now.']),
    says(['Yes, by email.']),
  ], true);
  const ask = shell().locator('.one-ask');
  await expect(ask).toBeVisible();
  await ask.click();
  const box = shell().getByRole('dialog', { name: 'Ask Mobius' });
  await box.getByRole('textbox', { name: 'Ask Mobius' }).fill('What is missing?');
  await shell().keyboard.press('Enter');
  await expect(box).toContainText('Nobody has booked the lodge.');
  // The side panel stays closed for a short question.
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toHaveCount(0);
  // Closed and opened again, what it said is still there.
  await shell().keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  await ask.click();
  await expect(box).toContainText('Nobody has booked the lodge.');
  await shell().keyboard.press('Escape');

  // Words chosen now are what the next question is about.
  await choose('We have been talking');
  await ask.click();
  await expect(box.getByRole('group', { name: 'With the words you selected' })).toBeVisible();
  await box.getByRole('button', { name: 'Make it shorter' }).click();
  await expect(page().locator('.doc-change-new')).toContainText('We are leaving the office together.', { timeout: 20_000 });
  expect(JSON.stringify(model!.requests.at(-1))).toContain('Offsite brief (selection)');
  // What it said about the change is in the box, and a follow-up is typed right under it.
  await expect(box).toContainText('Shorter now.');
  const review = box.getByRole('group', { name: 'Mobius’s changes' });
  await expect(review).toContainText('1 change in Docs');
  // Kept before the next question: that is a turn of its own, and the review is of the last one.
  await shell().keyboard.press('Escape');
  await page().locator('.doc-change').getByRole('button', { name: 'Keep this change' }).click();
  await expect.poll(() => fs.readFileSync(file('Documents/Offsite brief.md'), 'utf8')).toContain('We are leaving the office together.');
  await ask.click();
  await box.getByRole('textbox', { name: 'Ask Mobius' }).fill('Does everyone know?');
  await shell().keyboard.press('Enter');
  await expect(box).toContainText('Yes, by email.');
  await shell().keyboard.press('Escape');
  await expect(box).toHaveCount(0);
  // The cursor waits where it was, so the tools are still for writing.
  await named(['Add', 'Style', 'Review']);
});

test('what Mobius changed is kept or discarded in the Ask box, which then goes', async () => {
  const from = 'Plan on the 13th', to = 'Plan on the 14th';
  await start([
    callsTool('files-edit', { path: 'docs/Documents/Offsite brief.md', old: from, new: to }), says(['Moved it.']),
    callsTool('files-edit', { path: 'docs/Documents/Offsite brief.md', old: from, new: to }), says(['Moved it again.']),
  ], true);
  const box = shell().getByRole('dialog', { name: 'Ask Mobius' });
  const review = box.getByRole('group', { name: 'Mobius’s changes' });
  const field = box.getByRole('textbox', { name: 'Ask Mobius' });
  await shell().locator('.one-ask').click();
  await field.fill('Move the plan to the 14th');
  await shell().keyboard.press('Enter');
  await expect(box).toContainText('Moved it.');
  // Words typed elsewhere on the page since are the person's: Discard leaves them.
  await shell().keyboard.press('Escape');
  await page().getByText('We have been talking').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Bring boots.');
  await expect(page()).toContainText('Bring boots.');
  await shell().locator('.one-ask').click();
  await review.getByRole('button', { name: /^Discard/ }).click();
  await expect(box).toHaveCount(0);
  await expect(page().locator('.doc-change')).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Documents/Offsite brief.md'), 'utf8')).toContain(from);
  expect(fs.readFileSync(file('Documents/Offsite brief.md'), 'utf8')).toContain('Bring boots.');

  await shell().locator('.one-ask').click();
  await expect(box).toContainText('Moved it.');
  await expect(review).toHaveCount(0);
  await field.fill('Do it after all');
  await shell().keyboard.press('Enter');
  await expect(box).toContainText('Moved it again.');
  await review.getByRole('button', { name: /^Keep/ }).click();
  await expect(box).toHaveCount(0);
  await expect(page().locator('.doc-change')).toHaveCount(0);
  await expect(page()).toContainText(to);
  expect(fs.readFileSync(file('Documents/Offsite brief.md'), 'utf8')).toContain(to);
});

test('Discard pressed before the page knows what Mobius changed waits for it, and words typed and saved since stay', async () => {
  const from = 'Plan on the 13th', to = 'Plan on the 14th';
  await start([callsTool('files-edit', { path: 'docs/Documents/Offsite brief.md', old: from, new: to }), says(['Moved it.'])], true);
  // A slow computer: what the page was before the turn takes a while to come.
  await shell().evaluate(() => {
    const changes = window.mobius.changes, before = changes.before;
    window.mobius.changes = { ...changes, before: async (...of: Parameters<typeof before>) => { await new Promise((r) => setTimeout(r, 1500)); return before(...of); } };
  });
  const box = shell().getByRole('dialog', { name: 'Ask Mobius' });
  const brief = () => fs.readFileSync(file('Documents/Offsite brief.md'), 'utf8');
  await shell().locator('.one-ask').click();
  await box.getByRole('textbox', { name: 'Ask Mobius' }).fill('Move the plan to the 14th');
  await shell().keyboard.press('Enter');
  await expect(box).toContainText('Moved it.');
  await shell().keyboard.press('Escape');
  await page().getByText('We have been talking').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Bring boots.');
  await expect.poll(brief).toContain('Bring boots.');
  await shell().locator('.one-ask').click();
  await box.getByRole('group', { name: 'Mobius’s changes' }).getByRole('button', { name: /^Discard/ }).click();
  await expect(box).toHaveCount(0);
  await expect.poll(brief).toContain(from);
  expect(brief()).toContain('Bring boots.');
});

test('the page read again with nothing changed keeps your words yours: Discard leaves them', async () => {
  const from = 'Plan on the 13th', to = 'Plan on the 14th';
  await start([callsTool('files-edit', { path: 'docs/Documents/Offsite brief.md', old: from, new: to }), says(['Moved it.'])], true);
  await shell().evaluate(() => {
    const changes = window.mobius.changes, before = changes.before;
    window.mobius.changes = { ...changes, before: (conversation, path) => { (window as unknown as { asked: string }).asked = conversation; return before(conversation, path); } };
  });
  const box = shell().getByRole('dialog', { name: 'Ask Mobius' });
  const brief = () => fs.readFileSync(file('Documents/Offsite brief.md'), 'utf8');
  await shell().locator('.one-ask').click();
  await box.getByRole('textbox', { name: 'Ask Mobius' }).fill('Move the plan to the 14th');
  await shell().keyboard.press('Enter');
  await expect(box).toContainText('Moved it.');
  await shell().keyboard.press('Escape');
  await expect(page().locator('.doc-change').first()).toBeVisible();
  await page().getByText('We have been talking').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Bring boots.');
  await expect.poll(brief).toContain('Bring boots.');
  // An Undo from elsewhere is refused, since the page changed after the turn. The page is read again after it.
  const undone = await shell().evaluate(() => window.mobius.changes.undoFiles!((window as unknown as { asked: string }).asked, ['docs/Documents/Offsite brief.md']));
  expect(undone).toMatchObject({ kept: ['docs/Documents/Offsite brief.md'] });
  await shell().waitForTimeout(2000);
  await shell().locator('.one-ask').click();
  await box.getByRole('group', { name: 'Mobius’s changes' }).getByRole('button', { name: /^Discard/ }).click();
  await expect(box).toHaveCount(0);
  await expect.poll(brief).toContain(from);
  expect(brief()).toContain('Bring boots.');
});

test('a document Mobius made opens without taking the keyboard from the message being written', async () => {
  await start([callsTool('files-write', { path: 'docs/Documents/Packing list.md', content: '# Packing list\n\nWarm socks.\n' }), says(['Made it.'])], true);
  await shell().keyboard.press('Control+Shift+M');
  const message = shell().getByRole('textbox', { name: 'Message Mobius' });
  await message.fill('Make a packing list');
  await message.press('Enter');
  await message.focus();
  await expect(page()).toContainText('Warm socks.', { timeout: 20_000 });
  await shell().waitForTimeout(500);
  await shell().keyboard.type('And gloves');
  await expect(message).toHaveText('And gloves');
  await expect(page()).not.toContainText('And gloves');
});

test('when Mobius needs a yes, Ask says so and shows where to give it', async () => {
  await start([
    callsTool('files-edit', { path: 'docs/Documents/Offsite brief.md', old: 'Plan on the 13th', new: 'Plan on the 14th' }),
    says(['Moved it.']),
  ]);
  await shell().locator('.one-ask').click();
  const box = shell().getByRole('dialog', { name: 'Ask Mobius' });
  await box.getByRole('textbox', { name: 'Ask Mobius' }).fill('Move the plan to the 14th');
  await shell().keyboard.press('Enter');
  await expect(shell().locator('.one-ask')).toContainText('Needs you');
  await box.getByRole('button', { name: 'See what it needs' }).click();
  await expect(box).toHaveCount(0);
  await expect(shell().getByRole('button', { name: /^Allow/ }).first()).toBeVisible();
  // While the side panel is open, the button only closes it.
  await shell().getByRole('button', { name: 'Close Mobius' }).click();
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toHaveCount(0);
});

test('a comment stands beside its words, and the page takes the middle again when it is done', async () => {
  await start();
  const left = async () => (await page().boundingBox())!.x;
  const middle = await left();
  await choose('Arrive on the 12th');
  await beside('Chosen words').getByRole('button', { name: 'Comment' }).click();
  const box = shell().getByRole('dialog', { name: 'New comment' });
  await box.getByRole('textbox', { name: 'Comment' }).fill('Or the 11th?');
  await shell().keyboard.press('Enter');
  const card = shell().getByRole('article', { name: /^Comment on “Arrive on the 12th”/ });
  await expect(card).toContainText('Or the 11th?');
  await expect(shell().getByRole('button', { name: '1 comment waiting' })).toBeVisible();
  // Level with the words, beside the page and not over it.
  await expect.poll(async () => { const c = (await card.boundingBox())!; const w = (await page().locator('.note-commented').first().boundingBox())!; return Math.abs(c.y - w.y) < 24 && c.x > w.x + w.width; }).toBe(true);
  expect(await left()).toBeLessThan(middle);

  await card.getByRole('textbox', { name: 'Reply' }).fill('The 11th is full.');
  await shell().keyboard.press('Enter');
  await expect(card).toContainText('The 11th is full.');
  const kept = path.join(path.dirname(file('Documents/x')), '.comments', 'Offsite brief.json');
  await expect.poll(() => (JSON.parse(fs.readFileSync(kept, 'utf8')) as { text: string; replyTo?: string }[]).filter((c) => c.replyTo).map((c) => c.text)).toEqual(['The 11th is full.']);
  await card.getByRole('button', { name: 'Done' }).click();
  await expect(card).toHaveCount(0);
  await expect(shell().getByRole('button', { name: /comments? waiting/ })).toHaveCount(0);
  await expect.poll(left).toBe(middle);
});

test('Home has the short bar, and View gives the old look back and the new one again', async () => {
  await start();
  await goToPlace(shell(), 'Desk');
  await named(['New thread']);
  // Home is where you ask, so there is no second way to ask in its bar.
  await expect(shell().locator('.one-ask')).toHaveCount(0);
  await runTool(shell(), 'New look');
  await expect(tools()).toHaveCount(0);
  await shell().getByRole('tab', { name: 'View', exact: true }).click();
  await shell().getByRole('button', { name: 'New look' }).click();
  await expect(tools()).toBeVisible();
});

test('the open work is one icon for each app: it says how many, names them, goes there and closes them', async () => {
  fs.mkdirSync(path.dirname(file('Documents/Venues.md')), { recursive: true });
  fs.writeFileSync(file('Documents/Venues.md'), '# Venues\n\nThe lodge, or the farm.\n');
  await start();
  const open = shell().getByRole('tablist', { name: 'Open work' });
  await expect(open.getByRole('tab', { name: /^Docs: Offsite brief/ })).toHaveAttribute('aria-selected', 'true');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Venues');
  await shell().getByRole('option', { name: /^Venues/ }).first().click();
  await expect(page()).toContainText('The lodge, or the farm.');
  // Two documents, still one icon, with a count.
  const docs = open.getByRole('tab', { name: /^Docs/ });
  await expect(docs).toHaveCount(1);
  await expect(docs).toHaveText('2');
  // Rested on, it names them; one is chosen by its name.
  await docs.hover();
  const names = shell().getByRole('menu', { name: 'Docs: open now' });
  await expect(names.getByRole('menuitemradio')).toHaveText(['Offsite brief', 'Venues']);
  await names.getByRole('menuitemradio', { name: 'Offsite brief' }).click();
  await expect(page()).toContainText('We have been talking');
  await expect(names).toHaveCount(0);
  // From the keyboard: Down opens the names, Delete closes the one it is on.
  await docs.focus();
  await shell().keyboard.press('ArrowDown');
  await expect(names.getByRole('menuitemradio', { name: 'Offsite brief' })).toBeFocused();
  await shell().keyboard.press('ArrowDown');
  await shell().keyboard.press('Delete');
  await expect(docs).toHaveText('');
  // Another app, and back by the icon.
  await goToPlace(shell(), 'Desk');
  await expect(page()).toHaveCount(0);
  await open.getByRole('tab', { name: /^Docs/ }).click();
  await expect(page()).toContainText('We have been talking');
});

test('the icons of the open work are dragged into an order of your own, and the names never cover one', async () => {
  await start();
  const icons = shell().getByRole('tablist', { name: 'Open work' }).getByRole('tab');
  const order = () => icons.evaluateAll((all) => all.map((e) => (e.getAttribute('aria-label') ?? '').split(/[:,]/)[0]));
  await goToPlace(shell(), 'Desk');
  await icons.filter({ has: shell().locator('svg') }).last().waitFor();
  const first = await order();
  expect(first.length).toBeGreaterThan(1);
  const from = (await icons.last().boundingBox())!, to = (await icons.first().boundingBox())!;
  await shell().mouse.move(from.x + 17, from.y + 17);
  await shell().mouse.down();
  await shell().mouse.move(to.x + 17, to.y + 17, { steps: 8 });
  await shell().mouse.up();
  const moved = [first.at(-1), ...first.slice(0, -1)];
  await expect.poll(order).toEqual(moved);
  // Alt and an arrow moves the one in focus, back to where it was.
  await icons.first().focus();
  for (let i = 1; i < first.length; i++) await shell().keyboard.press('Alt+ArrowRight');
  await expect.poll(order).toEqual(first);
  await shell().mouse.move(700, 500);
  await icons.first().hover();
  const names = shell().getByRole('menu', { name: /: open now$/ });
  await expect(names).toBeVisible();
  const top = (await names.boundingBox())!.y, last = (await icons.last().boundingBox())!;
  expect(top).toBeGreaterThanOrEqual(last.y + last.height);
});

test('Settings opens under the same bar, and gives the app its own back', async () => {
  await start();
  await goToPlace(shell(), 'Settings');
  const settings = shell().getByRole('region', { name: 'Settings' });
  await expect(settings).toBeVisible();
  // One row: Back and Forward in it, the page from the window's top, and nothing of Docs left in the bar.
  await expect(shell().locator('.one-bar .strip-title')).toHaveText('Settings');
  const steps = shell().locator('.one-bar').getByRole('group', { name: 'Settings', exact: true });
  await expect(steps.getByRole('button', { name: 'Back' })).toBeDisabled();
  await expect(shell().locator('.one-bar').getByRole('button', { name: 'Add' })).toBeHidden();
  await expect(shell().locator('.one-file')).toHaveCount(0);
  await shell().getByRole('navigation', { name: 'Settings sections' }).getByText('Voice', { exact: true }).click();
  await expect(shell().locator('.one-bar .toolbar-sub')).toHaveText('Voice');
  await steps.getByRole('button', { name: 'Back' }).click();
  await expect(shell().locator('.one-bar .toolbar-sub')).toHaveText('General');
  await shell().keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(tools().getByRole('button', { name: 'Add' })).toBeVisible();
});

test('open apps keep to one row: the count at its end lists the rest', async () => {
  await start();
  const row = shell().getByRole('tablist', { name: 'Open work' });
  for (const name of ['Notes', 'Tasks', 'Calendar', 'Mail', 'Files', 'Sheets', 'Contacts']) {
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
    await shell().keyboard.press('Enter');
    await expect(row.getByRole('tab', { name: new RegExp(`^${name}`) })).toHaveAttribute('aria-selected', 'true');
  }
  const tops = await row.getByRole('tab').evaluateAll((all) => [...new Set(all.map((t) => Math.round(t.getBoundingClientRect().top)))]);
  expect(tops).toHaveLength(1);
  const more = shell().getByRole('button', { name: /^\d+ more open/ });
  await expect(more).toBeVisible();
  // An app that did not fit is opened from the list, and takes its place on the row.
  await more.click();
  const rest = shell().getByRole('menu', { name: 'Also open' });
  const last = rest.getByRole('menuitemradio').last();
  await last.click();
  await expect(rest).toHaveCount(0);
  await expect(row.getByRole('tab', { selected: true })).toHaveCount(1);
  await expect(more).toBeVisible();
});

test('the tools are glass over the page, and solid for anyone who asks for more contrast', async () => {
  await start();
  const page = shell();
  const undo = page.getByRole('group', { name: 'History' });
  await expect(undo).toBeVisible();
  const look = () => undo.evaluate((el) => { const s = getComputedStyle(el); return { blur: s.backdropFilter, see: s.backgroundColor }; });
  const glass = await look();
  expect(glass.blur).toContain('blur');
  expect(glass.see).toMatch(/\/ 0\.\d+\)|, 0\.\d+\)/);
  await page.emulateMedia({ contrast: 'more' });
  const solid = await look();
  expect(solid.blur).toBe('none');
  expect(solid.see).not.toMatch(/\/ 0\.\d+\)|, 0\.\d+\)/);
  await page.emulateMedia({ contrast: null });
  // And where Chromium draws without a graphics card, or Windows' own transparency is off.
  for (const [name, value] of [['drawing', 'software'], ['transparency', 'reduced']] as const) {
    await page.evaluate(([n, v]) => { document.documentElement.dataset[n!] = v; }, [name, value]);
    expect((await look()).blur).toBe('none');
    await page.evaluate((n) => { delete document.documentElement.dataset[n]; }, name);
  }
  expect((await look()).blur).toContain('blur');
});

test('wherever the bar is empty it moves the window, in every app: no gap that takes a press for nothing', async () => {
  await start();
  for (const app of ['Docs', 'Browser', 'Mail', 'Sheets', 'Photo', 'Files']) {
    await goTo(shell(), app);
    await expect(shell().locator('.one-bar')).toBeVisible();
    const dead = () => shell().locator('.one-bar').evaluate((bar) => {
      const box = bar.getBoundingClientRect(), tools = bar.querySelector('.one-start')!.getBoundingClientRect(), found = new Set<string>();
      // Through the middle of the tools, and of the strip the window's buttons have over them.
      for (const y of [tools.top + tools.height / 2, box.top + 14]) for (let x = box.left + 2; x < box.right - 2; x += 3) {
        const el = document.elementFromPoint(x, y);
        // A control, the glass a control sits on, or a place that moves the window.
        if (!el || !bar.contains(el) || el.closest('button, a, input, textarea, select, .one-group, .one-history, .one-modes, .cap-group') || el.hasAttribute('data-tauri-drag-region')) continue;
        found.add(`${el.tagName.toLowerCase()}.${el.getAttribute('class') ?? ''}`);
      }
      return [...found];
    });
    await expect.poll(dead, { message: app }).toEqual([]);
  }
});

test('Undo and Redo are dimmed while there is nothing to take back, and + on a new Home opens the launcher', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  mobius = await launch(fixture.origin + '/', { userData });
  const bar = () => shell().getByRole('group', { name: 'History' });
  const undo = () => bar().getByRole('button', { name: 'Undo', exact: true }), redo = () => bar().getByRole('button', { name: 'Redo', exact: true });

  // An app with nothing made yet: neither can do anything.
  await goTo(shell(), 'Whiteboard');
  await expect(undo()).toBeDisabled();
  await expect(redo()).toBeDisabled();
  // A document just opened, then written in, then taken back.
  await goTo(shell(), 'Docs');
  if (!(await page().isVisible())) await shell().getByRole('button', { name: 'Offsite brief', exact: true }).first().click();
  await expect(page()).toContainText('We have been talking');
  await expect(undo()).toBeDisabled();
  await page().getByText('Plan on the 13th').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' at ten');
  await expect(undo()).toBeEnabled();
  await expect(redo()).toBeDisabled();
  await undo().click();
  await expect(page()).not.toContainText('at ten');
  await expect(redo()).toBeEnabled();

  // + makes a new Home; pressed there it offers what can be opened, rather than nothing.
  const launcher = () => shell().getByRole('combobox', { name: 'Find apps, pages and commands' });
  const add = () => shell().locator('.work-tile-add').first();
  await add().click();
  await expect(shell().getByRole('region', { name: 'Desk' })).toBeVisible();
  await expect(launcher()).toHaveCount(0);
  await add().click();
  await expect(launcher()).toBeFocused();
  await shell().keyboard.press('Escape');
  await expect(launcher()).toHaveCount(0);
});
