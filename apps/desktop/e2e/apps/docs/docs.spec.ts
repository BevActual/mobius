import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barShare, barTools, runTool, launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData, deskFrom } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-docs-'));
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
const editor = (): Locator => shell().locator('.doc-editor');
const page = (): Locator => editor().getByRole('textbox', { name: 'Document text' });
const file = (p: string) => path.join(userData, 'workspace', 'docs', p);
const BRIEF = '# Offsite brief\n\n## Why we are going\n\nWe have been talking for quite a while now about getting the whole team out of the office together for a few days.\n\n## Agenda\n\n- Arrive on the 12th\n- Plan on the 13th\n';

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Docs');
  await shell().keyboard.press('Enter');
  // With no document yet, Docs shows what can be started.
  const starts = shell().getByRole('dialog', { name: 'Docs', exact: true });
  await expect(editor().or(starts).first()).toBeVisible();
  if (await starts.isVisible()) await starts.getByRole('button', { name: 'New document', exact: true }).click();
  await expect(editor()).toBeVisible();
}

test('a new document is written on the page with formatting and kept as Markdown, with its outline beside it', async () => {
  await start();
  await expect(page()).toBeVisible();
  await expect.poll(() => fs.existsSync(file('Documents/Untitled.md'))).toBe(true);
  await page().click();
  await shell().keyboard.press('Control+End');
  // The paragraph's style is in the bar; the keys still go to the page after.
  await shell().getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Style' }).click();
  await shell().getByRole('group', { name: 'Paragraph style' }).getByRole('button', { name: 'Heading', exact: true }).click();
  // Style closes, and the keys go back to the page.
  await expect(page().locator('h2')).toHaveCount(1);
  await expect(shell().locator('.doc-style')).toHaveCount(0);
  await shell().keyboard.type('Plan');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('Book the ');
  await shell().keyboard.press('Control+b');
  await shell().keyboard.type('terrace');
  await shell().keyboard.press('Control+b');
  await shell().keyboard.type(' early.');
  await expect.poll(() => fs.readFileSync(file('Documents/Untitled.md'), 'utf8'), { timeout: 5000 }).toContain('## Plan\n\nBook the **terrace** early.');
  // The outline is the right dock's Outline panel (from More), never a column beside the page; it lists the
  // headings (not the Documents list), and the line under the title counts its words.
  await expect(editor().getByRole('navigation', { name: 'Outline' })).toHaveCount(0);
  await runTool(shell(), 'Outline');
  await expect(shell().getByRole('complementary', { name: 'Inspector' }).getByRole('navigation', { name: 'Outline' }).getByRole('button', { name: 'Plan', exact: true })).toHaveCount(1);
  await expect(shell().getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: 'Plan', exact: true })).toHaveCount(0);
  await expect(page().locator('.doc-meta')).toContainText(/\d+ words/);
  await expect(editor().locator('.doc-status')).toHaveCount(0);
});

test('a document starts from a template in the Templates folder, and any document can be saved as one', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  fs.mkdirSync(path.dirname(file('Templates/Weekly update.md')), { recursive: true });
  fs.writeFileSync(file('Templates/Weekly update.md'), '# Weekly update, {{date}}\n\n## Done\n\n## Next\n');
  await start();
  const docsMenu = async (item: string) => {
    await runTool(shell(), item);
  };
  await docsMenu('New from Weekly update');
  // Says what went wrong, if anything did.
  await expect(page()).toContainText(String(new Date().getFullYear()));
  await expect(shell().locator('.toast')).toHaveCount(0);
  // A copy, in a folder other than Templates (whichever was open, else the first), named with the date filled in.
  const all = () => fs.readdirSync(file(''), { recursive: true }).map(String).map((p) => p.replace(/\\/g, '/')).filter((p) => p.endsWith('.md'));
  const copy = () => all().find((p) => /^Work\/Weekly update, .+\.md$/.test(p));
  await expect.poll(copy).toBeTruthy();
  expect(copy()).not.toContain('{{');
  const made = fs.readFileSync(file(copy()!), 'utf8');
  expect(made).toContain('## Done\n\n## Next');
  expect(made).not.toContain('{{date}}');
  expect(made).toContain(String(new Date().getFullYear()));
  // The template itself is untouched.
  expect(fs.readFileSync(file('Templates/Weekly update.md'), 'utf8')).toContain('{{date}}');

  await docsMenu('Save as template');
  await expect.poll(() => fs.readdirSync(file('Templates')).filter((n) => n.endsWith('.md')).length).toBe(2);
});

test('Ctrl+F finds in the page and Ctrl+H replaces one or all, kept in the file and undone in one step', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');
  await page().click();
  await shell().keyboard.press('Control+f');
  const bar = editor().getByRole('search', { name: 'Find in page' });
  await bar.getByRole('textbox', { name: 'Find in page' }).fill('the');
  await expect(bar.getByRole('status')).toHaveText(/of 5$/);
  await expect(editor().locator('.find-hit')).toHaveCount(5);
  await bar.getByRole('button', { name: 'Match case' }).click();
  await bar.getByRole('textbox', { name: 'Find in page' }).fill('ferry');
  await expect(bar.getByRole('status')).toHaveText('No matches');
  // Ctrl+H adds the Replace line to the same bar.
  await shell().keyboard.press('Control+h');
  const both = editor().getByRole('search', { name: 'Find and replace' });
  await both.getByRole('textbox', { name: 'Find in page' }).fill('13th');
  await both.getByRole('textbox', { name: 'Replace with' }).fill('14th');
  await both.getByRole('button', { name: 'Replace', exact: true }).click();
  await expect(page()).toContainText('Plan on the 14th');
  await both.getByRole('textbox', { name: 'Find in page' }).fill('the ');
  await both.getByRole('textbox', { name: 'Replace with' }).fill('our ');
  await both.getByRole('button', { name: 'Replace all' }).click();
  await expect(both.getByRole('status')).toHaveText('Replaced 4');
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toContain('Arrive on our 12th');
  // Esc closes the bar and clears the highlights; one Undo puts every replacement back.
  await both.getByRole('textbox', { name: 'Replace with' }).press('Escape');
  await expect(editor().getByRole('search')).toHaveCount(0);
  await expect(editor().locator('.find-hit')).toHaveCount(0);
  await shell().keyboard.press('Control+z');
  await expect(page()).toContainText('Arrive on the 12th');
  await expect(page()).toContainText('Plan on the 14th');
});

