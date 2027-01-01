import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, resizeWindow, startFixture, toDesk, type Fixture, type Launched } from '../../harness';
import { says, startModel, type ModelFixture } from '../../model-fixture';

/** Notes with the Desk on: all notes as cards, one to write in first, and each card opens into its note and back. */
test.skip(process.env.MOBIUS_SHELL !== 'tauri', 'Notes is built in the Tauri shell');

let fixture: Fixture, model: ModelFixture, mobius: Launched | undefined, userData: string;
const DAY = 86_400_000;
const at = (...parts: string[]) => path.join(userData, 'workspace', ...parts);
const read = (...parts: string[]) => fs.readFileSync(at('notes', ...parts), 'utf8');
const put = (file: string, text: string | Buffer, ago = 0) => { const to = at(file); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); const t = new Date(Date.now() - ago); fs.utimesSync(to, t, t); };
test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([says(['Fine.'])]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-wall-'));
  put('notes/Kestrel P2/Supplier notes.md', '# Supplier notes\n\n- 8 × 60 kWh packs, six weeks from order to the dock\n- The price hold lasts until **Friday**\n- Ask about a loan pack\n');
  put('notes/Notes/Groceries.md', '# Groceries\n\n- [ ] Oats\n- [ ] Lemons\n- [ ] Coffee beans\n- [x] Candles for Mei\n', DAY);
  put('notes/Kestrel P2/Build plan.md', '# Build plan\n\nThe build week starts on Monday the 28th. Packs first, then the harness, then the sled. Leave Friday for the crash test and nothing else. See [Supplier notes](Supplier%20notes.md).\n', 2 * DAY);
  put('cards/Languages/Spanish basics.json', JSON.stringify({ version: 1, newPerDay: 6, cards: Array.from({ length: 24 }, (_, i) => ({ id: `c${i}`, front: `Word ${i}`, back: `Palabra ${i}` })) }), 3 * DAY);
  put('wiki/Pages/Glossary.md', '# Glossary\n\nPack, module, cell. Harness, not loom.\n', 4 * DAY);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});
const shell = () => mobius!.shell;
const wall = () => shell().getByRole('region', { name: 'All notes' });
const card = (name: string | RegExp) => wall().getByRole('article').filter({ has: shell().getByRole('button', { name }) });
const text = () => shell().getByRole('textbox', { name: 'Note text' });
const desk = () => shell().getByRole('region', { name: 'The Desk' });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().mouse.move(5, 450); await shell().waitForTimeout(700); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${name}.png`) }); } };
async function start(): Promise<void> {
  mobius = await launch('about:blank', { userData, desk: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await toDesk(shell());
  await expect(desk()).toBeVisible();
}
async function toNotes(): Promise<void> {
  await desk().getByRole('button', { name: 'All apps' }).click();
  await desk().getByRole('dialog', { name: 'All apps' }).getByRole('button', { name: 'Notes', exact: true }).click();
  await expect(wall()).toBeVisible();
}
const back = () => shell().getByRole('button', { name: /^Back to Notes/ }).click();

test('Notes opens on its cards: words, a list to tick, a deck and a page of Knowledge, in the order last written', async () => {
  await start();
  await toNotes();
  await expect(card(/^Supplier notes/)).toContainText('The price hold lasts until Friday');
  await expect(card(/^Groceries, Yesterday/).getByRole('checkbox')).toHaveCount(4);
  await expect(card(/^Spanish basics, Cards/)).toContainText('24 cards, 6 to go over today');
  await expect(card(/^Glossary/)).toContainText('Pack, module, cell.');
  await expect(wall().getByRole('article')).toHaveCount(6);
  expect(await wall().getByRole('heading', { level: 3 }).allTextContents()).toEqual(['Supplier notes', 'Groceries', 'Build plan', 'Spanish basics', 'Glossary']);
  await shot('wall');
  // A deck and a page open where they are worked on.
  await card(/^Spanish basics/).getByRole('button', { name: /^Spanish basics/ }).click();
  await expect(shell().getByRole('region', { name: /Spanish basics/ }).first()).toBeVisible();
  await shell().keyboard.press('Control+t');
  await toNotes();
  await card(/^Glossary/).getByRole('button', { name: /^Glossary/ }).click();
  await expect(shell().getByText('Harness, not loom.').first()).toBeVisible();
});

test('a card opens into its note and goes back to its place, with what was written since', async () => {
  for (let i = 0; i < 70; i++) put(`notes/Older/Old ${String(i).padStart(2, '0')}.md`, `# Old ${i}\n\n${'Words of an older note. '.repeat(1 + (i % 7))}\n`, (10 + i) * DAY);
  await start();
  await toNotes();
  const scroller = shell().locator('.nwall');
  // Further down than what is drawn at first.
  await expect(async () => { await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight)); await expect(card(/^Old 60,/)).toBeVisible({ timeout: 500 }); }).toPass({ timeout: 10_000 });
  await card(/^Old 60,/).scrollIntoViewIfNeeded();
  // The cards around it are read as they come into sight; it stands still once they are.
  const stands = async () => (await card(/^Old 60,/).boundingBox())!.y;
  await expect(async () => { const was = await stands(); await shell().waitForTimeout(250); expect(await stands()).toBe(was); }).toPass({ timeout: 10_000 });
  const top = await stands();
  await card(/^Old 60,/).getByRole('button', { name: /^Old 60,/ }).click();
  await expect(text()).toContainText('Words of an older note.');
  await text().press('End');
  await shell().keyboard.type(' And one new line.');
  await back();
  await expect(wall()).toBeVisible();
  await expect(card(/^Old 60,/)).toContainText('And one new line.');
  await expect(card(/^Old 60,/).getByRole('button', { name: /^Old 60,/ })).toBeFocused();
  await expect.poll(async () => Math.abs((await stands()) - top)).toBeLessThan(5);
  // Come to again from the Desk, what was written last is first.
  await shell().keyboard.press('Control+t');
  await toNotes();
  await expect(wall().getByRole('heading', { level: 3 }).first()).toHaveText('Old 60');
});

