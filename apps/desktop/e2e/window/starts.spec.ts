import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData, toDesk } from '../harness';
import { startModel, type ModelFixture } from '../model-fixture';

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-starts-'));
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
const workspace = (...p: string[]) => path.join(userData, 'workspace', ...p);
const read = (...p: string[]) => (fs.existsSync(workspace(...p)) ? fs.readFileSync(workspace(...p), 'utf8') : '');

async function start(app: string): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(app);
  await shell().keyboard.press('Enter');
}
const starts = (label = 'Or start from') => shell().getByRole('group', { name: label });
/** With nothing in it, an app of documents is a page of the Desk: what it can start with is there. */
const fromDesk = (app: string, thing: string) => shell().getByRole('dialog', { name: app, exact: true }).getByRole('group', { name: `New ${thing}` });
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `starts-${name}.png`) }); } };

test('Docs with nothing in it offers three documents to start from; one chosen is made, dated and opened', async () => {
  await start('Docs');
  const three = fromDesk('Docs', 'document');
  for (const name of ['Proposal', 'Report', 'Letter']) await expect(three.getByRole('button', { name, exact: true })).toBeVisible();
  await shot('docs');
  await three.getByRole('button', { name: 'Proposal', exact: true }).click();
  await expect(shell().getByRole('textbox', { name: 'Document text' })).toContainText('What we need from you');
  await expect.poll(() => read('docs', 'Documents', 'Proposal.md')).toContain(String(new Date().getFullYear()));
  expect(read('docs', 'Documents', 'Proposal.md')).not.toContain('{{date}}');
  await shot('docs-made');
});

test('Notes with nothing in it starts a trip', async () => {
  await start('Notes');
  await shot('notes');
  await starts().getByRole('button', { name: 'Trip' }).click();
  await expect.poll(() => read('notes', 'Notes', 'Trip.md')).toContain('- [ ] Passport or ID');
  await shot('notes-made');
});

test('Slides with nothing in it starts a pitch, its first slide the picture it was chosen by', async () => {
  await start('Slides');
  const pitch = fromDesk('Slides', 'deck').getByRole('button', { name: 'Pitch', exact: true });
  await expect(pitch.locator('.slide-face')).toBeAttached();
  await shot('slides');
  await pitch.click();
  await expect(shell().locator('.slides-page').getByRole('navigation', { name: 'Slides' }).getByRole('button', { name: /^Slide \d/ })).toHaveCount(5);
  await expect.poll(() => read('slides', 'Presentations', 'Pitch.md')).toContain('"palette":"ocean"');
  await shot('slides-made');
});

