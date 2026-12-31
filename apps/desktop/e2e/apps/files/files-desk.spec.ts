import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, removeTestData, type Fixture, type Launched } from '../../harness';
import { says, startModel, type ModelFixture } from '../../model-fixture';

/** Files with the Desk on: what was worked on lately as pictures, then the folders, then the rest, and one field to find anything. */
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture;
let userData: string;
const at = (...p: string[]) => path.join(userData, 'workspace', ...p);
const minute = 60_000;
let age = 0;
/** A file, each older than the one before it. */
const put = (to: string, what: string | Buffer) => { fs.mkdirSync(path.dirname(at(to)), { recursive: true }); fs.writeFileSync(at(to), what); const when = new Date(Date.now() - ++age * minute); fs.utimesSync(at(to), when, when); };
const shell = () => mobius!.shell;
const page = () => shell().getByRole('region', { name: 'Files', exact: true });
const tiles = () => shell().locator('.files-page').getByRole('grid').getByRole('row').and(shell().locator('[data-path]'));
const find = () => shell().getByRole('textbox', { name: 'Find a file' });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(900); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `files-${name}.png`) }); } };

test.beforeEach(async () => {
  age = 0;
  fixture = await startFixture();
  model = await startModel([says(['Yes.'])]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-files-desk-'));
  put('docs/Kestrel/Build brief.md', '# Build brief\n\nThe build week is the 23rd. Packs arrive six weeks from order.\n\n- Deposit due by the 14th\n- Two spare packs stay sealed\n\nThe sled is hired from Hollis and comes on the Monday.\n');
  put('sheets/P2 budget/Costs.csv', 'Item,Cost,Paid\nPacks,48000,12000\nMotor,9400,9400\nSled,1200,\nDrivers,800,\nTotal,=SUM(B2:B5),=SUM(C2:C5)\n');
  put('slides/Kestrel/Investor update.md', '# Kestrel P2, ready to roll\n\nJanuary\n\n---\n\n## Plan\n');
  put('photos/Austria/Sunrise.jpg', fs.readFileSync(path.join(process.cwd(), 'src/examples/above-the-clouds.jpg')));
  put('notes/Kestrel/Supplier notes.md', '# Supplier notes\n\nHollis wants the order number on every invoice.\n');
  put('docs/Kestrel/Sled slots.md', '# Sled slots\n\nMorning and afternoon.\n');
  put('docs/House/Paint list.md', '# Paint list\n\nTwo coats.\n');
  put('README.md', '# Read me\n\nWhere things are.\n');
  put('Downloads/Hollis quote.txt', 'Quote 114\n');
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});
async function start(): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Back to the Desk');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('region', { name: 'The Desk' })).toBeVisible();
  await openFiles();
}
async function openFiles(): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Files');
  await shell().getByRole('option', { name: /^Files/ }).first().click();
  await expect(shell().locator('.files-page')).toBeVisible();
}

const names = () => tiles().evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
const line = (name: string) => page().getByRole('rowgroup', { name, exact: true }).getByRole('row');
/** The latest thing is a note Mobius may have made ready itself, so the first of ours is looked for by its name. */
const tile = (name: string) => tiles().and(shell().getByLabel(name, { exact: true }));

test('Files opens on the latest things, then the folders, then the rest, in pictures or as a list', async () => {
  await start();
  await expect(shell().getByRole('heading', { name: /All files/ })).toBeVisible();
  await expect(line('Lately')).toHaveCount(5);
  await expect(line('Lately').and(shell().getByLabel('Build brief', { exact: true }))).toContainText('Today');
  await expect(line('Folders').and(shell().getByLabel('Docs', { exact: true }))).toContainText('2 things');
  // The rest is the older ones from anywhere, each once.
  await expect(line('Files').and(shell().getByLabel('Paint list', { exact: true }))).toBeVisible();
  const all = await names();
  expect(new Set(all).size).toBe(all.length);
  // They stand on one line, whatever their height.
  const feet = await line('Lately').locator('.files-pic').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().bottom)));
  expect(new Set(feet).size).toBe(1);
  await shot('home');
  // No other tools stand over them: the look is in the bar.
  await expect(page().getByRole('radiogroup')).toHaveCount(0);
  await shell().getByRole('button', { name: 'List', exact: true }).click();
  await expect(page().getByRole('columnheader', { name: 'Kind' })).toBeVisible();
  await expect(line('Lately')).toHaveCount(5);
  await shot('list');
  // The look is remembered.
  await shell().getByRole('button', { name: 'Pictures', exact: true }).click();
  await expect(page().getByRole('columnheader', { name: 'Kind' })).toHaveCount(0);
  // One click goes back to the work.
  await tile('Build brief').click();
  await expect(shell().locator('.ui-panels[data-app="docs"]').first()).toBeVisible();
});

