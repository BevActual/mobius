import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barTools, launch, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
const memory = () => path.join(userData, 'memory.md');
const shared = () => path.join(userData, 'workspace', 'wiki', 'Shared', 'Shared notes.md');

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-wiki-'));
  fs.writeFileSync(memory(), '# What Mobius remembers\n\n- Answers mail in the morning <!-- prefs · Mail -->\n- Vegetarian <!-- you · you added it -->\n');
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

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
}
async function openWiki(): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Knowledge');
  await shell().keyboard.press('Enter');
}
/** Notes' list, which has Knowledge's pages in it. */
const listed = () => shell().getByRole('complementary', { name: 'Notebooks' });
/** What Mobius remembers about the person, in Settings. */
async function openRemembered() {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('What Mobius remembers');
  await shell().getByRole('option', { name: /^What Mobius remembers, Settings/ }).click();
  return shell().getByRole('region', { name: 'What Mobius remembers' }).last();
}
async function openNotes(): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Notes');
  await shell().keyboard.press('Enter');
}
/** What looks across every page is in a section's menu. */
async function across(name: string | RegExp, section = 'Pages'): Promise<void> {
  await listed().getByRole('button', { name: `Section options for ${section}` }).click();
  await shell().getByRole('menuitem', { name }).click();
}
async function newPage(): Promise<void> {
  await listed().getByRole('button', { name: 'New, something else' }).click();
  await shell().getByRole('menuitem', { name: 'New page' }).click();
}

test('How I work is what Mobius remembers: what it learned is dashed until Keep, Not true forgets it, and both undo', async () => {
  await start();
  const page = await openRemembered();
  const learned = page.getByRole('listitem', { name: 'Answers mail in the morning, Mobius learned this' });
  await expect(learned).toHaveAttribute('data-proposed');
  await expect(learned).toContainText('From Mail');
  await expect(page.getByRole('listitem', { name: 'Vegetarian', exact: true })).not.toHaveAttribute('data-proposed');

  await learned.getByRole('button', { name: 'Keep' }).click();
  await expect(page.getByRole('listitem', { name: 'Answers mail in the morning', exact: true })).toBeVisible();
  await expect.poll(() => fs.readFileSync(memory(), 'utf8')).toContain('- Answers mail in the morning <!-- prefs · Mail · kept -->');
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(learned).toBeVisible();

  await learned.getByRole('button', { name: 'Not true' }).click();
  await expect(learned).toHaveCount(0);
  await expect.poll(() => fs.readFileSync(memory(), 'utf8')).not.toContain('Answers mail');
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(learned).toBeVisible();
  await expect.poll(() => fs.readFileSync(memory(), 'utf8')).toContain('- Answers mail in the morning <!-- prefs · Mail -->');

  // Edit first: your version is what is kept, and Undo puts Mobius's own words back to wait.
  await learned.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('textbox', { name: 'Line', exact: true }).fill('Answers mail after lunch');
  await page.getByRole('button', { name: 'Keep', exact: true }).click();
  await expect.poll(() => fs.readFileSync(memory(), 'utf8')).toContain('- Answers mail after lunch <!-- prefs · Mail · kept -->');
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(learned).toBeVisible();
  await expect.poll(() => fs.readFileSync(memory(), 'utf8')).toContain('- Answers mail in the morning <!-- prefs · Mail -->');

  // From the keyboard: Enter keeps it and the keyboard goes on to the next line; the arrows move between lines.
  await learned.focus();
  await shell().keyboard.press('Enter');
  await expect(page.getByRole('listitem', { name: 'Vegetarian', exact: true })).toBeFocused();
  await shell().keyboard.press('ArrowDown');
  await expect(page.getByRole('listitem', { name: 'Answers mail in the morning', exact: true })).toBeFocused();
});

test('what Mobius learned waits in the Inbox as one row; Look opens How I work, and once kept the row is gone', async () => {
  await start();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Agent');
  await shell().keyboard.press('Enter');
  await barTools(shell()).getByRole('button', { name: 'New chat' }).click();
  const desk = shell().getByRole('region', { name: 'Agent conversation' }).getByRole('region', { name: 'Desk' });
  const row = desk.getByRole('group', { name: 'Needs you' }).getByRole('button', { name: 'Mobius learned 1 thing about you: “Answers mail in the morning” · Keep it or say Not true' });
  await expect(row).toBeVisible();
  await row.click();
  const page = shell().getByRole('region', { name: 'What Mobius remembers' }).last();
  await page.getByRole('listitem', { name: 'Answers mail in the morning, Mobius learned this' }).getByRole('button', { name: 'Keep' }).click();
  await expect.poll(() => fs.readFileSync(memory(), 'utf8')).toContain('· kept -->');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Agent');
  await shell().keyboard.press('Enter');
  await expect(row).toHaveCount(0);
});