test('Sheets with nothing in it starts a budget that adds up, with its chart', async () => {
  await start('Sheets');
  await shot('sheets');
  await fromDesk('Sheets', 'workbook').getByRole('button', { name: 'Monthly budget', exact: true }).click();
  await expect(shell().getByRole('gridcell', { name: 'D8', exact: true })).toContainText('130');
  await expect(shell().getByRole('figure', { name: 'Chart: Planned and spent' })).toBeVisible();
  await shot('sheets-made');
  // Not wanted after all: gone from the list in one step, and Undo brings it back with its numbers.
  await shell().getByRole('navigation', { name: 'Workbooks' }).getByRole('button', { name: 'Monthly budget' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect(starts().getByRole('button', { name: 'Monthly budget' })).toBeVisible();
  await shot('sheets-trashed');
  await shell().getByRole('button', { name: 'Undo', exact: true }).last().click();
  await expect(shell().getByRole('gridcell', { name: 'D8', exact: true })).toContainText('130');
});

test('Tasks with nothing in it starts a list, and offers no more once there is one', async () => {
  await start('Tasks');
  await shot('tasks');
  await starts('Start a list from').getByRole('button', { name: 'Project' }).click();
  await expect(shell().getByRole('heading', { name: /^Project/, level: 1 })).toBeVisible();
  await expect(starts('Start a list from')).toHaveCount(0);
  await expect.poll(() => read('tasks', 'Project.md')).toContain('Write down what done looks like');
  await shot('tasks-made');
});

test('Cards with nothing in it starts a deck ready to study', async () => {
  await start('Cards');
  await expect(starts().getByRole('button')).toHaveText([/First Spanish words$/, /World capitals$/, /The human body$/]);
  await shot('cards');
  await starts().getByRole('button', { name: 'The human body' }).click();
  await expect.poll(() => read('cards', 'Cards', 'The human body.json')).toContain('{{c1::four}}');
  await expect(shell().getByRole('region', { name: 'Cards: The human body' })).toBeVisible();
  await shot('cards-made');
});

test('Forms with nothing in it starts an event sign-up', async () => {
  await start('Forms');
  await expect(starts().getByRole('button')).toHaveCount(3);
  await shot('forms');
  await starts().getByRole('button', { name: 'Event sign-up' }).click();
  await expect.poll(() => read('forms', 'Forms', 'Event sign-up.json')).toContain('How many are coming');
  await shot('forms-made');
});

test('Publish with nothing in it starts a flyer', async () => {
  await start('Page layout');
  await shot('publish');
  await starts().getByRole('button', { name: 'Flyer' }).click();
  await expect.poll(() => fs.existsSync(workspace('publish')) && fs.readdirSync(workspace('publish'), { recursive: true }).join()).toContain('Flyer.json');
  await shot('publish-made');
});

test('Finance with nothing in it brings in a bank file, making the book it goes in', async () => {
  await start('Finance');
  const empty = shell().getByRole('region', { name: 'No book open' });
  await expect(empty.getByRole('button')).toHaveText(['Bring in a bank file…', 'Start an empty book']);
  await shot('money');
  await shell().getByLabel('Bank file to bring in').setInputFiles({ name: 'march.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount\n2026-03-01,ACME PAYROLL,3000.00\n2026-03-02,Corner Shop,-12.40\n') });
  await expect(shell().getByRole('dialog')).toContainText('Corner Shop');
  await expect.poll(() => read('money', 'Money', 'My money.json')).toContain('"accounts"');
  await shot('money-file');
});

test('an app whose work was put there some other way opens on the newest, not on an empty page', async () => {
  fs.mkdirSync(workspace('cards', 'School'), { recursive: true });
  fs.writeFileSync(workspace('cards', 'School', 'Older.json'), '{"version":1,"cards":[{"id":"c1","front":"a","back":"b"}]}');
  fs.utimesSync(workspace('cards', 'School', 'Older.json'), new Date(2026, 0, 1), new Date(2026, 0, 1));
  fs.writeFileSync(workspace('cards', 'School', 'Newer.json'), '{"version":1,"cards":[{"id":"c1","front":"c","back":"d"}]}');
  await start('Cards');
  await expect(shell().getByRole('region', { name: 'Cards: Newer' })).toBeVisible();
  // It is called by its own name. Two chosen from the list are both open on the Desk, and each opens from there.
  await expect(shell().getByRole('button', { name: 'File: Newer' })).toBeVisible();
  await shell().getByRole('button', { name: /^Older/ }).first().click();
  await expect(shell().getByRole('region', { name: 'Cards: Older' })).toBeVisible();
  await shell().getByRole('button', { name: /^Newer/ }).first().click();
  await expect(shell().getByRole('region', { name: 'Cards: Newer' })).toBeVisible();
  await toDesk(shell());
  await shell().getByRole('radio', { name: 'Open', exact: true }).click();
  await shell().getByRole('button', { name: /^Older, in / }).first().click();
  await expect(shell().getByRole('region', { name: 'Cards: Older' })).toBeVisible();
  await shot('named-tabs');
});

test('Circuits with nothing in it starts a light with a button', async () => {
  await start('Circuits');
  await expect(starts().getByRole('button')).toHaveText([/Blinker$/, /Light with a button$/, /Night light$/, /Amplifier$/]);
  await starts().getByRole('button', { name: 'Light with a button' }).click();
  await expect.poll(() => fs.existsSync(workspace('circuits')) && fs.readdirSync(workspace('circuits'), { recursive: true }).join()).toContain('Light with a button.json');
  await expect(starts()).toBeHidden();
});

test('Rooms with nothing in it starts a furnished flat', async () => {
  await start('Rooms');
  await expect(starts().getByRole('button')).toHaveText([/House above the bay$/, /Studio apartment$/, /One-bedroom apartment$/, /Garden office$/]);
  await shot('rooms');
  await starts().getByRole('button', { name: 'One-bedroom apartment' }).click();
  await expect.poll(() => fs.existsSync(workspace('rooms')) && fs.readdirSync(workspace('rooms'), { recursive: true }).join()).toContain('One-bedroom apartment.json');
  await expect(starts()).toBeHidden();
  await shot('rooms-made');
});

test('Notebook with nothing in it starts one that works something out and draws it', async () => {
  await start('Notebook');
  await expect(starts().getByRole('button')).toHaveCount(3);
  await shot('notebook');
  await starts().getByRole('button', { name: 'How savings grow' }).click();
  await shell().getByRole('button', { name: /^Run all/ }).first().click();
  await expect(shell().getByText('Year 15').first()).toBeVisible({ timeout: 20_000 });
  await shot('notebook-made');
});

test('Photo with no albums takes pictures straight away and makes the first album for them', async () => {
  await start('Photo');
  const page = shell().getByRole('region', { name: 'Photo', exact: true });
  await expect(page.getByRole('heading', { name: 'No photos yet' })).toBeVisible();
  await shot('photo');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAEAgMAAADUn3btAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAJUExURX+z5m+PTv///yURNH0AAAABYktHRAJmC3xkAAAAB3RJTUUH6gsICzIQNf0gTgAAABBJREFUCNdjYGBgYAhlCAUAAVwAq6n8OZAAAAAASUVORK5CYII=', 'base64');
  const [chooser] = await Promise.all([shell().waitForEvent('filechooser'), page.getByRole('button', { name: 'Add photos' }).click()]);
  await chooser.setFiles([{ name: 'coast.png', mimeType: 'image/png', buffer: png }, { name: 'hills.png', mimeType: 'image/png', buffer: png }]);
  await expect.poll(() => (fs.existsSync(workspace('photos', 'Photos')) ? fs.readdirSync(workspace('photos', 'Photos')).filter((f) => f.endsWith('.png')).sort() : [])).toEqual(['coast.png', 'hills.png']);
  await expect(page.getByRole('heading', { name: 'No photos yet' })).toHaveCount(0);
});

test('Space plays a song that was only just opened', async () => {
  fs.mkdirSync(workspace('studio', 'Songs'), { recursive: true });
  fs.writeFileSync(workspace('studio', 'Songs', 'Night Drive.json'), JSON.stringify({ version: 1, tempo: 112, bars: 8, tracks: [{ id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, notes: [{ pitch: 57, start: 0, length: 4, velocity: 0.7 }] }] }));
  await start('Music');
  await expect(shell().getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect.poll(() => shell().evaluate(() => document.activeElement?.className)).toBe('studio-page');
  await shell().keyboard.press('Space');
  await expect(shell().getByRole('button', { name: 'Pause' })).toBeVisible();
  await shell().keyboard.press('Space');
  await expect(shell().getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});