test('a writing tool asks Mobius, and its changes are marked in the page, each kept or discarded on its own', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start([
    callsTool('files-edit', { path: 'docs/Work/Offsite brief.md', old: 'We have been talking for quite a while now about getting the whole team out of the office together for a few days.', new: 'We need a few days away, together, to plan next year.' }),
    callsTool('files-edit', { path: 'docs/Work/Offsite brief.md', old: '- Plan on the 13th', new: '- Plan on the terrace on the 13th' }),
    says(['Made it shorter.']),
  ]);
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');
  // Ask has Mobius's writing tools, on the whole document when nothing is chosen. The panel is open: Ask closes it first.
  await shell().locator('.one-ask').click();
  await expect(shell().locator('.one-ask')).toHaveAccessibleName('Ask Mobius');
  await shell().locator('.one-ask').click();
  const box = shell().getByRole('dialog', { name: 'Ask Mobius' });
  await box.getByRole('button', { name: 'Make it shorter' }).click();
  await box.getByRole('button', { name: 'See what it needs' }).click();
  // The Mobius panel is just Mobius: the document's Outline waits, hidden, in the inspector, never as a tab beside it.
  await expect(shell().getByRole('tablist', { name: 'Panel' }).getByRole('tab', { name: 'Mobius' })).toHaveCount(0);
  await expect(shell().getByRole('complementary', { name: 'Inspector' })).toBeHidden();

  const log = shell().getByRole('log', { name: 'Conversation' });
  for (let i = 0; i < 2; i++) await log.getByRole('button', { name: 'Allow once' }).first().click();
  await expect(log.locator('.msg.assistant')).toHaveText('Made it shorter.');
  expect(JSON.stringify(model!.requests[0])).toContain('docs/Work/Offsite brief.md');

  // Each change is one dashed block where it is: the words taken out struck through at its top, what was added under
  // them, and the change's own Discard and Keep below it. No bar above the page while the changes show.
  const notes = page().locator('.doc-change');
  await expect(notes).toHaveCount(2);
  await expect(page().locator('.doc-change-old').first()).toContainText('We have been talking');
  await expect(editor().locator('.doc-review')).toHaveCount(0);
  await expect(page().locator('.doc-change-new').first()).toContainText('We need a few days away');
  await notes.nth(1).getByRole('button', { name: 'Discard this change' }).click();
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toContain('- Plan on the 13th');
  expect(fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toContain('We need a few days away');
  await expect(notes).toHaveCount(1);
  // A Discard asks why, and what is said is kept as something Mobius learned, for Settings > Memory.
  const why = shell().getByRole('group', { name: 'Tell Mobius why you discarded it' });
  await expect(why).toBeVisible();
  await why.getByRole('textbox').fill('keep my plan lines as they are');
  await why.getByRole('button', { name: 'Remember' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Remembered.' })).toBeVisible();
  await expect.poll(() => fs.readFileSync(path.join(userData, 'memory.md'), 'utf8')).toContain('- In Docs: keep my plan lines as they are <!-- prefs · a Discard in Docs -->');
  // Keeping the last change keeps the turn: the marks and the bar above the page go.
  await notes.first().getByRole('button', { name: 'Keep this change' }).click();
  await expect(notes).toHaveCount(0);
  await expect(page().locator('.doc-change-new')).toHaveCount(0);
  await expect(editor().locator('.doc-review')).toHaveCount(0);
  await expect(page()).toContainText('We need a few days away, together, to plan next year.');
});

test('a table row Mobius filled in is marked in its table, with no empty row struck out', async () => {
  fs.mkdirSync(path.dirname(file('Work/Rota.md')), { recursive: true });
  fs.writeFileSync(file('Work/Rota.md'), '# Rota\n\n| Day | Who |\n| --- | --- |\n| Monday | Dana |\n|  |  |\n');
  await start([callsTool('files-edit', { path: 'docs/Work/Rota.md', old: '|  |  |', new: '| Tuesday | Sam |' }), says(['Filled it in.'])]);
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Rota', exact: true }).click();
  await expect(page()).toContainText('Monday');
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('Sam has Tuesday');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  await expect(page().locator('.doc-change-new')).toContainText('Tuesday');
  await expect(page().locator('.doc-change-old')).toHaveCount(0);
  await expect(page().locator('.doc-change').getByRole('button', { name: 'Edit this change' })).toBeVisible();
});

test('a change Mobius makes to the open document is marked as it lands, and its Keep comes when the turn ends', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  // The answer comes slowly, so the turn is still running when the document has changed.
  await start([callsTool('files-edit', { path: 'docs/Work/Offsite brief.md', old: '- Plan on the 13th', new: '- Plan on the terrace on the 13th' }), says(['Moved ', 'it.'], 3000)]);
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('plan on the terrace');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  const log = shell().getByRole('log', { name: 'Conversation' });
  const notes = page().locator('.doc-change');
  await expect(notes).toHaveCount(1);
  await expect(page().locator('.doc-change-new')).toContainText('terrace');
  await expect(log.locator('.msg.assistant').last()).not.toHaveText('Moved it.');
  await expect(notes.getByRole('button', { name: 'Keep this change' })).toHaveCount(0);
  await expect(log.locator('.msg.assistant').last()).toHaveText('Moved it.', { timeout: 15_000 });
  await expect(page().locator('.doc-change').getByRole('button', { name: 'Keep this change' })).toBeVisible();
});

test('a comment on chosen words, a link to another document, and Share all work in a document', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  fs.writeFileSync(file('Work/Venues.md'), '# Venues\n\nThe lodge, or the farm.\n');
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');

  // A comment: kept beside the document, its words marked in the page.
  await page().getByText('Arrive on the 12th').dblclick({ position: { x: 5, y: 8 } });
  await shell().getByRole('toolbar', { name: 'Chosen words' }).getByRole('button', { name: 'Comment' }).click();
  const composer = shell().getByRole('dialog', { name: 'New comment' });
  await composer.getByRole('textbox', { name: 'Comment' }).fill('Or the 11th?');
  await shell().keyboard.press('Enter');
  // With Mobius beside it the page has no room for a margin, so the count goes to the comment, under its words.
  await shell().getByRole('button', { name: '1 comment waiting' }).click();
  await expect(shell().getByRole('article', { name: /^Comment on “/ })).toContainText('Or the 11th?');
  await expect(page().locator('.note-commented')).toHaveCount(1);
  const kept = path.join(userData, 'workspace', 'docs', 'Work', '.comments', 'Offsite brief.json');
  await expect.poll(() => fs.existsSync(kept) && JSON.parse(fs.readFileSync(kept, 'utf8'))[0]?.text).toBe('Or the 11th?');

  // A link to another document, chosen by its name; it is kept as a plain Markdown link and opens that document.
  await page().getByText('Plan on the 13th').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(', see ');
  // Link is in the bar for chosen words, and in More always.
  await runTool(shell(), 'Add a link…');
  await shell().getByRole('combobox', { name: 'Link to' }).fill('venu');
  await expect(shell().getByRole('option', { name: /Venues/ })).toBeVisible();
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 }).toContain('- Plan on the 13th, see [Venues](Venues.md)');

  // Share: a copy saved in Exports.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Markdown' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite brief.md' })).toBeVisible();
  expect(fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite brief.md'), 'utf8')).toContain('[Venues](Venues.md)');

  await page().getByRole('link', { name: 'Venues' }).click();
  await expect(page()).toContainText('The lodge, or the farm.');
});

test('Review this in the Mobius panel switches to Review mode and sends the document in it', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start([says(['Two notes on the agenda.'])]);
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');
  await shell().getByRole('button', { name: 'Review this' }).click();
  await expect(shell().getByRole('button', { name: /^Mode: / })).toContainText('Review');
  await expect.poll(() => model!.requests.length).toBeGreaterThan(0);
  expect(JSON.stringify(model!.requests.at(-1))).toContain('Review mode.');
  // Review comments and suggests; the file is as it was.
  expect(fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toBe(BRIEF);
});

test('a document moves to another folder, goes to the Trash with Undo and comes back, and a folder is renamed', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  fs.mkdirSync(path.dirname(file('Home/Venues.md')), { recursive: true });
  fs.writeFileSync(file('Home/Venues.md'), '# Venues\n\nThe lodge, or the farm.\n');
  await start();
  const side = () => shell().getByRole('complementary', { name: 'Documents' });
  // A folder is renamed from its own ⋯, typed in place.
  await side().getByRole('button', { name: 'Folder options for Home' }).click();
  await shell().getByRole('menu', { name: 'Home' }).getByRole('menuitem', { name: 'Rename', exact: true }).click();
  await side().getByRole('textbox', { name: 'New name for Home' }).fill('Places');
  await side().getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(side().getByRole('region', { name: 'Places' })).toBeVisible();
  await expect.poll(() => fs.existsSync(file('Places/Venues.md'))).toBe(true);
  // A document moves to another folder from its menu.
  await side().getByRole('button', { name: 'Venues', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Venues' }).getByRole('menuitem', { name: 'Move to Work' }).click();
  await expect.poll(() => fs.existsSync(file('Work/Venues.md'))).toBe(true);
  await expect(side().getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Venues', exact: true })).toBeVisible();
  // Move to Trash asks nothing more: the Undo pill says what went and brings it back.
  await side().getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');
  await side().getByRole('button', { name: 'Offsite brief', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Offsite brief' }).getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect.poll(() => fs.existsSync(file('Work/Offsite brief.md'))).toBe(false);
  await shell().getByRole('status').filter({ hasText: 'Moved “Offsite brief” to the Trash' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.existsSync(file('Work/Offsite brief.md'))).toBe(true);
  expect(fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toBe(BRIEF);
  // Gone again, it waits in the Trash, where Put back returns it.
  await side().getByRole('button', { name: 'Offsite brief', exact: true }).click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Offsite brief' }).getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect.poll(() => fs.existsSync(file('Work/Offsite brief.md'))).toBe(false);
  const trash = side().getByRole('region', { name: 'Trash' });
  await trash.getByRole('button', { name: 'Trash', exact: true }).click();
  await expect(trash.getByRole('button', { name: 'Offsite brief', exact: true })).toHaveAccessibleDescription(/^From Work · \d+ days left$/);
  await trash.getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await shell().getByRole('menu', { name: 'Offsite brief' }).getByRole('menuitem', { name: 'Put back' }).click();
  await expect.poll(() => fs.existsSync(file('Work/Offsite brief.md'))).toBe(true);
  await expect(trash).toHaveCount(0);
});

test('Suggesting keeps typing and deleting as suggestions in the file, each accepted or rejected; Viewing only reads', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');
  const bar = () => barTools(shell());
  // How the document is worked on is in More; while Suggesting is on, the bar says so.
  await runTool(shell(), 'Suggest changes');
  await expect(shell().locator('.one-mode')).toHaveText('Suggesting');
  // Typed words are an added suggestion, kept in the file as CriticMarkup.
  await page().getByText('Plan on the 13th').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' or 14th');
  await expect(page().locator('ins.doc-suggest-add')).toHaveText(/or 14th/);
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 }).toMatch(/Plan on the 13th ?\{\+\+ ?or 14th\+\+\}/);
  // Deleted words stay, struck through.
  await page().getByText('Arrive on the 12th').click();
  await shell().keyboard.press('End');
  for (let i = 0; i < 4; i++) await shell().keyboard.press('Backspace');
  await expect(page().locator('del.doc-suggest-del')).toHaveText('12th');
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 }).toContain('Arrive on the {--12th--}');
  // Rejecting the removal puts the words back as they were.
  await page().locator('del.doc-suggest-del').click({ button: 'right' });
  await shell().getByRole('menu', { name: 'Edit' }).getByRole('menuitem', { name: 'Reject the removal' }).click();
  await expect(page().locator('del.doc-suggest-del')).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 }).toContain('- Arrive on the 12th\n');
  // Accept, under Review while suggestions wait, keeps the addition as ordinary text.
  await runTool(shell(), 'Accept all suggestions (1)');
  await expect(page().locator('ins.doc-suggest-add')).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 }).toContain('- Plan on the 13th or 14th\n');
  // Viewing: the page only reads, and the writing tools leave the tool row.
  await runTool(shell(), 'Just read');
  await expect(page()).toHaveAttribute('contenteditable', 'false');
  await expect(shell().locator('.one-mode')).toHaveText('Just reading');
  await expect(bar().getByRole('button')).toHaveCount(1);
  await expect(barShare(shell())).toBeVisible();
});

test('Page setup sets the paper and margins the page is as wide as and prints on, kept for the next document', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');
  await runTool(shell(), 'Page setup…');
  const sheet = shell().getByRole('dialog', { name: 'Page setup' });
  await sheet.getByRole('radiogroup', { name: 'Paper' }).getByRole('radio', { name: 'A4' }).click();
  await sheet.getByRole('radiogroup', { name: 'Orientation' }).getByRole('radio', { name: 'Portrait' }).click();
  await sheet.getByRole('radiogroup', { name: 'Margins' }).getByRole('radio', { name: 'Narrow' }).click();
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toHaveCount(0);
  // A4 is 794px wide; half an inch each side leaves 698px of text.
  await expect(editor()).toHaveAttribute('style', /--doc-text-w: 698px/);
  await expect.poll(() => editor().locator('style').evaluate((el) => el.textContent)).toBe('@page { size: A4 portrait; margin: 0.5in 0.5in; }');
  // Kept on this device: a new document is set up the same way.
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: 'New document', exact: true }).click();
  await expect.poll(() => fs.existsSync(file('Work/Untitled.md'))).toBe(true);
  await expect(editor()).toHaveAttribute('style', /--doc-text-w: 698px/);
});