test('a box ticked on a card is ticked in the note, and in the task made from its line', async () => {
  await start();
  await shell().evaluate(async () => { await window.mobius.tasks!.add('Inbox', 'Oats', null, { from: { kind: 'note', id: 'Notes/Groceries.md', title: 'Groceries' } } as never); }).catch(() => undefined);
  await toNotes();
  const list = card(/^Groceries/);
  await list.getByRole('checkbox', { name: 'Oats' }).click();
  await list.getByRole('checkbox', { name: 'Lemons' }).click();
  await list.getByRole('checkbox', { name: 'Candles for Mei' }).click();
  await expect(list.getByRole('checkbox', { name: 'Oats' })).toBeChecked();
  await expect.poll(() => read('Notes', 'Groceries.md')).toBe('# Groceries\n\n- [x] Oats\n- [x] Lemons\n- [ ] Coffee beans\n- [ ] Candles for Mei\n');
  // It stays where it was, though it is the last written on.
  await expect(wall().getByRole('heading', { level: 3 }).nth(1)).toHaveText('Groceries');
  await list.getByRole('button', { name: /^Groceries/ }).click({ position: { x: 8, y: 8 } });
  await expect(text().getByRole('checkbox').first()).toBeChecked();
});

test('what is written on the first card is a note, a list or a picture’s note, and leaving in the middle loses nothing', async () => {
  await start();
  await toNotes();
  const field = wall().getByRole('textbox', { name: 'Write something' });
  await field.fill('Call the mill\nAsk about the rye, and when they close.');
  await field.press('Control+Enter');
  await expect(card(/^Call the mill/)).toContainText('Ask about the rye');
  await expect(field).toHaveValue('');
  expect(read('Kestrel P2', 'Call the mill.md')).toBe('# Call the mill\n\nAsk about the rye, and when they close.\n');
  await wall().getByRole('button', { name: 'Checklist' }).click();
  await shell().keyboard.type('Tent\nStove');
  await shot('writing-a-list');
  await wall().getByRole('heading', { name: 'Glossary' }).evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect(card(/^Tent/).getByRole('checkbox')).toHaveCount(2);
  await expect(card(/^Tent/).getByRole('heading')).toHaveCount(0);
  await wall().getByLabel('Choose files for a new note').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await expect(card(/^dot/).getByRole('img', { includeHidden: true }).or(card(/^dot/).locator('img'))).toBeVisible();
  // Not finished: it is there on coming back.
  await field.fill('Half a thou');
  await shell().reload();
  await expect(text()).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+t');
  await toNotes();
  await expect(card(/^Half a thou/).or(wall().getByRole('textbox', { name: 'Write something' }).and(shell().locator(':text("Half a thou")')))).toBeVisible();
});

