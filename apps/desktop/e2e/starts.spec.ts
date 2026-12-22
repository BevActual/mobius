import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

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
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `starts-${name}.png`) }); } };

test('Docs with nothing in it offers three documents to start from; one chosen is made, dated and opened', async () => {
  await start('Docs');
  await expect(starts().getByRole('button')).toHaveText([/Proposal$/, /Report$/, /Letter$/]);
  await shot('docs');
  await starts().getByRole('button', { name: 'Proposal' }).click();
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
  await expect(starts().getByRole('button', { name: 'Pitch' }).locator('.slide-face')).toBeAttached();
  await shot('slides');
  await starts().getByRole('button', { name: 'Pitch' }).click();
  await expect(shell().locator('.slides-page').getByRole('navigation', { name: 'Slides' }).getByRole('button')).toHaveCount(5);
  await expect.poll(() => read('slides', 'Presentations', 'Pitch.md')).toContain('"palette":"ocean"');
  await shot('slides-made');
});

test('Sheets with nothing in it starts a budget that adds up, with its chart', async () => {
  await start('Sheets');
  await shot('sheets');
  await starts().getByRole('button', { name: 'Monthly budget' }).click();
  await expect(shell().getByRole('gridcell', { name: 'D8', exact: true })).toContainText('130');
  await expect(shell().getByRole('figure', { name: 'Chart: Planned and spent' })).toBeVisible();
  await shot('sheets-made');
  // Not wanted after all: gone from the list in one step, and Undo brings it back with its numbers.
  await shell().getByRole('button', { name: 'All workbooks' }).click();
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