test('a watermark set in Page setup lies behind the page, is kept at the end of the file, and goes to Word and back', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');
  await runTool(shell(), 'Page setup…');
  const sheet = shell().getByRole('dialog', { name: 'Page setup' });
  await sheet.getByRole('group', { name: 'Watermarks' }).getByRole('button', { name: 'Draft' }).click();
  await expect(sheet.getByRole('textbox', { name: 'Watermark (this document)' })).toHaveValue('DRAFT');
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 }).toMatch(/- Plan on the 13th\n\n<!-- watermark: DRAFT -->\n?$/);
  // Its own words, typed: Enter puts them in.
  await sheet.getByRole('textbox', { name: 'Watermark (this document)' }).fill('Board only');
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 }).toContain('<!-- watermark: Board only -->');
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(page().locator('.doc-watermark-words')).toHaveText('Board only');
  await expect(page().locator('.doc-watermark-chip')).toHaveText('Watermark: Board only');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-watermark.png') }); }
  // On paper, on every page.
  await shell().emulateMedia({ media: 'print' });
  await expect(page().locator('.doc-watermark-words')).toHaveCSS('position', 'fixed');
  await expect(page().locator('.doc-watermark-chip')).toBeHidden();
  await shell().emulateMedia({ media: 'screen' });

  // In Word, Word's own watermark; opened again, it comes back.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite brief.docx' })).toBeVisible();
  const word = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite brief.docx'));
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await chooser).setFiles({ name: 'Brief marked.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word });
  await expect.poll(() => (fs.existsSync(file('Work/Brief marked.md')) ? fs.readFileSync(file('Work/Brief marked.md'), 'utf8') : ''))
    .toContain('<!-- watermark: Board only -->');
  await expect(page().locator('.doc-watermark-words')).toHaveText('Board only');
  // None takes it off.
  await runTool(shell(), 'Page setup…');
  await shell().getByRole('dialog', { name: 'Page setup' }).getByRole('group', { name: 'Watermarks' }).getByRole('button', { name: 'None' }).click();
  await expect.poll(() => fs.readFileSync(file('Work/Brief marked.md'), 'utf8'), { timeout: 5000 }).not.toContain('watermark');
});

test('a caption is numbered in order down the page, numbered again when another goes before it, and goes to Word and back', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');
  await shell().waitForTimeout(600);
  const caption = async (after: string, words: string) => {
    await page().getByText(after).click();
    await shell().waitForTimeout(200);
    await runTool(shell(), 'Caption');
    await shell().keyboard.type(words);
  };
  await caption('Plan on the 13th', 'Three days in all');
  await expect(page().locator('.doc-caption')).toHaveAttribute('data-label', 'Figure 1: ');
  // One put in before it takes the first number, and the other moves on.
  await caption('for a few days', 'Why we go');
  await expect(page().locator('.doc-caption')).toHaveText(['Why we go', 'Three days in all']);
  await expect.poll(() => page().locator('.doc-caption').evaluateAll((els) => els.map((e) => e.getAttribute('data-label')))).toEqual(['Figure 1: ', 'Figure 2: ']);
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 })
    .toContain('for a few days.\n\n<!-- caption -->\nFigure 1: Why we go\n\n## Agenda');
  expect(fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toContain('- Plan on the 13th\n\n<!-- caption -->\nFigure 2: Three days in all');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-captions.png') }); }

  // In Word, its Caption style numbered by Word; opened again, the same.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite brief.docx' })).toBeVisible();
  const word = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite brief.docx'));
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await chooser).setFiles({ name: 'Brief captioned.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word });
  await expect.poll(() => (fs.existsSync(file('Work/Brief captioned.md')) ? fs.readFileSync(file('Work/Brief captioned.md'), 'utf8') : ''))
    .toContain('<!-- caption -->\nFigure 1: Why we go');
  await expect(page().locator('.doc-caption')).toHaveCount(2);
});

test('highlight, raised words, a page break, a symbol and today\'s date go in the page and the file, and page numbers and the title go on paper', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('Plan on the 13th');
  // The page settles once the file has been read; the caret goes to its end after that.
  await expect(page().locator('.doc-meta')).toContainText('words');
  await shell().waitForTimeout(600);
  await page().click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type('Bring ');
  // Highlight (Ctrl+Shift+H) and raised words (Ctrl+.), as Google Docs has them; ==, ^ in the file.
  await shell().keyboard.press('Control+Shift+h');
  await shell().keyboard.type('passports');
  await shell().keyboard.press('Control+Shift+h');
  await shell().keyboard.type(' and 10');
  await shell().keyboard.press('Control+.');
  await shell().keyboard.type('3');
  await shell().keyboard.press('Control+.');
  await shell().keyboard.type(' euros');
  await expect(page().locator('mark')).toHaveText('passports');
  await expect(page().locator('sup')).toHaveText('3');
  // Ctrl+Enter: the rest starts on a new page, a dashed line on screen.
  await shell().keyboard.press('Control+Enter');
  await expect(page().locator('.doc-page-break')).toHaveText('Page break');
  await shell().keyboard.type('Day two costs 40');
  // Symbol, in More: found by its name, Enter puts it at the caret. Then the date.
  await runTool(shell(), 'Symbol…');
  const symbols = shell().getByRole('dialog', { name: 'Insert a symbol' });
  await symbols.getByRole('textbox', { name: 'Find a symbol' }).fill('euro');
  await expect(symbols.getByRole('button', { name: 'euro', exact: true })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-symbol.png') }); }
  await symbols.getByRole('textbox', { name: 'Find a symbol' }).press('Enter');
  await expect(symbols).toHaveCount(0);
  await shell().keyboard.type(' on ');
  await shell().keyboard.press('Alt+Shift+d');
  const today = await shell().evaluate(() => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }));
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 })
    .toContain(`Bring ==passports== and 10^3^ euros\n\n<!-- page break -->\n\nDay two costs 40€ on ${today}`);
  // The symbol chosen comes first next time.
  await runTool(shell(), 'Symbol…');
  await expect(symbols.getByRole('group', { name: 'Used lately' }).getByRole('button', { name: 'euro', exact: true })).toBeVisible();
  await symbols.getByRole('button', { name: 'Done' }).click();

  // Page setup: the number at the foot on the right, the title at the top, neither on the first page.
  await runTool(shell(), 'Page setup…');
  const sheet = shell().getByRole('dialog', { name: 'Page setup' });
  await expect(sheet.getByRole('switch', { name: 'Not on the first page' })).toBeDisabled();
  await sheet.getByRole('radiogroup', { name: 'Page numbers' }).getByRole('radio', { name: 'Foot, right' }).click();
  await sheet.getByRole('switch', { name: 'The title at the top of each page' }).click();
  await sheet.getByRole('switch', { name: 'Not on the first page' }).click();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-page-setup.png') }); }
  await sheet.getByRole('button', { name: 'Done' }).click();
  const rule = () => editor().locator('style').evaluate((el) => el.textContent ?? '');
  await expect.poll(rule).toContain('@bottom-right { content: counter(page);');
  await expect.poll(rule).toContain('@top-center { content: "Offsite brief";');
  await expect.poll(rule).toContain('@page :first {');
  // The Word copy goes out with them (the parts are checked in docx.rs's tests).
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite brief.docx' })).toBeVisible();
  await page().locator('.doc-page-break').scrollIntoViewIfNeeded();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-marks-and-break.png') }); }
});

test('a footnote goes at the caret with its note at the end, a click on its number goes to it, and it goes to Word and back', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page().locator('.doc-meta')).toContainText('words');
  await shell().waitForTimeout(600);
  // Ctrl+Alt+F, as Word: the number at the caret, the caret in its note at the end.
  await page().getByText('for a few days').click();
  await shell().keyboard.press('End');
  await shell().keyboard.press('Control+Alt+f');
  await shell().keyboard.type('Three days, Tuesday to Thursday.');
  await expect(page().locator('sup[data-footnote]')).toHaveText(['1']);
  await expect(page().locator('p[data-footnote]')).toHaveText(['Three days, Tuesday to Thursday.']);
  // Footnote, in More: the next number.
  await page().getByText('Plan on the 13th').click();
  await shell().keyboard.press('End');
  await runTool(shell(), 'Footnote');
  await shell().keyboard.type('The room is booked from 9.');
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 })
    .toContain('for a few days.[^1]\n\n## Agenda\n\n- Arrive on the 12th\n- Plan on the 13th[^2]\n\n[^1]: Three days, Tuesday to Thursday.\n\n[^2]: The room is booked from 9.');
  // One put in between the two takes the second number, and the next moves on, as in Word.
  await page().getByText('Arrive on the 12th').click();
  await shell().keyboard.press('End');
  await shell().keyboard.press('Control+Alt+f');
  await shell().keyboard.type('Flights land at 7.');
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 })
    .toContain('- Arrive on the 12th[^2]\n- Plan on the 13th[^3]\n\n[^1]: Three days, Tuesday to Thursday.\n\n[^2]: Flights land at 7.\n\n[^3]: The room is booked from 9.');
  // A click on a number goes to its note.
  await page().locator('sup[data-footnote="1"]').click();
  await expect(page().locator('p[data-footnote="1"]')).toBeInViewport();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-footnotes.png') }); }

  // In Word they sit at the foot of the page; opened again, they come back as they were.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite brief.docx' })).toBeVisible();
  const word = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite brief.docx'));
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await chooser).setFiles({ name: 'Brief with notes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word });
  await expect.poll(() => (fs.existsSync(file('Work/Brief with notes.md')) ? fs.readFileSync(file('Work/Brief with notes.md'), 'utf8') : ''))
    .toContain('- Arrive on the 12th[^2]\n- Plan on the 13th[^3]\n\n[^1]: Three days, Tuesday to Thursday.\n\n[^2]: Flights land at 7.\n\n[^3]: The room is booked from 9.');
  await expect(page().locator('p[data-footnote]')).toHaveCount(3);
});