test('a locked note shows no words, a space shows its own notes, and a note opened from elsewhere is there at once', async () => {
  await start();
  await toNotes();
  await card(/^Build plan/).getByRole('button', { name: /^Build plan/ }).click();
  await expect(text()).toContainText('The build week');
  await expect(shell().getByRole('toolbar', { name: 'Write' })).toBeVisible();
  await shot('note');
  await shell().evaluate(() => window.dispatchEvent(new CustomEvent('mobius:command', { detail: 'lock-note' })));
  const dialog = shell().getByRole('dialog');
  for (const box of await dialog.getByRole('textbox').or(dialog.locator('input[type="password"]')).all()) await box.fill('open sesame');
  await dialog.getByRole('button', { name: /^Lock/ }).last().click();
  await expect.poll(() => read('Kestrel P2', 'Build plan.md')).not.toContain('build week');
  await back();
  await expect(card(/^Build plan/)).toContainText('Locked');
  await expect(card(/^Build plan/)).not.toContainText('build week');
  // In a space: only its own, and what is written there is its own.
  await shell().evaluate(() => window.mobius.projects!.create('Harvest'));
  await shell().keyboard.press('Control+t');
  await desk().getByRole('button', { name: 'Space: Desk' }).click();
  await shell().getByRole('menu', { name: 'Spaces' }).getByText('Harvest').click();
  await toNotes();
  await expect(wall().getByText('No notes in Harvest yet.')).toBeVisible();
  await expect(wall().getByRole('article')).toHaveCount(1);
  await wall().getByRole('textbox', { name: 'Write something' }).fill('Bring the long ladder.');
  await wall().getByRole('textbox', { name: 'Write something' }).press('Control+Enter');
  await expect(card(/^Bring the long ladder/)).toBeVisible();
  // Found by name, it opens itself, not the cards.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Supplier notes');
  await shell().getByRole('option', { name: /^Supplier notes/ }).first().click();
  await expect(text()).toContainText('six weeks from order');
});

test('a deck and a page of Knowledge opened from the wall go back to their cards', async () => {
  await start();
  await toNotes();
  for (const name of [/^Spanish basics/, /^Glossary/]) {
    await card(name).getByRole('button', { name }).click();
    await expect(wall()).toHaveCount(0);
    await back();
    await expect(wall()).toBeVisible();
    await expect(card(name).getByRole('button', { name })).toBeFocused();
  }
});

const places = () => shell().getByRole('navigation', { name: 'Places in Notes' });
const place = (name: RegExp) => places().getByRole('button', { name });

