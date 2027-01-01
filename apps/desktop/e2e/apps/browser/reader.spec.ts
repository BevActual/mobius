import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, showMobius, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { says, startModel, type ModelFixture } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-reader-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

/** The Browser's list, by its key, with Read later and the feeds in it. It goes when the page is pressed. */
const openList = async (shell: Page) => {
  const list = shell.getByRole('dialog', { name: 'Tabs' });
  if (!(await list.isVisible())) await shell.keyboard.press('Control+Shift+a');
  await expect(list).toBeVisible();
};
/** The list kept at the side, beside the posts. */
const keepList = async (shell: Page) => { await openList(shell); await shell.getByRole('button', { name: 'Keep it open at the side' }).click(); };

test('a link is kept as just its words, read with Mobius, and archived when done', async () => {
  model = await startModel([says(['Casa Amora: nine rooms in Príncipe Real, breakfast included.'])]);
  mobius = await launch(fixture.origin + '/', { userData, desk: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Reader');
  await shell.keyboard.press('Enter');

  const page = shell.getByRole('region', { name: 'Reader' });
  await page.getByRole('textbox', { name: 'Link to save' }).fill(`${fixture.origin}/casa-amora`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const article = page.getByRole('article', { name: 'Article' });
  await expect(article.getByRole('heading', { name: 'Casa Amora', level: 1 })).toBeVisible();
  await expect(article).toContainText('Nine rooms in Príncipe Real.');
  await expect(article).toContainText('Breakfast included.');
  await expect(article).not.toContainText('ignore()');
  // The article's own controls sit in the window's toolbar; when it was saved and how long it is, above its title.
  const bar = shell.getByRole('group', { name: 'Reader' });
  await expect(article).toContainText('Saved today · 1 min read');
  const file = path.join(userData, 'workspace', 'reading', 'Reading list', 'Casa Amora.md');
  const kept = fs.readFileSync(file, 'utf8');
  expect(kept).toContain(`(${fixture.origin}/casa-amora) · saved `);
  // The page's own heading is not repeated under the title.
  expect(kept.match(/Casa Amora/g)?.length).toBe(1);

  // Aa: larger text and a sepia page, remembered on this computer.
  await bar.getByRole('button', { name: 'Text and page' }).click();
  const look = shell.getByRole('dialog', { name: 'Text and page' });
  await look.getByRole('button', { name: 'Larger' }).click();
  await expect(article).toHaveAttribute('data-size', 'l');
  await look.getByRole('button', { name: 'Sepia' }).click();
  await expect(page).toHaveAttribute('data-theme', 'sepia');
  await look.press('Escape');
  await expect(look).toBeHidden();

  // Mobius reads along: the article goes with the request. Mobius has its own panel; Highlights waits in the inspector.
  // Reader is a mode of the Browser, where Mobius starts closed: open it first.
  await showMobius(shell);
  await shell.getByRole('button', { name: 'Summarize this' }).click();
  await expect(shell.getByRole('log', { name: 'Conversation' }).locator('.msg.assistant')).toContainText('breakfast included');
  expect(JSON.stringify(model.requests[0]!.messages)).toContain('Nine rooms in Príncipe Real.');

  // A passage selected and highlighted is marked in the article and listed under it.
  const passage = article.getByText('Breakfast included.');
  await passage.selectText();
  await passage.dispatchEvent('mouseup');
  await article.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: /Highlight/ }).click();
  await expect(article.locator('mark')).toHaveText('Breakfast included.');
  // Highlights collect in their own panel in the inspector, shown from the article's name.
  await shell.getByRole('group', { name: 'Pages' }).getByRole('button', { name: /^File: / }).click();
  await shell.getByRole('menuitemcheckbox', { name: 'Highlights' }).click();
  await expect(shell.getByRole('region', { name: 'Highlights' })).toContainText('Breakfast included.');
  await expect.poll(() => fs.readFileSync(file, 'utf8')).toContain('==Breakfast included.==');

  // A note on the highlight, from the bar over it: kept in the article's head, shown under it in Highlights, edited there.
  await article.locator('mark').click();
  await article.getByRole('toolbar', { name: 'Highlight' }).getByRole('button', { name: 'Add note' }).click();
  await article.getByRole('textbox', { name: 'Note on this highlight' }).fill('Ask about late check-out');
  if (process.env.MOBIUS_SCREENS) { await shell.waitForTimeout(300); await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'reader-note-bar.png') }); }
  await article.getByRole('textbox', { name: 'Note on this highlight' }).press('Enter');
  const highlightsPanel = shell.getByRole('region', { name: 'Highlights' });
  await expect(highlightsPanel.locator('.reader-hl-note')).toHaveText('Ask about late check-out');
  await expect.poll(() => fs.readFileSync(file, 'utf8')).toContain('<!-- note: {"on":"Breakfast included.","text":"Ask about late check-out"} -->');
  await expect(article).not.toContainText('late check-out');
  await highlightsPanel.getByRole('button', { name: 'Edit note' }).click();
  await highlightsPanel.getByRole('textbox', { name: 'Note on this highlight' }).fill('Late check-out: 1 pm');
  await highlightsPanel.getByRole('button', { name: 'Save note' }).click();
  await expect(highlightsPanel.locator('.reader-hl-note')).toHaveText('Late check-out: 1 pm');
  if (process.env.MOBIUS_SCREENS) await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'reader-note-panel.png') });
  await expect.poll(() => fs.readFileSync(file, 'utf8')).toContain('"text":"Late check-out: 1 pm"');

  // Ask Mobius about a passage: the message starts with it quoted, ready to finish.
  const other = article.getByText('Nine rooms in Príncipe Real.');
  await other.selectText();
  await other.dispatchEvent('mouseup');
  await article.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Ask Mobius' }).click();
  await expect(shell.getByRole('tab', { name: 'Mobius' })).toHaveCount(0);
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toHaveValue(/> Nine rooms in Príncipe Real\./);

  await bar.getByRole('button', { name: 'Done reading' }).click();
  await expect.poll(() => fs.existsSync(path.join(userData, 'workspace', 'reading', 'Archive', 'Casa Amora.md'))).toBe(true);
  await expect.poll(() => fs.existsSync(file)).toBe(false);
  await expect(bar.getByRole('button', { name: 'Done reading' })).toBeHidden();
  // Undo puts it back in the reading list; done again, it stays archived.
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.existsSync(file)).toBe(true);
  await expect(bar.getByRole('button', { name: 'Done reading' })).toBeVisible();
  await bar.getByRole('button', { name: 'Done reading' }).click();
  await expect.poll(() => fs.existsSync(file)).toBe(false);

  // The link field shows only when asked for while an article is open. A page that cannot be read says so.
  await expect(page.getByRole('textbox', { name: 'Link to save' })).toBeHidden();
  await bar.getByRole('button', { name: 'Save a link' }).click();
  await page.getByRole('textbox', { name: 'Link to save' }).fill(`${fixture.origin}/fav.png`);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('That page could not be saved');
});