test('an equation is typed as LaTeX between dollar signs, shown as maths, and goes to Word and back', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page().locator('.doc-meta')).toContainText('words');
  await shell().waitForTimeout(600);
  // $$ and a space on an empty line: a box for the LaTeX of one on its own line, Ctrl+Enter puts it in.
  await page().getByText('for a few days').click();
  await shell().keyboard.press('End');
  await shell().waitForTimeout(200);
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('$$ ');
  await shell().getByRole('textbox', { name: 'Equation in LaTeX' }).fill('\\frac{a+b}{2}');
  await shell().keyboard.press('Control+Enter');
  await expect(page().locator('.doc-math-block math')).toHaveCount(1);
  // Typed between dollar signs, as in LaTeX: it turns into maths when the second one goes in. Money stays money.
  await page().getByText('Plan on the 13th').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' for $40 a head, so $n \\times 40$ in all');
  await expect(page().locator('.doc-math:not(.doc-math-block) math')).toHaveCount(1);
  await expect(page().getByRole('img', { name: 'Equation: n \\times 40' })).toBeVisible();
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 })
    .toContain('for a few days.\n\n$$\n\\frac{a+b}{2}\n$$\n\n## Agenda');
  expect(fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toContain('- Plan on the 13th for $40 a head, so $n \\times 40$ in all');
  // A click on one opens its LaTeX again; Escape leaves it as it was.
  await page().locator('.doc-math:not(.doc-math-block)').click();
  await expect(shell().getByRole('textbox', { name: 'Equation in LaTeX' })).toHaveValue('n \\times 40');
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('textbox', { name: 'Equation in LaTeX' })).toHaveCount(0);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-equations.png') }); }

  // In Word they are its own maths; opened again, they come back as LaTeX.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite brief.docx' })).toBeVisible();
  const word = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite brief.docx'));
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await chooser).setFiles({ name: 'Brief with maths.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word });
  await expect.poll(() => (fs.existsSync(file('Work/Brief with maths.md')) ? fs.readFileSync(file('Work/Brief with maths.md'), 'utf8') : ''))
    .toContain('$$\n\\frac{a+b}{2}\n$$');
  await expect(page().locator('.doc-math math')).toHaveCount(2);
});

test("a reviewed Word file opens with its tracked changes as suggestions and its comments, and goes back to Word with them", async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await chooser).setFiles(path.join(import.meta.dirname, '../../fixtures', 'reviewed.docx'));
  await expect(shell().getByRole('status').filter({ hasText: 'Opened reviewed.docx as a document, with its comment.' })).toBeVisible();
  // What Priya removed and added in Word are suggestions here, to accept or reject.
  await expect.poll(() => (fs.existsSync(file('Work/reviewed.md')) ? fs.readFileSync(file('Work/reviewed.md'), 'utf8') : '')).toContain('We meet on {--Friday--}{++Monday++} at the harbour hotel.');
  await expect(page().locator('del.doc-suggest-del')).toHaveText('Friday');
  await expect(page().locator('ins.doc-suggest-add')).toHaveText('Monday');
  // Her comment is the page's comment, about the same words, under her name.
  const kept = JSON.parse(fs.readFileSync(path.join(userData, 'workspace', 'docs', 'Work', '.comments', 'reviewed.json'), 'utf8')) as { quote: string; text: string; by: string }[];
  expect(kept).toMatchObject([{ quote: 'harbour hotel', text: 'Is the rate per night?', by: 'Priya Shah' }]);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'word-review.png') });

  // A reply under her comment (as the Comments panel keeps one), to go to Word as a reply in her thread.
  const keptAt = path.join(userData, 'workspace', 'docs', 'Work', '.comments', 'reviewed.json');
  const first = JSON.parse(fs.readFileSync(keptAt, 'utf8')) as { id: string }[];
  fs.writeFileSync(keptAt, JSON.stringify([...first, { id: 'r1', quote: 'harbour hotel', text: 'Per night, yes.', by: 'you', whenMs: 1796119260000, resolved: false, replyTo: first[0]!.id }]));

  // Back to Word: the suggestions are tracked changes again.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: /Saved to Exports\/.+\.docx/ })).toBeVisible();
  // Opened once more, the round trip kept them (the Word parts themselves are checked in docx.rs's tests).
  const exports = path.join(userData, 'workspace', 'Exports');
  const word = fs.readFileSync(path.join(exports, fs.readdirSync(exports).find((n) => n.endsWith('.docx'))!));
  const again = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await again).setFiles({ name: 'Back again.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word });
  await expect.poll(() => (fs.existsSync(file('Work/Back again.md')) ? fs.readFileSync(file('Work/Back again.md'), 'utf8') : '')).toContain('We meet on {--Friday--}{++Monday++} at the harbour hotel.');
  // Her comment went to Word with the suggestions, around the same words, and came back with the reply under it.
  await expect.poll(() => { const at = path.join(userData, 'workspace', 'docs', 'Work', '.comments', 'Back again.json'); return fs.existsSync(at) ? (JSON.parse(fs.readFileSync(at, 'utf8')) as unknown[]) : []; })
    .toMatchObject([{ id: 'w1', quote: 'harbour hotel', text: 'Is the rate per night?', by: 'Priya Shah' }, { quote: 'harbour hotel', text: 'Per night, yes.', by: 'You', replyTo: 'w1' }]);
});

test('a document shown beside stays as a piece in other apps, to read, and Open in Docs goes back to it', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: 'Offsite brief', exact: true }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Show beside' }).click();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  const piece = shell().getByRole('region', { name: 'Offsite brief, from Docs' });
  await expect(piece.getByText('Arrive on the 12th')).toBeVisible();
  // To read only: a document is written in Docs.
  await expect(piece.getByRole('textbox')).toHaveCount(0);
  // Open in Docs goes to it, and the piece is not shown twice beside it.
  await piece.getByRole('button', { name: 'Open in Docs' }).click();
  await expect(page()).toContainText('Arrive on the 12th');
  await expect(piece).toHaveCount(0);
});

test('asked to, Mobius shows a document beside the work, and it stays as the person\'s', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start([callsTool('show-doc', { path: 'docs/Work/Offsite brief.md' }), says(['The brief is beside you now.'])]);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Tasks');
  await shell().keyboard.press('Enter');
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Show me the offsite brief beside this');
  await composer.press('Enter');
  // Showing reads the document, so it asks as reading Docs does in this mode.
  await expect(shell().getByText('Mobius wants to show a document beside your work')).toBeVisible();
  await shell().getByRole('button', { name: 'Allow once' }).click();
  const piece = shell().getByRole('region', { name: 'Offsite brief, from Docs' });
  await expect(piece.getByText('Arrive on the 12th')).toBeVisible();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toHaveText('The brief is beside you now.', { timeout: 15_000 });
  await expect(piece).not.toHaveAttribute('data-mobius', /.*/);
});

test('with the new look off, the top bar’s tabs: View swaps the tools, a table brings the Table tab, and leaving the table goes back', async () => {
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: 'New document', exact: true }).click();
  await expect(page()).toBeVisible();
  await runTool(shell(), 'New look');
  const tabs = shell().getByRole('tablist', { name: 'Toolbar' });
  const format = shell().getByRole('toolbar', { name: 'Format' });
  // Home first, then View; Undo and Redo are pinned at the tools' start in every tab.
  await expect(tabs.getByRole('tab').locator('.bar-tab-label')).toHaveText(['Home', 'Insert', 'Layout', 'Review', 'View']);
  await expect(tabs.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
  await expect(shell().getByRole('group', { name: 'History' }).getByRole('button', { name: 'Undo' })).toBeVisible();
  await expect(format.getByRole('button', { name: 'Bold' })).toBeVisible();
  // View: the panels, Zoom and Window; Docs' own tools step aside but stay where they were.
  await tabs.getByRole('tab', { name: 'View', exact: true }).click();
  await expect(format).toBeHidden();
  await expect(shell().getByRole('group', { name: 'Zoom' })).toBeVisible();
  await expect(shell().getByRole('group', { name: 'History' }).getByRole('button', { name: 'Undo' })).toBeVisible();
  // Alt and the tab's letter choose it; the tab is remembered when Docs is opened again.
  await shell().keyboard.press('Alt+h');
  await expect(tabs.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
  await expect(format.getByRole('button', { name: 'Bold' })).toBeVisible();
  // A table: the Table tab comes after a divider and is chosen, with its rows and columns as buttons.
  await page().click();
  await expect(page()).toBeFocused();
  // The editor puts its selection back a moment after it takes the keyboard: the title was still chosen in it.
  await shell().waitForTimeout(100);
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type('Before the table');
  await expect(page()).toContainText('Before the table');
  await format.getByRole('button', { name: 'Table' }).click();
  await expect(page().locator('table')).toHaveCount(1);
  const table = tabs.getByRole('tab', { name: 'Table' });
  await expect(table).toHaveAttribute('aria-selected', 'true');
  await expect(table).toHaveAttribute('data-contextual', 'true');
  await shell().getByRole('toolbar', { name: 'Table' }).getByRole('button', { name: 'Row below' }).click();
  await expect(page().locator('table tr')).toHaveCount(4);
  // Out of the table, the Table tab goes and Home is back.
  await page().getByText('Before the table').click();
  await expect(table).toHaveCount(0);
  await expect(tabs.getByRole('tab', { name: 'Home' })).toHaveAttribute('aria-selected', 'true');
  await expect(format.getByRole('button', { name: 'Bold' })).toBeVisible();
  // Insert and Layout have their own tools.
  await tabs.getByRole('tab', { name: 'Insert', exact: true }).click();
  await expect(shell().getByRole('group', { name: 'Blocks' }).getByRole('button', { name: 'Divider' })).toBeVisible();
  await tabs.getByRole('tab', { name: 'Layout', exact: true }).click();
  await expect(shell().getByRole('group', { name: 'Page' }).getByRole('button', { name: 'Page setup…' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) {
    for (const t of ['Home', 'Insert', 'Layout', 'Review']) {
      await tabs.getByRole('tab', { name: t, exact: true }).click();
      await shell().waitForTimeout(400);
      await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `docs-${t.toLowerCase()}.png`) });
    }
  }
});