test('a small window keeps the order with fewer side by side, and dark stays readable', async () => {
  await start();
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('dark');
  for (const [wide, across] of [[1000, 4], [720, 3]] as const) {
    await resizeWindow(mobius!.app, wide, 760);
    await expect(line('Lately')).toHaveCount(across);
    await shot(`dark-${wide}`);
  }
  await shell().emulateMedia({ colorScheme: 'light' });
  await shot('light-720');
  // Every name can be read past the field at the foot.
  await tiles().last().scrollIntoViewIfNeeded();
  await page().evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const last = (await tiles().last().boundingBox())!, field = (await shell().getByRole('search', { name: 'Find a file' }).boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(field.y);
  await shot('light-720-end');
});

test('the field at the foot finds by name everywhere, and a folder’s path goes there', async () => {
  await start();
  await shell().keyboard.press('Control+f');
  await expect(find()).toBeFocused();
  await shell().keyboard.type('sled');
  await expect(tiles()).toHaveCount(1);
  await expect(tiles().first()).toHaveAccessibleName('Sled slots.md');
  await shot('find');
  // Down to what was found, Enter opens it.
  await shell().keyboard.press('ArrowDown');
  await expect(tiles().first()).toBeFocused();
  await shell().keyboard.press('Enter');
  await expect(shell().locator('.ui-panels[data-app="docs"]').first()).toBeVisible();
  await openFiles();
  await find().fill('');
  await find().fill('docs/House');
  await find().press('Enter');
  await expect(shell().getByRole('heading', { name: /House/ })).toBeVisible();
  await expect(tile('Paint list')).toBeVisible();
  // Only this folder, when that is what is wanted.
  await find().fill('sled');
  await expect(tiles()).toHaveCount(1);
  await shell().getByRole('radio', { name: 'House' }).click();
  await expect(shell().getByText('Nothing here matches “sled”.')).toBeVisible();
});

test('the keys walk the lines, and what is chosen has its tools in the bar, with Undo', async () => {
  await start();
  await expect(tiles().first()).toBeFocused();
  await shell().keyboard.press('ArrowRight');
  await expect(tile('Build brief')).toBeFocused();
  await shell().keyboard.press('ArrowDown');
  await expect(line('Folders').nth(1)).toBeFocused();
  await shell().keyboard.press('End');
  await expect(tiles().last()).toBeFocused();
  // A thing from a folder further down is renamed and thrown away from here, and comes back.
  await tile('Paint list').click();
  await shell().keyboard.press('F2');
  await shell().getByRole('textbox', { name: 'New name for Paint list' }).fill('Paint colors.md');
  await shell().keyboard.press('Enter');
  await expect(tile('Paint colors')).toBeVisible();
  expect(fs.existsSync(at('docs/House/Paint colors.md'))).toBe(true);
  await tile('Paint colors').click();
  const bar = shell().getByRole('toolbar', { name: 'Tools', exact: true });
  await shot('chosen');
  await bar.getByRole('button', { name: /Trash/ }).click();
  await expect(tile('Paint colors')).toHaveCount(0);
  await bar.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(tile('Paint colors')).toBeVisible();
  // Columns are still there, under the name.
  await tile('Docs').dblclick();
  await expect(shell().getByRole('navigation', { name: 'Folder' })).toContainText('All files');
  await shot('folder');
});

test('places, the drives and the tags in use are under the name', async () => {
  await start();
  await tile('README.md').click({ button: 'right' });
  await shell().getByRole('menuitemcheckbox', { name: 'Blue' }).or(shell().getByRole('menuitem', { name: 'Blue' })).click();
  const name = () => shell().getByRole('heading', { name: /All files|Blue|Trash|Recents/ }).getByRole('button');
  const row = (label: string | RegExp) => shell().getByRole('menuitemcheckbox', { name: label }).or(shell().getByRole('menuitem', { name: label }));
  await name().click();
  for (const label of [/^Places/, 'All files', 'Recents', /^Made by Mobius/, 'Trash', 'Add a drive…', /^Blue/, 'As columns']) await expect(row(label).first()).toBeVisible();
  await expect(row(/^Red/)).toHaveCount(0);
  await shot('menu');
  await row(/^Blue/).click();
  await expect(shell().getByRole('region', { name: 'Tagged Blue' })).toBeVisible();
  await expect(shell().getByRole('textbox', { name: 'Search Blue' })).toBeVisible();
  await shot('tag');
  await name().click();
  await row('Trash').click();
  await expect(shell().getByRole('region', { name: 'Trash', exact: true })).toBeVisible();
  await name().click();
  await row('All files').click();
  await name().click();
  await row('As columns').click();
  await tile('Docs').click();
  await expect(page().getByRole('list', { name: 'Docs' })).toBeVisible();
  await shot('columns');
});