test('a line shared from How I work waits in Shared with this wiki: Edit, Keep, Decline, and Undo', async () => {
  await start();
  const mine = await openRemembered();
  await mine.getByRole('listitem', { name: 'Vegetarian', exact: true }).getByRole('button', { name: 'Share' }).click();
  await expect(mine.getByRole('status')).toContainText('Shared “Vegetarian”');
  await openNotes();
  const side = listed();
  await expect(side.getByRole('button', { name: /Suggested changes/ })).toContainText('1');
  await side.getByRole('button', { name: /Suggested changes/ }).click();
  const queue = shell().getByRole('region', { name: 'Suggested changes' });
  const change = queue.getByRole('listitem', { name: 'From your knowledge: Vegetarian' });
  await expect(change).toHaveAttribute('data-proposed');
  await change.getByRole('button', { name: 'Edit' }).click();
  await change.getByRole('textbox', { name: 'Edit the line' }).fill('Vegetarian, no fish');
  await change.getByRole('button', { name: 'Keep' }).click();
  await expect(queue.getByRole('status')).toContainText('Kept on Shared notes.');
  await expect.poll(() => fs.existsSync(shared()) && fs.readFileSync(shared(), 'utf8')).toContain('- Vegetarian, no fish');
  await queue.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(change).toBeVisible();
  await expect.poll(() => fs.readFileSync(shared(), 'utf8')).not.toContain('Vegetarian');
  await change.getByRole('button', { name: 'Decline' }).click();
  await expect(change).toHaveCount(0);
  await queue.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(change).toBeVisible();
});