test('a document goes out as a Word file, and a Word file opens as a new document with its words and lists', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');
  // The title is centred from the toolbar: a comment on the line above it in the file, and Word keeps it centred.
  await page().locator('h1').click();
  await runTool(shell(), 'Align center');
  await expect(page().locator('h1')).toHaveCSS('text-align', 'center');
  const CENTRED = `<!-- align: center -->\n${BRIEF}`;
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toBe(CENTRED);
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite brief.docx' })).toBeVisible();
  const word = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite brief.docx'));
  expect(word.subarray(0, 2).toString()).toBe('PK');

  // Opened again from Word: a new document in the folder open now, named after the file.
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await chooser).setFiles({ name: 'Brief from Word.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word });
  // The page is made with its title and filled just after: wait for the words, not only the file.
  await expect.poll(() => (fs.existsSync(file('Work/Brief from Word.md')) ? fs.readFileSync(file('Work/Brief from Word.md'), 'utf8') : '')).toBe(CENTRED);
  await expect(page()).toContainText('Plan on the 13th');
  await expect(page().locator('h1')).toHaveCSS('text-align', 'center');
  await expect(page().locator('h2')).toHaveText(['Why we are going', 'Agenda']);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-word-opened.png') }); }
});

test('a table of contents lists the headings as links, and a click on one goes to its heading', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF.replace('## Why we are going', 'Contents below.\n\n## Why we are going'));
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await page().getByText('Contents below.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.press('Enter');
  await runTool(shell(), 'Table of contents');
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8'), { timeout: 5000 }).toContain('- [Why we are going](#why-we-are-going)\n- [Agenda](#agenda)');
  await page().getByRole('link', { name: 'Agenda' }).click();
  await expect.poll(() => page().evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest('h2')?.textContent ?? null)).toBe('Agenda');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-toc.png') }); }
});

test("words take a font, a size and a color from the toolbar, kept in the file and through a Word file", async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page().locator('.doc-meta')).toContainText('words');
  await shell().waitForTimeout(600);
  await page().click();
  await shell().keyboard.press('Control+End');
  await shell().keyboard.type('Then ');
  // Chosen with nothing selected, the look goes on what is typed next, as in Word.
  await runTool(shell(), 'Georgia');
  await runTool(shell(), '14 point');
  await shell().keyboard.type('arrive early');
  for (let i = 0; i < 'arrive early'.length; i++) await shell().keyboard.press('Shift+ArrowLeft');
  await shell().getByRole('toolbar', { name: 'Chosen words' }).getByRole('button', { name: 'Text color' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Dark red' }).click();
  const span = '<span style="color:#c00000; font-family:Georgia; font-size:14pt">arrive early</span>';
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toContain(`Then ${span}`);
  await expect(page().locator('.doc-words-look')).toHaveText('arrive early');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(300); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-words-look.png') }); }

  // Out to Word and back: the same look on the same words.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite brief.docx' })).toBeVisible();
  const word = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite brief.docx'));
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await chooser).setFiles({ name: 'Brief back.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word });
  await expect.poll(() => (fs.existsSync(file('Work/Brief back.md')) ? fs.readFileSync(file('Work/Brief back.md'), 'utf8') : '')).toContain(`Then ${span}`);
});

for (const [app, dir, words] of [['Docs', 'docs', 4], ['Notes', 'notes', 3]] as const) { // Docs counts the title's word too
  test(`choosing words in ${app} keeps every step when the page is drawn again in between`, async () => {
    fs.mkdirSync(path.join(userData, 'workspace', dir, 'Work'), { recursive: true });
    fs.writeFileSync(path.join(userData, 'workspace', dir, 'Work', 'Steps.md'), '# Steps\n\nWe go.\n');
    model = await startModel([]);
    mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
    await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
    await shell().keyboard.press('Control+k');
    await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
    await shell().keyboard.press('Enter');
    await shell().getByRole('button', { name: 'Steps', exact: true }).first().click();
    const text = shell().locator('.ProseMirror[contenteditable="true"]').first();
    await text.getByText('We go.').click();
    await shell().keyboard.press('End');
    await expect(text).toContainText(`${words - 1} words`);
    // The browser tells of a new selection a moment after making it, on a busy computer a long moment: held back here
    // until the count of what was typed has come in and the page was drawn again.
    await shell().evaluate(() => {
      const hold = (e: Event) => e.stopImmediatePropagation();
      window.addEventListener('selectionchange', hold, true);
      (window as unknown as { letGo: () => void }).letGo = () => window.removeEventListener('selectionchange', hold, true);
    });
    await shell().keyboard.type(' arrive');
    await shell().keyboard.press('Shift+ArrowLeft');
    await expect(text).toContainText(`${words} words`);
    await shell().evaluate(() => (window as unknown as { letGo: () => void }).letGo());
    await shell().keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => shell().evaluate(() => window.getSelection()?.toString())).toBe('ve');
  });
}

test('a folder is shared from its own menu in Docs and Knowledge, a shared one is marked, and its pages offer their history', async () => {
  for (const [p, text] of [['docs/Work/Plan.md', '# Plan\n\nShip it.\n'], ['docs/Home/List.md', '# List\n\nMilk.\n'], ['wiki/Team/Guide.md', '# Guide\n\nHow we work.\n']] as const) {
    fs.mkdirSync(path.dirname(path.join(userData, 'workspace', p)), { recursive: true });
    fs.writeFileSync(path.join(userData, 'workspace', p), text);
  }
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  // A Mobius server, stood in for: docs/Work is shared by this person already.
  await shell().evaluate(() => {
    const w = window as unknown as { shared: string[] };
    w.shared = [];
    Object.assign(window.mobius.serverSync!, {
      status: async () => ({ on: true, folders: ['docs', 'notes', 'wiki'] }),
      shares: async () => ({ shares: [{ id: 's1', folder: 'docs/Work', name: 'Work', role: 'owner' as const, from: '', server: 'https://sync.example' }] }),
      shareFolder: async (folder: string) => { w.shared.push(folder); return { id: `s${w.shared.length + 1}`, folder }; },
      versions: async () => ({ versions: [{ n: 1, at: Date.now() - 60_000, by: 'me', name: 'You', bytes: 17 }] }),
      version: async () => ({ text: '# Plan\n' }),
      activity: async () => ({ activity: [] }),
    });
  });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Docs');
  await shell().keyboard.press('Enter');
  const docsSide = shell().getByRole('complementary', { name: 'Documents' });

  // The shared folder carries the mark, and its menu manages who is in it; another folder offers Share….
  await expect(docsSide.getByRole('img', { name: 'Shared with people' })).toHaveCount(1);
  await docsSide.getByRole('button', { name: 'Folder options for Work' }).click();
  await expect(shell().getByRole('menuitem', { name: 'Invite people…' })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: 'People…', exact: true })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: 'Activity…' })).toBeVisible();
  await shell().keyboard.press('Escape');
  await expect(shell().getByRole('menuitem', { name: 'Activity…' })).toHaveCount(0);
  await docsSide.getByRole('button', { name: 'Folder options for Home' }).click();
  await shell().getByRole('menuitem', { name: 'Share…' }).click();
  await expect.poll(() => shell().evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(['docs/Home']);
  await expect(shell().getByRole('dialog', { name: /Invite to Home/ })).toBeVisible();
  await shell().getByRole('button', { name: 'Cancel' }).click();

  // A document in the shared folder offers its versions; one outside does not.
  await docsSide.getByRole('button', { name: /^Plan/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Version history…' }).click();
  await expect(shell().getByRole('dialog', { name: /Plan/ })).toBeVisible();
  await shell().keyboard.press('Escape');
  await docsSide.getByRole('button', { name: /^List/ }).click({ button: 'right' });
  await expect(shell().getByRole('menuitem', { name: 'Move to Trash' })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: 'Version history…' })).toHaveCount(0);
  await shell().keyboard.press('Escape');

  // Knowledge: a section of the wiki is shared the same way, which makes it a team's wiki.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Knowledge');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Section options for Team' }).click();
  await shell().getByRole('menuitem', { name: 'Share…' }).click();
  await expect.poll(() => shell().evaluate(() => (window as unknown as { shared: string[] }).shared)).toEqual(['docs/Home', 'wiki/Team']);
});