test('a site is followed by its feed, and its posts open as articles in the reading list', async () => {
  mobius = await launch(fixture.origin + '/', { userData, desk: true, openMobius: false });
  const shell = mobius.shell;
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Reader');
  await shell.keyboard.press('Enter');

  // Feeds sit under Read later in the tabs panel; + follows a site, and Reader finds the feed its page names.
  await keepList(shell);
  await shell.getByRole('button', { name: 'Follow a site' }).click();
  const page = shell.getByRole('region', { name: 'Reader' });
  await page.getByRole('textbox', { name: 'Site or feed to follow' }).fill(`${fixture.origin}/blog`);
  await page.getByRole('button', { name: 'Follow', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Slow Travel', level: 1 })).toBeVisible();
  const posts = page.getByRole('list', { name: 'Posts' });
  await expect(posts.getByRole('listitem')).toHaveCount(2);
  await expect(posts.getByRole('listitem').first()).toContainText('Nine rooms in Príncipe Real.');
  const side = shell.getByRole('list', { name: 'Feeds' });
  await expect(side.getByRole('button', { name: 'Slow Travel, 2 new' })).toBeVisible();
  const kept = path.join(userData, 'workspace', 'reading', 'feeds.json');
  await expect.poll(() => fs.existsSync(kept) && fs.readFileSync(kept, 'utf8')).toContain(`"url": "${fixture.origin}/feed.xml"`);
  if (process.env.MOBIUS_SCREENS) { await shell.waitForTimeout(300); await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'reader-feed.png') }); }

  // A post opens as just its words, kept in the Reading list, and counts as read.
  await posts.getByRole('button', { name: /^Casa Amora/ }).click();
  const article = page.getByRole('article', { name: 'Article' });
  await expect(article.getByRole('heading', { name: 'Casa Amora', level: 1 })).toBeVisible();
  await expect(article).toContainText('Breakfast included.');
  expect(fs.existsSync(path.join(userData, 'workspace', 'reading', 'Reading list', 'Casa Amora.md'))).toBe(true);
  await expect(side.getByRole('button', { name: 'Slow Travel, 1 new' })).toBeVisible();
  await expect.poll(() => fs.readFileSync(kept, 'utf8')).toContain('"saved": "Reading list/Casa Amora.md"');

  // Back to the feed: the post read is marked; opening it again opens the same article, not a second copy.
  await side.getByRole('button', { name: 'Slow Travel, 1 new' }).click();
  await expect(posts.getByRole('listitem').first()).toHaveAttribute('data-read', 'true');
  await posts.getByRole('button', { name: /^Casa Amora/ }).click();
  await expect(article.getByRole('heading', { name: 'Casa Amora', level: 1 })).toBeVisible();
  expect(fs.readdirSync(path.join(userData, 'workspace', 'reading', 'Reading list'))).toEqual(['Casa Amora.md']);

  // Mark all as read, from the feed's page; Unfollow from its row's menu.
  await side.getByRole('button', { name: 'All feeds, 1 new' }).click();
  await shell.getByRole('group', { name: 'Reader' }).getByRole('button', { name: 'Mark all as read' }).click();
  await expect(page.getByText('Nothing new')).toBeVisible();
  await side.getByRole('button', { name: 'Slow Travel, 0 new' }).click({ button: 'right' });
  await shell.getByRole('menuitem', { name: 'Unfollow' }).click();
  await expect(side).toContainText('Follow a site and its new posts show here.');
  await expect.poll(() => fs.readFileSync(kept, 'utf8')).not.toContain('feed.xml');
});