test('a wiki page keeps its earlier versions from the checkpoints, and one can be put back', async () => {
  const page = path.join(userData, 'workspace', 'wiki', 'Pages', 'Team rules.md');
  fs.mkdirSync(path.dirname(page), { recursive: true });
  fs.writeFileSync(page, '# Team rules\n\nBuilds start on Mondays.\n');
  await start([says(['Noted.'])]);
  // A turn starts with a checkpoint of the workspace, so this version of the page is kept.
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('hello');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toContainText('Noted.');
  // The turn's checkpoints are taken in the background: wait until the turn has its end.
  await expect.poll(() => shell().evaluate(async () => {
    const m = (window as unknown as { mobius: { changes: { turns(c: string): Promise<{ ok: boolean; turns?: { end: string | null }[] }> } } }).mobius;
    const r = await m.changes.turns(window.localStorage.getItem('mobius.conversation') ?? '');
    return r.ok && (r.turns ?? []).some((t) => t.end !== null);
  }), { timeout: 15_000 }).toBe(true);
  fs.writeFileSync(page, '# Team rules\n\nBuilds start on Tuesdays.\n');
  await openWiki();
  await listed().getByRole('button', { name: /Team rules/ }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Tuesdays');
  await runTool(shell(), 'Versions');
  const versions = shell().getByRole('region', { name: 'Versions' });
  await versions.getByRole('listitem').first().getByRole('button').click();
  await expect(versions.getByLabel('That version')).toContainText('Builds start on Mondays.');
  await versions.getByRole('button', { name: 'Put this version back' }).click();
  await expect.poll(() => fs.readFileSync(page, 'utf8'), { timeout: 10_000 }).toContain('Mondays');
});

test('Links here, on the right, lists the pages that link to this one, and a click opens one', async () => {
  const dir = path.join(userData, 'workspace', 'wiki', 'Pages');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Team rules.md'), '# Team rules\n\nBuilds start on Mondays.\n');
  fs.writeFileSync(path.join(dir, 'Onboarding.md'), '# Onboarding\n\nRead the [Team rules](Team%20rules.md) first.\n');
  await start();
  await openWiki();
  await listed().getByRole('button', { name: /Team rules/ }).click();
  await runTool(shell(), 'Links here');
  const links = shell().getByRole('list', { name: 'Pages that link here' });
  await links.getByRole('button', { name: /Onboarding/ }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Read the');
});

test('in How I work a line can be added with its kind, changed and forgotten, in the same memory.md', async () => {
  fs.writeFileSync(memory(), '# What Mobius remembers\n\n- Likes boutique hotels <!-- prefs · Browser, June · kept -->\n- Rui runs the terrace venue <!-- people · Mail · kept -->\n- Uses metric units\n');
  await start();
  const page = await openRemembered();
  // How I work groups its lines by kind, each kind its own list: count them across the page.
  const lines = page;
  await expect(lines.getByRole('listitem')).toHaveCount(3);
  await expect(lines.getByRole('listitem', { name: 'Likes boutique hotels' })).toContainText('From Browser, June');
  await page.getByRole('textbox', { name: 'Add a line' }).fill('Ana and Ken fly from London');
  await page.getByRole('combobox', { name: 'Kind of line' }).selectOption('people');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect.poll(() => fs.readFileSync(memory(), 'utf8')).toContain('- Ana and Ken fly from London <!-- people · you added it -->');
  await lines.getByRole('listitem', { name: 'Rui runs the terrace venue' }).getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('textbox', { name: 'Line', exact: true }).fill('Rui runs the terrace venue; prefers email');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => fs.readFileSync(memory(), 'utf8')).toContain('- Rui runs the terrace venue; prefers email <!-- people · Mail · kept -->');
  await lines.getByRole('button', { name: 'Forget: Uses metric units' }).click();
  await expect.poll(() => fs.readFileSync(memory(), 'utf8')).not.toContain('metric');
});

test('what Mobius would like to remember waits in How I work until the person says Remember', async () => {
  await start([callsTool('memory-remember', { text: 'Prefers vegetarian options at team meals', category: 'prefs', source: 'Mail from Rui' }), says(['Noted.'])]);
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  await composer.fill('Remember that I prefer vegetarian options at team meals');
  await composer.press('Enter');
  await expect(shell().getByRole('log', { name: 'Conversation' })).toContainText('Prefers vegetarian options at team meals');
  const page = await openRemembered();
  const ask = page.getByRole('group', { name: 'Mobius would like to remember' });
  await expect(ask).toContainText('“Prefers vegetarian options at team meals”');
  await expect(ask).toContainText('Noticed in Mail from Rui');
  await ask.getByRole('button', { name: 'Remember' }).click();
  await expect(page.getByRole('listitem', { name: 'Prefers vegetarian options at team meals, Mobius learned this' })).toContainText('Mail from Rui');
  expect(fs.readFileSync(memory(), 'utf8')).toContain('- Prefers vegetarian options at team meals <!-- prefs · Mail from Rui -->');
});

test('Journey is gone from the apps: looking for it finds What Mobius remembers in Settings', async () => {
  await start();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Journey');
  await shell().getByRole('option', { name: /^How I work/ }).click();
  await expect(shell().getByRole('region', { name: 'What Mobius remembers' }).last()).toBeVisible();
});

test('the launcher finds a Knowledge page by its title from another app, and opens it', async () => {
  const dir = path.join(userData, 'workspace', 'wiki', 'Pages');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Team rules.md'), '# Team rules\n\nBuilds start on Mondays.\n');
  await start();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('team rules');
  await shell().getByRole('option', { name: /Team rules/ }).first().click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Builds start on Mondays.');
});

test('a Knowledge page can move to another folder and to the Trash, with Undo, Put back and Delete forever', async () => {
  const pages = path.join(userData, 'workspace', 'wiki', 'Pages');
  fs.mkdirSync(pages, { recursive: true });
  fs.mkdirSync(path.join(userData, 'workspace', 'wiki', 'Team'), { recursive: true });
  fs.writeFileSync(path.join(pages, 'Team rules.md'), '# Team rules\n\nBuilds start on Mondays.\n');
  fs.writeFileSync(path.join(pages, 'Old plan.md'), '# Old plan\n\nGone soon.\n');
  fs.writeFileSync(path.join(userData, 'workspace', 'wiki', 'Team', 'Rota.md'), '# Rota\n');
  fs.mkdirSync(path.join(userData, 'workspace', 'wiki', 'Projects'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'wiki', 'Projects', 'Kestrel.md'), '# Kestrel\n');
  await start();
  await openWiki();
  const side = listed();
  // Move to another folder, from the page's menu.
  await side.getByRole('button', { name: /Team rules/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Move to Team' }).click();
  await expect.poll(() => fs.existsSync(path.join(userData, 'workspace', 'wiki', 'Team', 'Team rules.md'))).toBe(true);
  await expect(side.getByRole('region', { name: 'Team' })).toContainText('Team rules');
  // Move to Trash, and Undo puts it back.
  await side.getByRole('button', { name: /Old plan/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect.poll(() => fs.existsSync(path.join(pages, 'Old plan.md'))).toBe(false);
  const trash = side.getByRole('region', { name: 'Trash' });
  await trash.getByRole('button', { name: 'Trash', exact: true }).click();
  await expect(trash).toContainText('30 days left');
  await expect(trash.getByRole('button', { name: 'Old plan', exact: true })).toBeVisible();
  await shell().getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.existsSync(path.join(pages, 'Old plan.md'))).toBe(true);
  await expect(trash).toHaveCount(0);
  // A project's memory page stays with its project: its menu has no Move or Trash, and Delete leaves it.
  await side.getByRole('button', { name: /^Kestrel$/ }).click({ button: 'right' });
  await expect(shell().getByRole('menuitem', { name: 'Open' })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: /Move to/ })).toHaveCount(0);
  await shell().keyboard.press('Escape');
  await side.getByRole('button', { name: /^Kestrel$/ }).focus();
  await shell().keyboard.press('Delete');
  expect(fs.existsSync(path.join(userData, 'workspace', 'wiki', 'Projects', 'Kestrel.md'))).toBe(true);
  // Delete from the keyboard (focus goes to a row beside it), then Put back from the Trash; then Delete forever.
  await side.getByRole('button', { name: /Old plan/ }).focus();
  await shell().keyboard.press('Delete');
  await expect(side.locator('button.list-row:focus')).toHaveCount(1);
  await trash.getByRole('button', { name: /Old plan/ }).click();
  await shell().getByRole('menuitem', { name: 'Put back' }).click();
  await expect.poll(() => fs.existsSync(path.join(pages, 'Old plan.md'))).toBe(true);
  // The Trash's own row goes once the list is read again: until then it is the only one of that name.
  await expect(trash).toHaveCount(0);
  await expect(side.getByRole('button', { name: /^Old plan$/ })).toHaveCount(1);
  await side.getByRole('button', { name: /^Old plan$/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Move to Trash' }).click();
  await trash.getByRole('button', { name: /Old plan/ }).click();
  await shell().getByRole('menuitem', { name: 'Delete forever' }).click();
  await expect(trash).toHaveCount(0);
  expect(fs.existsSync(path.join(pages, 'Old plan.md'))).toBe(false);
});

test('Knowledge finds words inside pages, links unlinked mentions, shows Recent changes and the Graph, and starts pages from a template', async () => {
  const dir = path.join(userData, 'workspace', 'wiki', 'Pages');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Team rules.md'), '# Team rules\n\nBuilds start on Mondays. Ask Priya Shah before a release.\n');
  fs.writeFileSync(path.join(dir, 'Onboarding.md'), '# Onboarding\n\nRead the [Team rules](Team%20rules.md) first, then meet Priya Shah.\n');
  fs.writeFileSync(path.join(dir, 'Priya Shah.md'), '# Priya Shah\n\nRuns releases.\n');
  fs.writeFileSync(path.join(dir, 'Garden.md'), '# Garden\n\nTomatoes in May.\n');
  await start();
  await openWiki();
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `knowledge-${name}.png`) });
  };
  const side = listed();

  // 1. Search reads the text: "Mondays" is in no title, so the page shows under In the text with its line.
  await shell().getByRole('searchbox', { name: 'Search notes' }).fill('mondays');
  const inText = side.getByRole('region', { name: 'Results' });
  await expect(inText.getByRole('button', { name: /Team rules/ })).toContainText('Builds start on Mondays');
  await shot('search');
  await inText.getByRole('button', { name: /Team rules/ }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Builds start');
  await shell().getByRole('searchbox', { name: 'Search notes' }).fill('');

  // 2. Unlinked mentions: Team rules and Onboarding name Priya Shah without a link; Link makes one, Undo takes it back.
  await side.getByRole('button', { name: /^Priya Shah$/ }).click();
  const mentions = shell().getByRole('region', { name: 'Unlinked mentions' });
  await expect(mentions.getByRole('button', { name: /^Team rules/ })).toBeVisible();
  await expect(mentions.getByRole('button', { name: /^Onboarding/ })).toBeVisible();
  await shot('mentions');
  await mentions.getByRole('button', { name: 'Link the mention on Team rules' }).click();
  await expect.poll(() => fs.readFileSync(path.join(dir, 'Team rules.md'), 'utf8')).toContain('Ask [Priya Shah](Priya%20Shah.md) before');
  await expect(mentions.getByRole('button', { name: /^Team rules/ })).toHaveCount(0);
  await expect(shell().getByRole('region', { name: 'Linked from' })).toContainText('Team rules');
  await mentions.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.readFileSync(path.join(dir, 'Team rules.md'), 'utf8')).toContain('Ask Priya Shah before');
  await expect(mentions.getByRole('button', { name: /^Team rules/ })).toBeVisible();

  // 3. Recent changes: the pages, newest first, under Today; a click opens one.
  await across('Recent changes');
  const recent = shell().getByRole('region', { name: 'Recent changes' });
  await expect(recent.getByRole('list', { name: 'Today' })).toContainText('Garden');
  await shot('recent');
  await recent.getByRole('button', { name: /Garden/ }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Tomatoes');

  // 4. Graph: a dot per page, a line per link; Enter on a dot opens its page.
  await across('Graph of the pages');
  const graph = shell().getByRole('group', { name: 'Pages and their links' });
  await expect(graph.getByRole('button')).toHaveCount(4);
  await expect(graph.locator('line')).toHaveCount(1);
  await expect(graph.getByRole('button', { name: 'Onboarding, 1 link' })).toBeVisible();
  await graph.getByRole('button', { name: 'Onboarding, 1 link' }).locator('circle').hover();
  await shot('graph');
  await graph.getByRole('button', { name: 'Onboarding, 1 link' }).focus();
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Read the');

  // 5. New page from a template: Meeting notes lays out the page with today's date.
  await newPage();
  await shell().getByRole('textbox', { name: 'Page title' }).fill('Planning');
  await shell().getByRole('radiogroup', { name: 'Start from' }).getByRole('radio', { name: 'Meeting notes' }).click();
  await shot('templates');
  await shell().getByRole('textbox', { name: 'Page title' }).press('Enter');
  await expect.poll(() => fs.existsSync(path.join(dir, 'Planning.md')) ? fs.readFileSync(path.join(dir, 'Planning.md'), 'utf8') : '').toContain('## Agenda');
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Decisions');
});

test('a Knowledge page says what it is about: an info box beside the text, kept in front matter, and pages listed by kind', async () => {
  const dir = path.join(userData, 'workspace', 'wiki', 'Pages');
  fs.mkdirSync(dir, { recursive: true });
  const SAM = '---\nkind: person\nabout: world\nfacts:\n  Role: Supplier contact\n  Works at: Veltro\n  Email: sam@example.com\n---\n\n# Sam Okafor\n\nRuns supply at Veltro.\n';
  fs.writeFileSync(path.join(dir, 'Sam Okafor.md'), SAM);
  fs.writeFileSync(path.join(dir, 'Veltro.md'), '# Veltro\n\nMakes battery cells.\n');
  await start();
  await openWiki();
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `knowledge-${name}.png`) });
  };
  const side = listed();

  // The info box shows the facts beside the text; the editor shows no front matter.
  await side.getByRole('button', { name: 'Sam Okafor', exact: true }).click();
  const box = shell().getByRole('complementary', { name: 'Info box' });
  await expect(box).toContainText('Person');
  await expect(box.getByRole('definition').filter({ hasText: 'Veltro' })).toBeVisible();
  await expect(box.getByRole('link', { name: 'sam@example.com' })).toBeVisible();
  const text = shell().getByRole('textbox', { name: 'Document text' });
  await expect(text).toContainText('Runs supply at Veltro.');
  await expect(text).not.toContainText('kind: person');
  await shot('infobox');

  // Typing in the page keeps the front matter as it was.
  await text.getByText('Runs supply at Veltro.').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Since 2024.');
  await expect.poll(() => fs.readFileSync(path.join(dir, 'Sam Okafor.md'), 'utf8')).toContain('Since 2024.');
  expect(fs.readFileSync(path.join(dir, 'Sam Okafor.md'), 'utf8').startsWith('---\nkind: person\nabout: world\nfacts:\n  Role: Supplier contact\n')).toBe(true);

  // Edit the box: a fact changed and one added go into the front matter.
  await box.getByRole('button', { name: 'Edit info box' }).click();
  await box.getByRole('textbox', { name: 'Role', exact: true }).fill('Head of supply');
  // The kind's usual facts not filled in yet are offered; Add a fact adds one of any name.
  await box.getByRole('textbox', { name: 'Phone', exact: true }).fill('+44 20 7946 0000');
  await box.getByRole('button', { name: 'Add a fact' }).click();
  await box.getByRole('textbox', { name: 'Fact 6 name' }).fill('Desk');
  await box.getByRole('textbox', { name: 'Desk', exact: true }).fill('Third floor');
  await box.getByRole('textbox', { name: 'Also known as' }).fill('Sam, S. Okafor');
  await shot('infobox-edit');
  await box.getByRole('button', { name: 'Done' }).click();
  await expect(box.getByRole('definition').filter({ hasText: 'Head of supply' })).toBeVisible();
  await expect(box).toContainText('Also known as Sam, S. Okafor');
  await expect.poll(() => fs.readFileSync(path.join(dir, 'Sam Okafor.md'), 'utf8')).toContain('  Phone: +44 20 7946 0000\n  Desk: Third floor\n');
  // The names are saved a moment after the facts.
  await expect.poll(() => fs.readFileSync(path.join(dir, 'Sam Okafor.md'), 'utf8')).toContain('aliases: [Sam, S. Okafor]');
  const saved = fs.readFileSync(path.join(dir, 'Sam Okafor.md'), 'utf8');
  expect(saved).toContain('  Role: Head of supply');
  expect(saved).not.toContain('Met:');
  expect(saved).toContain('Since 2024.');

  // A page with no box gets one from the toolbar, as the kind chosen; then it is listed by its kind.
  await side.getByRole('button', { name: 'Veltro', exact: true }).click();
  await runTool(shell(), 'Info box: Organization');
  await expect(box.getByRole('textbox', { name: 'What it does' })).toBeVisible();
  await box.getByRole('textbox', { name: 'What it does' }).fill('Battery cells');
  await box.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => fs.readFileSync(path.join(dir, 'Veltro.md'), 'utf8')).toMatch(/^---\nkind: organisation\nabout: world\nfacts:\n {2}What it does: Battery cells\n---\n\n# Veltro\n/);
  await across('Organizations');
  const list = shell().getByRole('region', { name: 'Organizations' });
  await expect(list.getByRole('button', { name: /Veltro/ })).toBeVisible();
  await shot('kinds');

  // A new page from the Person template starts with an empty box to fill in.
  await newPage();
  await shell().getByRole('textbox', { name: 'Page title' }).fill('Priya Shah');
  await shell().getByRole('radiogroup', { name: 'Start from' }).getByRole('radio', { name: 'Person' }).click();
  await shell().getByRole('textbox', { name: 'Page title' }).press('Enter');
  await expect(box.getByRole('textbox', { name: 'Works at' })).toBeVisible();
  await expect.poll(() => fs.existsSync(path.join(dir, 'Priya Shah.md')) ? fs.readFileSync(path.join(dir, 'Priya Shah.md'), 'utf8') : '').toContain('kind: person');
});