test('a Word table keeps its own column widths and table style in Docs, and goes back to Word in them', async () => {
  await start();
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await chooser).setFiles(path.join(import.meta.dirname, '../../fixtures', 'costs-table.docx'));
  const look = /<!-- table: widths (\d+) (\d+) (\d+); style LightGrid-Accent1 -->\n\| Item/;
  // Every page in Docs, read together (the file is named by the Word file's own title).
  const pages = () => { const dir = path.join(userData, 'workspace', 'docs'); return fs.existsSync(dir) ? (fs.readdirSync(dir, { recursive: true }) as string[]).filter((n) => n.endsWith('.md')).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')) : []; };
  await expect.poll(() => pages().filter((p) => look.test(p)).length).toBe(1);
  // The page shows the columns in their widths: the middle one widest, as in Word.
  const cols = page().locator('table col');
  await expect(cols).toHaveCount(3);
  const widths = await cols.evaluateAll((list) => list.map((c) => c.getBoundingClientRect().width));
  expect(widths[1]!).toBeGreaterThan(widths[0]! * 2);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'word-table.png') });

  // A cell changed in Docs, then back to Word and opened once more: the same widths and style came back.
  await page().getByRole('cell', { name: 'Chairs' }).click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' and desks');
  await expect.poll(() => pages().filter((p) => p.includes('Chairs and desks') && look.test(p)).length).toBe(1);
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: /Saved to Exports\/.+\.docx/ })).toBeVisible();
  const exports = path.join(userData, 'workspace', 'Exports');
  const word = fs.readFileSync(path.join(exports, fs.readdirSync(exports).find((n) => n.endsWith('.docx'))!));
  const again = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await again).setFiles({ name: 'Costs again.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word });
  await expect.poll(() => pages().filter((p) => p.includes('Chairs and desks') && look.test(p)).length).toBe(2);
});

test('a Word list keeps its letters and goes on counting after a paragraph, in Docs and back in Word', async () => {
  await start();
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  // Made with python-docx: Word's own List Number style, counting A., B. and going on to C. after a paragraph.
  await (await chooser).setFiles(path.join(import.meta.dirname, '../../fixtures', 'opening-steps.docx'));
  const first = /<!-- list: A\.[^\n]* -->\n1\. Check the doors\n2\. Count the till/;
  const later = /<!-- list: A\.[^\n]* -->\n3\. Unlock the front\n4\. Greet the first guest/;
  const pages = () => { const dir = path.join(userData, 'workspace', 'docs'); return fs.existsSync(dir) ? (fs.readdirSync(dir, { recursive: true }) as string[]).filter((n) => n.endsWith('.md')).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')) : []; };
  await expect.poll(() => pages().filter((p) => first.test(p) && later.test(p)).length).toBe(1);
  // Docs shows the letters, and the second list starts at C.
  const lists = page().locator('ol[data-counting="upper-alpha"]');
  await expect(lists).toHaveCount(2);
  await expect(lists.nth(1)).toHaveAttribute('start', '3');
  expect(await lists.first().evaluate((el) => getComputedStyle(el).listStyleType)).toBe('upper-alpha');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'word-lists.png') });

  // An item added in Docs, then back to Word and in again: the letters and the count came back.
  // The caret goes in the last item itself (a click before the page settles can leave it in the title).
  // The editor's own selection, not only the page's: a key pressed before the editor has heard of the click goes where
  // the cursor was before it (the title), and Enter there splits the title.
  const last = lists.nth(1).locator('li').last();
  const caretIn = () => shell().evaluate(() => {
    const view = document.querySelector('.doc-scroll .ProseMirror') as (Element & { editor?: { state: { selection: { $from: { parent: { textContent: string } } } } } }) | null;
    return view?.editor?.state.selection.$from.parent.textContent ?? '';
  });
  await expect(async () => {
    await last.click();
    expect(await caretIn()).toBe('Greet the first guest');
  }).toPass({ timeout: 10_000 });
  await shell().keyboard.press('End');
  await shell().keyboard.press('Enter');
  await shell().keyboard.type('Open the till');
  await expect.poll(() => pages().filter((p) => /\n5\. Open the till/.test(p) && later.test(p)).length).toBe(1);
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: /Saved to Exports\/.+\.docx/ })).toBeVisible();
  const exports = path.join(userData, 'workspace', 'Exports');
  const word = fs.readFileSync(path.join(exports, fs.readdirSync(exports).find((n) => n.endsWith('.docx'))!));
  const again = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await again).setFiles({ name: 'Opening again.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word });
  await expect.poll(() => pages().filter((p) => first.test(p) && later.test(p) && /\n5\. Open the till/.test(p)).length).toBe(2);
});

test('a Word file’s sections come through: landscape pages and columns show as section breaks in Docs and go back to Word', async () => {
  await start();
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  // Made with python-docx: upright pages, then landscape ones, upright again, then two columns on the same page.
  await (await chooser).setFiles(path.join(import.meta.dirname, '../../fixtures', 'report-sections.docx'));
  const sections = /below\.\n\n<!-- section break: landscape -->\n\nA wide table[^\n]*\n\n<!-- section break -->\n\nBack to upright[^\n]*\n\n<!-- section break: continuous; 2 columns -->\n\nShort notes/;
  const pages = () => { const dir = path.join(userData, 'workspace', 'docs'); return fs.existsSync(dir) ? (fs.readdirSync(dir, { recursive: true }) as string[]).filter((n) => n.endsWith('.md')).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')) : []; };
  await expect.poll(() => pages().filter((p) => sections.test(p)).length).toBe(1);
  // Docs shows each break, saying how its section differs.
  const breaks = page().locator('[data-section-break]');
  await expect(breaks).toHaveText(['Section break · Landscape pages', 'Section break', 'Section break · Same page · 2 columns']);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'word-sections.png') });

  // A new one from the Insert tab at the end: landscape pages again.
  const last = page().getByText('Short notes run in two columns here, as a newsletter does.');
  await expect(async () => {
    await last.click();
    expect(await shell().evaluate(() => {
      const at = document.getSelection()?.anchorNode;
      return ((at instanceof Element ? at : at?.parentElement)?.closest('p')?.textContent) ?? '';
    })).toContain('Short notes');
  }).toPass({ timeout: 10_000 });
  await shell().keyboard.press('End');
  await runTool(shell(), 'Landscape pages from here');
  await shell().keyboard.type('An appendix on its side.');
  const added = /Short notes[^\n]*\n\n<!-- section break: landscape -->\n\nAn appendix on its side\./;
  await expect.poll(() => pages().filter((p) => sections.test(p) && added.test(p)).length).toBe(1);

  // To Word and in again: every section came back.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: /Saved to Exports\/.+\.docx/ })).toBeVisible();
  const exports = path.join(userData, 'workspace', 'Exports');
  const word = fs.readFileSync(path.join(exports, fs.readdirSync(exports).find((n) => n.endsWith('.docx'))!));
  const again = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await again).setFiles({ name: 'Report again.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word });
  await expect.poll(() => pages().filter((p) => sections.test(p) && added.test(p)).length).toBe(2);
});

test('a Word table keeps its row shading and lines: shaded rows in Docs, and the same in Word again', async () => {
  await start();
  const chooser = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  // Made with python-docx: a dark header row, a pale South row and a green Total, with lines across only.
  await (await chooser).setFiles(path.join(import.meta.dirname, '../../fixtures', 'sales-shaded.docx'));
  const look = /<!-- table: fills 1F4E79 - EDF2F9 E2EFD9; borders rows -->\n\| Region/;
  const pages = () => { const dir = path.join(userData, 'workspace', 'docs'); return fs.existsSync(dir) ? (fs.readdirSync(dir, { recursive: true }) as string[]).filter((n) => n.endsWith('.md')).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')) : []; };
  await expect.poll(() => pages().filter((p) => look.test(p)).length).toBe(1);
  // Docs draws each row's fill behind its cells.
  const rows = page().locator('table tr');
  await expect(rows).toHaveCount(4);
  const fill = (i: number) => rows.nth(i).locator('th, td').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await fill(0)).toBe('rgb(31, 78, 121)');
  // Its words light on the dark header, as Word's automatic colour is.
  expect(await rows.nth(0).locator('th, td').first().evaluate((el) => getComputedStyle(el).color)).toBe('rgb(255, 255, 255)');
  expect(await fill(2)).toBe('rgb(237, 242, 249)');
  expect(await fill(3)).toBe('rgb(226, 239, 217)');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'word-table-shading.png') });

  // To Word and in again: the same fills and lines.
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: /Saved to Exports\/.+\.docx/ })).toBeVisible();
  const exports = path.join(userData, 'workspace', 'Exports');
  const word = fs.readFileSync(path.join(exports, fs.readdirSync(exports).find((n) => n.endsWith('.docx'))!));
  const again = shell().waitForEvent('filechooser');
  await runTool(shell(), 'Open a Word file…');
  await (await again).setFiles({ name: 'Sales again.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word });
  await expect.poll(() => pages().filter((p) => look.test(p)).length).toBe(2);
});

test('a word goal shows the count against it under the title, fills toward it, and comes off', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  const count = page().locator('.doc-meta-count');
  await expect(count).toHaveText(/^\d+ words$/);
  const words = Number((await count.textContent())!.split(' ')[0]);
  await runTool(shell(), 'Word goal…');
  const dialog = shell().getByRole('dialog', { name: 'Word goal' });
  await dialog.getByRole('textbox', { name: 'Words' }).fill('100');
  await dialog.getByRole('button', { name: 'Set goal' }).click();
  await expect(count).toHaveText(`${words} of 100 words`);
  await expect(count).toHaveAttribute('data-goal', 'under');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-word-goal.png') });
  // Met: a goal under the count.
  await runTool(shell(), 'Word goal…');
  await dialog.getByRole('textbox', { name: 'Words' }).fill(String(words - 1));
  await dialog.getByRole('button', { name: 'Set goal' }).click();
  await expect(count).toHaveAttribute('data-goal', 'met');
  // Remove goal puts the plain count back.
  await runTool(shell(), 'Word goal…');
  await dialog.getByRole('button', { name: 'Remove goal' }).click();
  await expect(count).toHaveText(`${words} words`);
  await expect(count).not.toHaveAttribute('data-goal');
});