test('feeds come in from another reader\'s OPML file and go out as one', async () => {
  mobius = await launch(fixture.origin + '/', { userData, desk: true, openMobius: false });
  const shell = mobius.shell;
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Reader');
  await shell.keyboard.press('Enter');
  await keepList(shell);
  await shell.getByRole('button', { name: 'Follow a site' }).click();
  const page = shell.getByRole('region', { name: 'Reader' });
  await expect(page.getByRole('textbox', { name: 'Site or feed to follow' })).toBeVisible();
  // Feedly's export: folders of outlines; the same feed twice is followed once, and its posts come as it is read.
  const opml = `<?xml version="1.0"?><opml version="1.0"><body><outline text="Travel"><outline type="rss" text="Slow Travel" xmlUrl="${fixture.origin}/feed.xml"/></outline>`
    + `<outline type="rss" text="Gone" xmlUrl="${fixture.origin}/missing.xml"/><outline type="rss" text="Slow Travel again" xmlUrl="${fixture.origin}/feed.xml"/></body></opml>`;
  await shell.locator('input[data-opml]').setInputFiles({ name: 'feedly.opml', mimeType: 'text/x-opml', buffer: Buffer.from(opml) });
  await expect(page.getByRole('status').filter({ hasText: 'Following 2 new feeds.' })).toBeVisible();
  const side = shell.getByRole('list', { name: 'Feeds' });
  await expect(side.getByRole('button', { name: 'Slow Travel, 2 new' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Posts' }).getByRole('listitem')).toHaveCount(2);
  // Again: nothing new to follow.
  await shell.locator('input[data-opml]').setInputFiles({ name: 'feedly.opml', mimeType: 'text/x-opml', buffer: Buffer.from(opml) });
  await expect(page.getByRole('status').filter({ hasText: 'You follow all 2 feeds in that file already.' })).toBeVisible();
  // Export feeds: an OPML file in Exports, for another reader.
  await shell.getByRole('group', { name: 'Reader' }).getByRole('button', { name: 'Export feeds' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved 2 feeds to Exports/Feeds.opml.' })).toBeVisible();
  const out = fs.readFileSync(path.join(userData, 'workspace', 'Exports', 'Feeds.opml'), 'utf8');
  expect(out).toContain(`xmlUrl="${fixture.origin}/feed.xml"`);
  expect(out).toContain('text="Slow Travel"');
});

/** A page as an earlier version left it on disk, saved a while ago. */
function savedBefore(list: string, title: string, daysAgo: number): void {
  const dir = path.join(userData, 'workspace', 'reading', list);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${title}.md`);
  fs.writeFileSync(file, `# ${title}\n\n[example.com](https://example.com/${encodeURIComponent(title)}) · saved 2026-12-01 · 1 min read\n\n---\n\nThe words of ${title}.\n`);
  const then = new Date(Date.now() - daysAgo * 86_400_000);
  fs.utimesSync(file, then, then);
}

test('pages saved in an earlier version are found by name before the Browser is opened, whatever list they are in', async () => {
  savedBefore('Reading list', 'Harbour ferries', 3);
  savedBefore('Reading', 'Made-up reading', 5);
  mobius = await launch(fixture.origin + '/', { userData, desk: true, openMobius: false });
  const shell = mobius.shell;
  // Started again in Notes, so nothing of the Browser's has been read: its list loads when it is first opened.
  await shell.evaluate(() => localStorage.setItem('mobius.split.panes', JSON.stringify(['notes', null])));
  await shell.reload();
  await expect(shell.locator('[data-platform][data-app="notes"]')).toBeVisible();
  const find = shell.getByRole('combobox', { name: 'Find apps, pages and commands' });
  for (const title of ['Harbour ferries', 'Made-up reading']) {
    await shell.keyboard.press('Control+k');
    await find.fill(title);
    await expect(shell.getByRole('option', { name: new RegExp(`^${title}`) }).first()).toBeVisible();
    await shell.keyboard.press('Escape');
    await expect(find).toBeHidden();
  }
  await shell.keyboard.press('Control+k');
  await find.fill('Made-up reading');
  await shell.getByRole('option', { name: /^Made-up reading/ }).first().click();
  await expect(shell.getByRole('article', { name: 'Article' })).toContainText('The words of Made-up reading.');
});

test('Read later lists every page saved in an earlier version, and leaves out the finished ones', async () => {
  for (let n = 1; n <= 13; n++) savedBefore('Reading list', `Saved page ${n}`, n);
  savedBefore('Reading', 'Made-up reading', 30);
  savedBefore('Archive', 'Finished page', 1);
  mobius = await launch(fixture.origin + '/', { userData, desk: true, openMobius: false });
  const shell = mobius.shell;
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Reader');
  await shell.keyboard.press('Enter');
  // The newest opens by itself, and the panel lists the rest: twelve at first, then all of them.
  await expect(shell.getByRole('article', { name: 'Article' })).toContainText('The words of Saved page 1.');
  await keepList(shell);
  const later = shell.getByRole('list', { name: 'Read later' });
  await expect(later.getByRole('listitem')).toHaveCount(12);
  await shell.getByRole('button', { name: 'Show all 14' }).click();
  await expect(later.getByRole('listitem')).toHaveCount(14);
  await expect(later).not.toContainText('Finished page');
  await later.getByRole('button', { name: 'Made-up reading' }).click();
  await expect(shell.getByRole('article', { name: 'Article' })).toContainText('The words of Made-up reading.');
  if (process.env.MOBIUS_SCREENS) await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'read-later-all.png') });
});

test('with nothing left in the Reading list, a page saved in another list still opens', async () => {
  savedBefore('Reading', 'Made-up reading', 5);
  mobius = await launch(fixture.origin + '/', { userData, desk: true, openMobius: false });
  const shell = mobius.shell;
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Reader');
  await shell.keyboard.press('Enter');
  await keepList(shell);
  await expect(shell.getByRole('list', { name: 'Read later' })).toContainText('Made-up reading');
  await expect(shell.getByRole('article', { name: 'Article' })).toContainText('The words of Made-up reading.');
});