test('Knowledge links to pages not written yet: [[Name]] makes one, it shows red, a click writes it, and Wanted pages lists them', async () => {
  const dir = path.join(userData, 'workspace', 'wiki', 'Pages');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Sam Okafor.md'), '# Sam Okafor\n\nRuns supply at [Veltro](Veltro.md).\n');
  fs.writeFileSync(path.join(dir, 'Kestrel.md'), '# Kestrel\n\nThe battery project.\n');
  await start();
  await openWiki();
  const shot = async (name: string) => {
    if (!process.env.MOBIUS_SCREENS) return;
    await shell().waitForTimeout(400);
    await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `knowledge-${name}.png`) });
  };
  const side = listed();
  await side.getByRole('button', { name: 'Sam Okafor', exact: true }).click();
  const text = shell().getByRole('textbox', { name: 'Document text' });
  // A red link is drawn dotted; a written page's link is not.
  const dotted = (name: string) => expect(text.getByRole('link', { name })).toHaveCSS('text-decoration-style', 'dotted');
  const plain = (name: string) => expect(text.getByRole('link', { name })).not.toHaveCSS('text-decoration-style', 'dotted');
  // Veltro is linked but not written: its link is red.
  await dotted('Veltro');

  // [[Kestrel]] links the page of that name; [[Cell quote]] links one to write.
  await text.getByText('Runs supply at').click();
  await shell().keyboard.press('End');
  await shell().keyboard.type(' Works on [[Kestrel]] and the [[Cell quote]].');
  await expect.poll(() => fs.readFileSync(path.join(dir, 'Sam Okafor.md'), 'utf8')).toContain('Works on [Kestrel](Kestrel.md) and the [Cell quote](Cell%20quote.md).');
  await plain('Kestrel');
  await dotted('Cell quote');
  await shot('red-links');

  // Wanted pages lists both, with who wants them; Write it makes one and opens it.
  await across('Wanted pages (2)');
  const wanted = shell().getByRole('region', { name: 'Wanted pages' });
  await expect(wanted.getByRole('listitem')).toHaveCount(2);
  await expect(wanted.getByRole('listitem', { name: 'Veltro' })).toContainText('Linked from Sam Okafor');
  await shot('wanted');
  await wanted.getByRole('listitem', { name: 'Cell quote' }).getByRole('button', { name: 'Write it' }).click();
  await expect(text.getByRole('heading', { name: 'Cell quote' })).toBeVisible();
  expect(fs.existsSync(path.join(dir, 'Cell quote.md'))).toBe(true);

  // Back on Sam's page, a click on the red Veltro link writes that page too.
  await side.getByRole('button', { name: 'Sam Okafor', exact: true }).click();
  await plain('Cell quote');
  await text.getByRole('link', { name: 'Kestrel' }).click();
  await expect(text.getByRole('heading', { name: 'Kestrel' })).toBeVisible();
  await side.getByRole('button', { name: 'Sam Okafor', exact: true }).click();
  await text.getByRole('link', { name: 'Veltro' }).click();
  await expect(text.getByRole('heading', { name: 'Veltro' })).toBeVisible();
  await expect.poll(() => fs.existsSync(path.join(dir, 'Veltro.md'))).toBe(true);
  await listed().getByRole('button', { name: 'Section options for Pages' }).click();
  await expect(shell().getByRole('menuitem', { name: 'Recent changes' })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: /Wanted pages/ })).toHaveCount(0);
});