test('a drawing (SVG) shows when its document is opened, and goes to Word as a picture', async () => {
  const drawing = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#cfe3f5"/><circle cx="120" cy="100" r="60" fill="#f0a13a"/></svg>';
  fs.mkdirSync(file('Work/Offsite brief files'), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief files/site.svg'), drawing);
  fs.writeFileSync(file('Work/Offsite brief.md'), `${BRIEF}\n![The site](Offsite%20brief%20files/site.svg)\n`);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: /^Offsite brief/ }).click();
  const picture = page().getByRole('img', { name: 'The site' });
  await expect.poll(() => picture.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(400);
  if (process.env.MOBIUS_SCREENS) { await picture.scrollIntoViewIfNeeded(); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-svg.png') }); }
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite brief.docx' })).toBeVisible();
  expect(fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite brief.docx')).toString('latin1')).toContain('word/media/image1.png');
});

/** A picture 400 by 200: blue at the left half, orange at the right. */
const TWO_HALVES = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="200" height="200" fill="#3a7bd5"/><rect x="200" width="200" height="200" fill="#f0a13a"/></svg>';
const MEETING = Array.from({ length: 12 }, (_, i) => `The team meets on day ${i + 1} to look at the sled and to plan the next run on the track.`).join(' ');

test('a table’s tools stand beside it, off the words above, wide and narrow', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), '# Offsite brief\n\nRevenue grew 13% to $412,000.\n\n| Quarter | Revenue |\n| --- | --- |\n| Q3 | $365,000 |\n| Q4 | $412,000 |\n\nAfter it.\n');
  await start();
  await resizeWindow(mobius!.app, 1440, 900);
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: /^Offsite brief/ }).click();
  const tools = shell().getByRole('toolbar', { name: 'Table' });
  const words = page().getByText('Revenue grew 13%');
  const clear = async () => {
    await page().getByText('$365,000').click();
    await expect(tools).toBeVisible();
    const bar = (await tools.boundingBox())!;
    // The words themselves, not the whole width of their paragraph.
    const line = await words.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return { right: b.right, top: b.top, bottom: b.bottom }; });
    expect(bar.x >= line.right || bar.y >= line.bottom || bar.y + bar.height <= line.top, JSON.stringify({ bar, line })).toBe(true);
    expect(bar.x + bar.width).toBeLessThanOrEqual(await shell().evaluate(() => window.innerWidth));
  };
  await clear();
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-table-tools.png') });
  await resizeWindow(mobius!.app, 900, 800);
  await expect.poll(() => shell().evaluate(() => window.innerWidth)).toBeLessThan(1000);
  // In a window this narrow the Mobius panel lies over the page: out of the way, as a person would put it.
  await shell().getByRole('button', { name: /Close Mobius/ }).click();
  await expect(shell().getByRole('complementary', { name: 'Agent' })).toBeHidden();
  await clear();
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-table-tools-narrow.png') });
});