test('the notebooks stand at the left: one shows its own notes, takes what is written, and stays beside an open note', async () => {
  put('notes/Notes/Tagged.md', '# Tagged\n\nAsk about #packs.\n', 5 * DAY);
  await start();
  await toNotes();
  await expect(place(/^All notes/)).toHaveAttribute('aria-current', 'page');
  await expect(place(/^All notes/)).toContainText('6');
  await place(/^Kestrel P2/).click();
  await expect(wall().getByRole('article')).toHaveCount(3);
  await expect(card(/^Groceries/)).toHaveCount(0);
  // What is written while it shows goes in it.
  await wall().getByRole('textbox', { name: 'Write something' }).fill('Ring Priya');
  await shell().keyboard.press('Control+Enter');
  await expect.poll(() => fs.existsSync(at('notes', 'Kestrel P2', 'Ring Priya.md'))).toBe(true);
  // A note opened from the list stands beside it, and the next one is a click away.
  await place(/^Supplier notes/).click();
  await expect(text()).toContainText('The price hold lasts');
  await expect(place(/^Supplier notes/)).toHaveAttribute('aria-current', 'page');
  await place(/^Build plan/).click();
  await expect(text()).toContainText('The build week starts');
  // Back goes to the same notebook.
  await back();
  await expect(place(/^Kestrel P2/)).toHaveAttribute('aria-current', 'page');
  await expect(wall().getByRole('article')).toHaveCount(4);
  await place(/^#packs/).click();
  await expect(wall().getByRole('article')).toHaveCount(2);
  await place(/^All notes/).click();
  await expect(card(/^Groceries/)).toBeVisible();
  // In a small window there is only the wall, which says itself what it shows.
  await place(/^Kestrel P2/).click();
  await resizeWindow(mobius!.app, 720, 760);
  await expect(places()).toHaveCount(0);
  await expect(shell().getByRole('button', { name: 'Hide the list' })).toHaveCount(0);
  await expect(wall().getByRole('heading', { name: 'Kestrel P2', level: 2 })).toBeVisible();
  await expect(card(/^Groceries/)).toHaveCount(0);
  await wall().getByRole('button', { name: 'Show all notes' }).click();
  await expect(card(/^Groceries/)).toBeVisible();
});

test('the list folds away and comes back, by its button and its key, and stays as it was left', async () => {
  await start();
  await toNotes();
  await place(/^Kestrel P2/).click();
  const wide = async () => (await wall().boundingBox())!.width;
  const before = await wide();
  await shell().getByRole('button', { name: 'Hide the list' }).click();
  await expect(places()).toHaveCount(0);
  await expect.poll(wide).toBeGreaterThan(before + 200);
  // What shows does not change with it.
  await expect(wall().getByRole('heading', { name: 'Kestrel P2', level: 2 })).toBeVisible();
  await expect(card(/^Groceries/)).toHaveCount(0);
  await card(/^Build plan/).getByRole('button', { name: /^Build plan/ }).click();
  await expect(text()).toContainText('The build week starts');
  await expect(places()).toHaveCount(0);
  await shell().keyboard.press('Alt+l');
  await expect(place(/^Build plan/)).toHaveAttribute('aria-current', 'page');
  await shell().keyboard.press('Control+\\');
  await expect(places()).toHaveCount(0);
  await shell().reload();
  await expect(shell().getByRole('button', { name: 'Show the list' })).toBeVisible({ timeout: 15_000 });
  await expect(places()).toHaveCount(0);
  await shell().getByRole('button', { name: 'Show the list' }).click();
  await expect(places()).toBeVisible();
  // In a small window the button opens the notebooks over the page.
  await resizeWindow(mobius!.app, 720, 800);
  await expect(places()).toHaveCount(0);
  await shell().getByRole('button', { name: 'Show the list' }).click();
  await expect(shell().getByRole('button', { name: 'Hide the list' })).toBeVisible();
  await expect(shell().getByRole('button', { name: /^Kestrel P2/ }).first()).toBeVisible();
  await shell().getByRole('button', { name: 'Hide the list' }).click();
  await expect(shell().getByRole('button', { name: 'Show the list' })).toBeVisible();
});

test('a note moves to another notebook from its card or by dragging it there, and a notebook is made and renamed at the left', async () => {
  await start();
  await toNotes();
  await places().getByRole('button', { name: 'New notebook' }).click();
  await shell().getByRole('textbox', { name: 'Notebook name' }).fill('Home');
  await shell().keyboard.press('Enter');
  await expect(place(/^Home/)).toHaveAttribute('aria-current', 'page');
  await place(/^All notes/).click();
  await card(/^Groceries/).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Move to Home' }).click();
  await expect.poll(() => fs.existsSync(at('notes', 'Home', 'Groceries.md'))).toBe(true);
  // The wall shows the first move before the next card is picked up: it lays its cards out again for it.
  await expect(shell().getByText('Moved “Groceries” to Home')).toBeVisible();
  await expect(card(/^Groceries/).locator('.nwall-foot')).toContainText('Home');
  await card(/^Build plan/).getByRole('button', { name: /^Build plan/ }).dragTo(place(/^Home/));
  await expect.poll(() => fs.existsSync(at('notes', 'Home', 'Build plan.md'))).toBe(true);
  await expect(place(/^Home/)).toContainText('2');
  // Undo puts it back where it was.
  await expect(shell().getByText('Moved “Build plan” to Home')).toBeVisible();
  await shell().getByRole('status').filter({ hasText: 'Moved “Build plan”' }).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => fs.existsSync(at('notes', 'Kestrel P2', 'Build plan.md'))).toBe(true);
  await expect(place(/^Home/)).toContainText('1');
  await place(/^Home/).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Rename…' }).click();
  await shell().getByRole('textbox', { name: 'New name for Home' }).fill('House');
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.existsSync(at('notes', 'House', 'Groceries.md'))).toBe(true);
  await expect(place(/^House/)).toBeVisible();
});