test('Knowledge facts carry numbered sources, and Check against sources has Mobius re-read them and date the check', async () => {
  const dir = path.join(userData, 'workspace', 'wiki', 'Pages');
  fs.mkdirSync(dir, { recursive: true });
  const page = (role: string, extra = '') => `---\nkind: person\nfacts:\n  Role: ${role}\n${extra}---\n\n# Sam Okafor\n\nSam is the ${role.toLowerCase()} at Veltro.[^1] Prefers calls on Tuesdays.[^2]\n\n[^1]: Mail · "Cell quote" · 2026-11-28\n[^2]: Notes · Veltro call · 2026-11-30\n`;
  fs.writeFileSync(path.join(dir, 'Sam Okafor.md'), page('Supplier contact'));
  const FILE = 'wiki/Pages/Sam Okafor.md';
  const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  await start([
    callsTool('files-write', { path: FILE, content: page('Head of supply', `checked: ${today}\n`).replace('Prefers calls on Tuesdays.[^2]', 'Prefers calls on Tuesdays.[^2] Moved to head of supply in December.[^3]').replace('\n[^2]: Notes', '\n[^3]: Mail · "New role" · 2026-12-01\n[^2]: Notes') }),
    says(['Sam is now head of supply; I cited the mail that says so.']),
  ]);
  await openWiki();
  await listed().getByRole('button', { name: 'Sam Okafor', exact: true }).click();
  const text = shell().getByRole('textbox', { name: 'Document text' });
  // Each source is a raised number in the text and a numbered line under it; a number goes to its line.
  await expect(text.locator('sup[data-footnote="1"]')).toBeVisible();
  await expect(text.locator('p[data-footnote="2"]')).toContainText('Notes · Veltro call');
  await text.locator('sup[data-footnote="2"]').click();
  await expect(text.locator('p[data-footnote="2"]')).toBeInViewport();
  expect(fs.readFileSync(path.join(dir, 'Sam Okafor.md'), 'utf8')).toBe(page('Supplier contact'));

  // Check against sources: Mobius gets the page and what to do; its fixes come back dashed, and the box says when.
  await runTool(shell(), 'Check against sources');
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: files.write' }).getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant').last()).toContainText('head of supply');
  expect(JSON.stringify(model!.requests[0]!.messages)).toContain(`Check the attached Knowledge page (${FILE})`);
  expect(JSON.stringify(model!.requests[0]!.messages)).toContain('Prefers calls on Tuesdays.[^2]');
  const box = shell().getByRole('complementary', { name: 'Info box' });
  await expect(box).toContainText('Head of supply');
  await expect(box).toContainText(/Checked \d+ \w{3}/);
  await expect(text.locator('p[data-footnote="3"]')).toContainText('New role');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'knowledge-sources.png') }); }
});