test('a picture is cropped, sized and put beside the words, kept in the file, and goes to Word that way', async () => {
  fs.mkdirSync(file('Work/Offsite brief files'), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief files/halves.svg'), TWO_HALVES);
  fs.writeFileSync(file('Work/Offsite brief.md'), `# Offsite brief\n\n![Two halves](Offsite%20brief%20files/halves.svg)\n\n${MEETING}\n`);
  const kept = () => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8');
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: /^Offsite brief/ }).click();
  const picture = page().getByRole('img', { name: 'Two halves' });
  await expect.poll(() => picture.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(400);
  // A double-click opens the crop: the whole picture, with a grip on every side. The left half is dragged away.
  await picture.dblclick();
  const tools = shell().getByRole('toolbar', { name: 'Picture' });
  await expect(tools.getByRole('button', { name: 'Done' })).toBeVisible();
  const left = page().getByRole('slider', { name: 'Crop from the left side' });
  const grip = (await left.boundingBox())!, whole = (await picture.boundingBox())!;
  await shell().mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(whole.x + whole.width / 2, grip.y + 4, { steps: 5 });
  await shell().mouse.up();
  await expect(left).toHaveAttribute('aria-valuenow', '50');
  // The sides are moved with the arrows too.
  await page().getByRole('slider', { name: 'Crop from the top' }).focus();
  await shell().keyboard.press('Shift+ArrowDown');
  await shell().keyboard.press('Shift+ArrowDown');
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-picture-crop.png') });
  await shell().keyboard.press('Enter');
  await expect(page().getByRole('slider')).toHaveCount(0);
  await expect.poll(kept).toContain('<!-- picture: crop 50 10 0 0 -->\n![Two halves](Offsite%20brief%20files/halves.svg)');
  // Only the orange half is on the page now: 200 by 180 of it.
  const frame = page().locator('.doc-picture-frame');
  const box = (await frame.boundingBox())!;
  expect(Math.round((box.width / box.height) * 100)).toBe(Math.round((200 / 180) * 100));
  // Beside the words, and as wide as its corner is dragged to.
  await tools.getByRole('button', { name: 'Picture place' }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Right, words beside it' }).or(shell().getByRole('menuitem', { name: 'Right, words beside it' })).or(shell().getByRole('menuitemradio', { name: 'Right, words beside it' })).click();
  await expect.poll(kept).toContain('<!-- picture: width 40; crop 50 10 0 0; beside right -->');
  const words = (await page().locator('p').first().boundingBox())!, stands = (await frame.boundingBox())!;
  expect(stands.x).toBeGreaterThan(words.x + words.width / 2);
  expect(Math.abs(stands.y - words.y)).toBeLessThan(40);
  await shell().mouse.move(stands.x, stands.y + stands.height);
  await shell().mouse.down();
  await shell().mouse.move(stands.x + stands.width / 4, stands.y + stands.height, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(kept).toMatch(/<!-- picture: width (29|30|31)[.\d]*; crop 50 10 0 0; beside right -->/);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-picture-beside.png') });
  // Each is a step to undo.
  await shell().keyboard.press('Control+z');
  await expect.poll(kept).toContain('width 40; crop 50 10 0 0; beside right');
  // Esc puts back the crop it had.
  await frame.dblclick();
  await tools.getByRole('button', { name: 'Whole picture' }).click();
  await expect.poll(kept).toContain('<!-- picture: width 40; beside right -->');
  await shell().keyboard.press('Escape');
  await expect.poll(kept).toContain('width 40; crop 50 10 0 0; beside right');
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Export as Word (.docx)' }).click();
  await expect(shell().getByRole('status').filter({ hasText: 'Saved to Exports/Offsite brief.docx' })).toBeVisible();
  if (process.env.MOBIUS_SCREENS) fs.copyFileSync(path.join(userData, 'workspace', 'Exports', 'Offsite brief.docx'), path.join(process.env.MOBIUS_SCREENS, 'docs-picture.docx'));
});

test('a document slides back through time in its own page: what changed is marked, and going back can be undone', async () => {
  const was = '# Offsite plan\n\nWe meet on Friday.\n';
  const then = '# Offsite plan\n\nWe meet on Friday at noon.\n\nBring a coat.\n';
  const now = '# Offsite plan\n\nWe meet on Friday at noon.\n\nBring a coat.\n\n## Costs\n\nLunch is paid for.\n';
  fs.mkdirSync(path.dirname(file('Work/Offsite plan.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite plan.md'), now);
  const kept = file('.versions/Work/Offsite plan');
  fs.mkdirSync(kept, { recursive: true });
  const day = 86_400_000;
  fs.writeFileSync(path.join(kept, `${Date.now() - 3 * day}.md`), was);
  fs.writeFileSync(path.join(kept, `${Date.now() - day}.md`), then);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: 'Offsite plan', exact: true }).click();
  await expect(page()).toContainText('Lunch is paid for.');
  await page().click();
  await shell().keyboard.press('Control+Alt+Shift+H');
  const bar = editor().getByRole('group', { name: 'Back through time' });
  const past = editor().getByRole('document', { name: 'The document as it was' });
  await expect(bar.getByRole('status')).toContainText('Now');
  await expect(bar.getByRole('status')).toContainText('added “Costs”');

  // The slider has the keyboard: back a moment, and the page itself is as it was, with the words that came in marked.
  const slider = bar.getByRole('slider', { name: 'Moment' });
  await expect(slider).toBeFocused();
  await shell().keyboard.press('ArrowLeft');
  await expect(past).not.toContainText('Lunch is paid for.');
  await expect(bar.getByRole('status')).toContainText('Yesterday');
  await expect(past.locator('.past-new')).toHaveText([' at noon', 'Bring a coat.']);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-time.png') });
  await shell().keyboard.press('ArrowLeft');
  await expect(past).not.toContainText('Bring a coat.');
  await expect(slider).toHaveAttribute('aria-valuetext', /the first one kept/);
  // Looking changes nothing.
  expect(fs.readFileSync(file('Work/Offsite plan.md'), 'utf8')).toBe(now);

  // Escape is back at the page as it is; every version is still in the list too.
  await shell().keyboard.press('Escape');
  await expect(page()).toContainText('Lunch is paid for.');
  await shell().keyboard.press('Control+Alt+Shift+H');
  await bar.getByRole('button', { name: 'List' }).click();
  await expect(shell().getByRole('region', { name: 'History' }).getByRole('navigation', { name: 'Versions' }).getByRole('button')).toHaveCount(2);
  await shell().keyboard.press('Escape');

  await page().click();
  await shell().keyboard.press('Control+Alt+Shift+H');
  await expect(slider).toBeFocused();
  await shell().keyboard.press('Home');
  await bar.getByRole('button', { name: 'Go back to here' }).click();
  await expect(page()).not.toContainText('Bring a coat.');
  await expect.poll(() => fs.readFileSync(file('Work/Offsite plan.md'), 'utf8')).toBe(was);
  await shell().getByRole('status').filter({ hasText: 'Restored the version from' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.readFileSync(file('Work/Offsite plan.md'), 'utf8')).toBe(now);

  // Ctrl+Z does the same, exactly, straight after going back; Ctrl+Y goes back again.
  await expect(slider).toHaveCount(0);
  await shell().keyboard.press('Control+Alt+Shift+H');
  await expect(slider).toBeFocused();
  await shell().keyboard.press('Home');
  await bar.getByRole('button', { name: 'Go back to here' }).click();
  await expect(page()).toBeFocused();
  await expect.poll(() => fs.readFileSync(file('Work/Offsite plan.md'), 'utf8')).toBe(was);
  await shell().keyboard.press('Control+z');
  await expect(page()).toContainText('Lunch is paid for.');
  await expect.poll(() => fs.readFileSync(file('Work/Offsite plan.md'), 'utf8')).toBe(now);
  await expect(shell().getByRole('status').filter({ hasText: 'Restored the version from' })).toHaveCount(0);
  await shell().keyboard.press('Control+y');
  await expect.poll(() => fs.readFileSync(file('Work/Offsite plan.md'), 'utf8')).toBe(was);
});

test('Email in Share, with no mail account yet, opens Mail to add one', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('region', { name: 'Work' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page()).toContainText('We have been talking');
  await barShare(shell()).click();
  await expect(shell().getByRole('menuitem', { name: 'Email as Word' })).toHaveCount(0);
  await shell().getByRole('menuitem', { name: /^Email…/ }).click();
  await expect(shell().getByRole('button', { name: 'Add a mail account…' })).toBeVisible();
  await expect(shell().getByText('Add a mail account here, then choose Email again.')).toBeVisible();
});

/** Types in the open document while another program writes its file, so the person is asked which to keep. */
async function clash(): Promise<Locator> {
  await page().locator('h1').click();
  await shell().keyboard.press('End');
  await shell().evaluate(() => {
    const docs = window.mobius.docs!;
    const real = docs.save;
    (window as unknown as { releaseSave: () => void }).releaseSave = () => { docs.save = real; };
    docs.save = () => new Promise(() => {});
  });
  // Into the middle of the heading, which the other program replaces: changes to different words would be merged.
  await shell().keyboard.press('Control+ArrowLeft');
  await shell().keyboard.type('mine ');
  fs.writeFileSync(file('Work/Offsite brief.md'), '# Retreat\n\nFrom another program.\n');
  await shell().evaluate(() => (window as unknown as { releaseSave: () => void }).releaseSave());
  await shell().keyboard.press('End');
  await shell().keyboard.type('!');
  const ask = editor().getByRole('alert').filter({ hasText: 'changed somewhere else' });
  await expect(ask).toBeVisible();
  return ask;
}
const kept = async (): Promise<string[]> => shell().evaluate(async () => { const v = await window.mobius.docs!.versions!('Work/Offsite brief.md'); return Array.isArray(v) ? v.map((x) => x.content) : []; });

test('a document changed somewhere else while you type asks below the bar, and the text not chosen stays among its versions', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page().locator('h1')).toHaveText('Offsite brief');
  const clear = async (part: Locator) => {
    const [bar, box] = await Promise.all([shell().locator('.one-bar').boundingBox(), part.boundingBox()]);
    expect(box!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
  };
  // The field for a link stands in the same place.
  await page().locator('h1').click();
  await runTool(shell(), 'Add a link…');
  await expect(editor().locator('.doc-linkbar')).toBeVisible();
  await clear(editor().locator('.doc-linkbar'));
  await editor().locator('.doc-linkbar').getByRole('button', { name: 'Cancel' }).click();
  let ask = await clash();
  await clear(ask);
  await ask.getByRole('button', { name: 'Keep mine' }).click();
  await expect(ask).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toContain('# Offsite mine brief!');
  expect((await kept()).some((v) => v.includes('From another program.'))).toBe(true);
  // The other way round, moments later.
  ask = await clash();
  await ask.getByRole('button', { name: 'Use that version' }).click();
  await expect(ask).toHaveCount(0);
  await expect(page()).toContainText('From another program.');
  expect(fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toBe('# Retreat\n\nFrom another program.\n');
  expect((await kept()).some((v) => /^# Offsite mine briefmine !!/.test(v))).toBe(true);
});

test('closing the tab of a document that still asks which text to keep keeps what you typed beside it', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  await start();
  await shell().getByRole('complementary', { name: 'Documents' }).getByRole('button', { name: 'Offsite brief', exact: true }).click();
  await expect(page().locator('h1')).toHaveText('Offsite brief');
  await clash();
  await shell().keyboard.press('Control+w');
  const copies = () => fs.readdirSync(file('Work')).filter((f) => f.includes('(your version)'));
  await expect.poll(copies).toHaveLength(1);
  await expect.poll(() => fs.readFileSync(file(`Work/${copies()[0]}`), 'utf8')).toMatch(/^# Offsite mine brief! \(your version\)\n[^]*Plan on the 13th/);
  // The list tells the two apart.
  await expect.poll(() => shell().evaluate(async () => { const list = await window.mobius.docs!.list(); return Array.isArray(list) ? list.flatMap((nb) => nb.pages.map((p) => p.title)).sort() : []; })).toEqual(['Offsite mine brief! (your version)', 'Retreat']);
  expect(fs.readFileSync(file('Work/Offsite brief.md'), 'utf8')).toBe('# Retreat\n\nFrom another program.\n');
});

test('with the Desk on, a change of Mobius’s keeps its place in the page, a comment leaves the page in the middle, and the headings start with the title', async () => {
  fs.mkdirSync(path.dirname(file('Work/Offsite brief.md')), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  deskFrom(userData);
  model = await startModel([callsTool('files-edit', { path: 'docs/Work/Offsite brief.md', old: 'We have been talking for quite a while now about getting the whole team out of the office together for a few days.', new: 'We need a few days away, together, to plan next year.' }), says(['Made it shorter.'])]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Offsite brief');
  await shell().getByRole('option', { name: /^Offsite brief/ }).first().click();
  await expect(page()).toContainText('We have been talking');
  // The title is the first of the short lines, and the one in view.
  const lines = shell().getByRole('navigation', { name: 'On this page' });
  await expect(lines.getByRole('button')).toHaveText(['Offsite brief', 'Why we are going', 'Agenda']);
  await expect(lines.getByRole('button').first()).toHaveAttribute('aria-current', 'location');

  // What Mobius changes is marked where it is: its words stay in line with the page's, and the answers start there too.
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('make it shorter');
  await shell().keyboard.press('Enter');
  const added = page().locator('.doc-change-new');
  await expect(added).toContainText('We need a few days away', { timeout: 15_000 });
  const answers = page().locator('.doc-change').getByRole('group');
  await expect(answers.getByRole('button', { name: 'Keep this change' })).toBeVisible({ timeout: 15_000 });
  const wordsAt = (sel: string) => page().locator(sel).first().evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return Math.round([...r.getClientRects()].filter((b) => b.width > 0 && b.height > 0).reduce((x, b) => Math.min(x, b.left), 1e6)); });
  const line = await wordsAt('h2');
  expect(Math.abs((await wordsAt('.doc-change-new')) - line)).toBeLessThanOrEqual(1);
  expect(Math.abs((await wordsAt('.doc-change-old p')) - line)).toBeLessThanOrEqual(1);
  expect(Math.abs((await answers.boundingBox())!.x - line)).toBeLessThanOrEqual(2);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-desk-change.png') });
  await answers.getByRole('button', { name: 'Keep this change' }).click();
  await expect(page().locator('.doc-change')).toHaveCount(0);

  // A comment stands beside the page, which stays where it was.
  await shell().getByRole('complementary', { name: 'Agent' }).getByRole('button', { name: 'Hide', exact: true }).click();
  await resizeWindow(mobius.app, 1440, 900);
  await expect.poll(() => shell().evaluate(() => window.innerWidth)).toBeGreaterThan(1400);
  const text = page().getByText('Arrive on the 12th');
  // The page has taken the middle of the whole window.
  await expect.poll(async () => { const b = (await page().boundingBox())!; return Math.abs(b.x + b.width / 2 - 720); }).toBeLessThan(20);
  const before = (await text.boundingBox())!.x;
  await text.dblclick({ position: { x: 5, y: 8 } });
  await shell().getByRole('toolbar', { name: 'Chosen words' }).getByRole('button', { name: 'Comment' }).click();
  const box = shell().getByRole('dialog', { name: 'New comment' });
  await box.getByRole('textbox', { name: 'Comment' }).fill('Say it shorter?');
  await box.getByRole('button', { name: 'Add' }).click();
  const card = shell().getByRole('article', { name: /^Comment on/ });
  await expect(card).toBeVisible();
  expect(Math.abs((await text.boundingBox())!.x - before)).toBeLessThan(2);
  expect((await card.boundingBox())!.x).toBeGreaterThan(before + 200);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'docs-desk-comment.png') });
});

test('with many spaces the document’s menu has one row to move it, and typing a name finds the space', async () => {
  fs.mkdirSync(file('Work'), { recursive: true });
  fs.writeFileSync(file('Work/Offsite brief.md'), BRIEF);
  for (const name of ['Alder', 'Birch', 'Cedar', 'Elm', 'Fir', 'Hazel', 'Larch', 'Maple', 'Oak', 'Willow']) { fs.mkdirSync(file(name)); fs.writeFileSync(file(`${name}/About ${name}.md`), `# About ${name}\n`); }
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Offsite brief');
  await shell().getByRole('option', { name: /^Offsite brief/ }).first().click();
  await expect(page()).toContainText('We have been talking');
  await shell().getByRole('button', { name: 'File: Offsite brief' }).click();
  await expect(shell().getByRole('menuitem', { name: /^Move to / })).toHaveText(['Move to Trash']);
  await shell().getByRole('menuitem', { name: 'Move to…' }).click();
  const spaces = shell().getByRole('menu', { name: 'Move to', exact: true });
  await expect(spaces.getByRole('menuitem', { name: 'Alder' })).toBeVisible();
  await shell().keyboard.type('wil');
  await expect(spaces.getByRole('menuitem', { name: 'Willow' })).toBeFocused();
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.existsSync(file('Willow/Offsite brief.md'))).toBe(true);
});