test('Mobius drafts Knowledge pages under From Mobius: dashed until Keep moves one into Pages, Discard sends one to the Trash', async () => {
  const dir = path.join(userData, 'workspace', 'wiki');
  fs.mkdirSync(path.join(dir, 'Pages'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Pages', 'Sam Okafor.md'), '# Sam Okafor\n\nWorks with [Veltro](Veltro.md).\n');
  const draft = (name: string, kind: string, line: string) => `---\nkind: ${kind}\nabout: world\nfacts:\n  Based in: Turin\n---\n\n# ${name}\n\n${line}[^1]\n\n[^1]: Mail · "Cell quote" · 2026-11-28\n`;
  await start([
    callsTool('files-write', { path: 'wiki/From Mobius/Veltro.md', content: draft('Veltro', 'organisation', 'Veltro makes battery cells.') }),
    callsTool('files-write', { path: 'wiki/From Mobius/Lena Marsh.md', content: draft('Lena Marsh', 'person', 'Lena runs the Turin plant.') }),
    says(['I drafted Veltro and Lena Marsh.']),
  ]);
  await openWiki();
  await listed().getByRole('button', { name: /^New pages/ }).click();
  const drafts = shell().getByRole('region', { name: 'New pages' });
  await drafts.getByRole('button', { name: 'Suggest pages' }).click();
  const log = shell().getByRole('log', { name: 'Conversation' });
  for (let i = 0; i < 2; i++) await log.getByRole('group', { name: 'Approval needed: files.write' }).first().getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant').last()).toContainText('I drafted');
  const asked = JSON.stringify(model!.requests[0]!.messages);
  expect(asked).toContain('Draft up to three new Knowledge pages');
  expect(asked).toContain('do not draft these): Sam Okafor.');

  // Both wait under New pages, not among the pages.
  await expect(drafts.getByRole('listitem')).toHaveCount(2);
  await expect(drafts.getByRole('listitem', { name: 'Veltro' })).toContainText('Organization');
  await expect(listed().getByRole('button', { name: 'Veltro', exact: true })).toHaveCount(0);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'knowledge-drafts.png') }); }

  // Open one: the page is dashed with Keep and Discard; Keep moves it to Pages, and Sam's red link is red no more.
  await drafts.getByRole('listitem', { name: 'Veltro' }).getByRole('button', { name: /Veltro/ }).click();
  const bar = shell().getByRole('status').filter({ hasText: 'Mobius drafted this page' });
  await expect(bar).toBeVisible();
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'knowledge-draft-page.png') }); }
  await bar.getByRole('button', { name: 'Keep' }).click();
  await expect.poll(() => fs.existsSync(path.join(dir, 'Pages', 'Veltro.md'))).toBe(true);
  expect(fs.existsSync(path.join(dir, 'From Mobius', 'Veltro.md'))).toBe(false);
  await expect(listed().getByRole('button', { name: 'Veltro', exact: true })).toBeVisible();

  // Discard the other: it goes to the Trash.
  await listed().getByRole('button', { name: /^New pages/ }).click();
  await drafts.getByRole('listitem', { name: 'Lena Marsh' }).getByRole('button', { name: 'Discard' }).click();
  await expect(drafts.getByRole('listitem')).toHaveCount(0);
  expect(fs.existsSync(path.join(dir, 'From Mobius', 'Lena Marsh.md'))).toBe(false);
});

test('a general-knowledge page is drafted from Wikipedia on demand, with the article cited and credited', async () => {
  const page = '---\nkind: place\nabout: general\nchecked: 2026-12-08\nfacts:\n  Country: Portugal\n---\n\n# Lisbon\n\nLisbon is the capital of Portugal.[^1]\n\n[^1]: Wikipedia · Lisbon · https://en.wikipedia.org/wiki/Lisbon\n\nText from Wikipedia, under CC BY-SA 4.0. Changed and shortened.\n';
  await start([
    callsTool('files-write', { path: 'wiki/From Mobius/Lisbon.md', content: page }),
    says(['I drafted Lisbon from Wikipedia.']),
  ]);
  await openWiki();
  await listed().getByRole('button', { name: /^New pages/ }).click();
  const drafts = shell().getByRole('region', { name: 'New pages' });
  const form = drafts.getByRole('form', { name: 'From Wikipedia' });
  await expect(form.getByRole('button', { name: 'Draft from Wikipedia' })).toBeDisabled();
  await form.getByRole('textbox', { name: 'Look up on Wikipedia' }).fill('Lisbon');
  await form.getByRole('button', { name: 'Draft from Wikipedia' }).click();
  const log = shell().getByRole('log', { name: 'Conversation' });
  await log.getByRole('group', { name: 'Approval needed: files.write' }).first().getByRole('button', { name: 'Allow once' }).click();
  await expect(log.locator('.msg.assistant').last()).toContainText('I drafted Lisbon');
  const asked = JSON.stringify(model!.requests[0]!.messages);
  expect(asked).toContain('https://en.wikipedia.org/wiki/Lisbon');
  expect(asked).toContain('CC BY-SA 4.0');
  expect(asked).toContain('about: general');
  // It waits under From Mobius like every page Mobius writes.
  await expect(drafts.getByRole('listitem', { name: 'Lisbon' })).toContainText('Place');
  await expect(form.getByRole('textbox', { name: 'Look up on Wikipedia' })).toHaveValue('');
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'knowledge-wikipedia.png') }); }
});

test('in a section shared with a team, Recent changes and the page say who changed it last', async () => {
  for (const [p, text] of [['Team/Guide.md', '# Guide\n\nHow we work.\n'], ['Team/Releases.md', '# Releases\n\nOn Thursdays.\n'], ['Pages/Garden.md', '# Garden\n\nTomatoes in May.\n']] as const) {
    fs.mkdirSync(path.dirname(path.join(userData, 'workspace', 'wiki', p)), { recursive: true });
    fs.writeFileSync(path.join(userData, 'workspace', 'wiki', p), text);
  }
  await start();
  // A Mobius server, stood in for: the Team section is shared, and Ann and this person have changed its pages.
  await shell().evaluate(() => {
    const now = Date.now();
    Object.assign(window.mobius.serverSync!, {
      status: async () => ({ on: true, folders: ['wiki'] }),
      shares: async () => ({ shares: [{ id: 's1', folder: 'wiki/Team', name: 'Team', role: 'edit' as const, from: 'Ann', server: 'https://sync.example' }] }),
      activity: async () => ({ activity: [
        { path: 'wiki/Team/Releases.md', gone: false, n: 4, at: Math.max(now - 4 * 60_000, new Date(now).setHours(0, 0, 0, 0) + 1000), by: 'me', name: 'You' },
        { path: 'wiki/Team/Guide.md', gone: false, n: 3, at: new Date(now).setHours(0, 0, 0, 0) - 12 * 3_600_000, by: 'a', name: 'Ann' },
        { path: 'wiki/Team/Guide.md', gone: false, n: 1, at: now - 3 * 86_400_000, by: 'me', name: 'You' },
      ] }),
    });
  });
  await openWiki();
  await across('Recent changes');
  const recent = shell().getByRole('region', { name: 'Recent changes' });
  await expect(recent.getByRole('button', { name: /^Guide/ })).toContainText('Team · Ann ·');
  await expect(recent.getByRole('button', { name: /^Releases/ })).toContainText('Team · You ·');
  // A page of one's own names nobody.
  await expect(recent.getByRole('button', { name: /^Garden/ })).toHaveText(/Pages · \d/);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'wiki-team-recent.png') }); }
  // The page says it too, under its text.
  await recent.getByRole('button', { name: /^Guide/ }).click();
  await expect(shell().getByLabel('Last changed')).toHaveText(/^Last changed by Ann · Yesterday, /);
  if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'wiki-team-page.png') }); }
});

test('a long page shows a numbered Contents box beside it, and a click brings that section into view', async () => {
  const dir = path.join(userData, 'workspace', 'wiki', 'Pages');
  fs.mkdirSync(dir, { recursive: true });
  const filler = (n: number) => Array.from({ length: n }, (_, i) => `Line ${i + 1} of this part, so the page runs long.`).join('\n\n');
  fs.writeFileSync(path.join(dir, 'Short.md'), '# Short\n\n## One\n\n## Two\n');
  fs.writeFileSync(path.join(dir, 'Ada Lovelace.md'), `# Ada Lovelace\n\n${filler(4)}\n\n## Early life\n\n${filler(12)}\n\n### School\n\n${filler(12)}\n\n## The Analytical Engine\n\n${filler(12)}\n\n## Legacy\n\n${filler(12)}\n`);
  await start();
  await openWiki();
  await listed().getByRole('button', { name: /Short/ }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Two');
  await expect(shell().getByRole('navigation', { name: 'Contents' })).toHaveCount(0);

  await listed().getByRole('button', { name: /Ada Lovelace/ }).click();
  const contents = shell().getByRole('navigation', { name: 'Contents' });
  await expect(contents.getByRole('listitem')).toHaveText(['1Early life', '1.1School', '2The Analytical Engine', '3Legacy']);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'wiki-contents-top.png') });
  const legacy = shell().getByRole('textbox', { name: 'Document text' }).getByRole('heading', { name: 'Legacy' });
  await expect(legacy).not.toBeInViewport();
  await contents.getByRole('button', { name: /Legacy/ }).click();
  await expect(legacy).toBeInViewport();
  await expect(contents).toBeInViewport();
  await shell().waitForTimeout(500);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'wiki-contents.png') });
});

test('Random page opens another of your pages, never the one open', async () => {
  const dir = path.join(userData, 'workspace', 'wiki', 'Pages');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'Team rules.md'), '# Team rules\n\nBuilds start on Mondays.\n');
  fs.writeFileSync(path.join(dir, 'Onboarding.md'), '# Onboarding\n\nWelcome aboard.\n');
  await start();
  await openWiki();
  await listed().getByRole('button', { name: /Team rules/ }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Mondays');
  await across('Open a page at random');
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Welcome aboard');
  await across('Open a page at random');
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('Mondays');
});
