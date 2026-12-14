import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

// Work tabs (docs/design/work-tabs.md): a trial, off unless chosen in View. A tab for each thing open, in the title
// row (File and the app's tabs then sit beside the tools) or in a row of their own.
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-work-'));
  const w = path.join(userData, 'workspace');
  fs.mkdirSync(path.join(w, 'docs', 'Work'), { recursive: true });
  fs.writeFileSync(path.join(w, 'docs', 'Work', 'Offsite plan.md'), '# Offsite plan\n\nThree days in Lisbon, eight people.\n\n## Travel\n\nFlights on the Monday, back on the Thursday.\n');
  fs.writeFileSync(path.join(w, 'docs', 'Work', 'Budget notes.md'), '# Budget notes\n\nRooms, travel and one dinner out.\n');
  fs.mkdirSync(path.join(w, 'notes', 'Home'), { recursive: true });
  fs.writeFileSync(path.join(w, 'notes', 'Home', 'Garden.md'), '# Garden\n\nPlant the tulips before the frost.\n');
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
const work = (): Locator => shell().getByRole('tablist', { name: 'Open work' });
const toolbar = (): Locator => shell().getByRole('tablist', { name: 'Toolbar' });
async function go(words: string): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(words);
  await shell().keyboard.press('Enter');
}
async function place(name: 'Off' | 'In the title row' | 'A row of their own'): Promise<void> {
  await toolbar().getByRole('tab', { name: 'View', exact: true }).click();
  await shell().getByRole('group', { name: 'Work tabs' }).getByRole('button', { name, exact: true }).click();
  await toolbar().getByRole('tab', { name: 'Home', exact: true }).click();
}
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `work-tabs-${name}.png`) });
};

test('work tabs: a tab for each thing open, chosen and closed like a browser’s, in the title row or a row of their own', async () => {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await resizeWindow(mobius.app, 1440, 900);
  // Off until chosen: the bar is as it was.
  await expect(work()).toHaveCount(0);
  await go('Docs');
  await shell().getByRole('button', { name: 'Offsite plan', exact: true }).first().click();
  await expect(shell().locator('.title-row .toolbar-sub')).toContainText('Offsite plan');
  await shot('off');

  // In the title row: the tabs take the title's place; File and the app's tabs sit beside the tools.
  await place('In the title row');
  await expect(work().getByRole('tab')).toHaveText([/./, 'Offsite plan']); // the first is where the window started
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toHaveAttribute('aria-selected', 'true');
  const strip = shell().locator('.context-strip');
  await expect(strip.getByRole('tablist', { name: 'Toolbar' })).toBeVisible();
  await expect(shell().locator('.title-row').getByRole('tablist', { name: 'Toolbar' })).toHaveCount(0);
  const tabsY = (await work().boundingBox())!.y;
  const toolsY = (await toolbar().boundingBox())!.y;
  expect(toolsY).toBeGreaterThan(tabsY + 20);

  // Another app is another tab; a thing found in the launcher is a tab of its own, beside the one showing.
  await go('Notes');
  await shell().getByRole('button', { name: /^Garden/ }).first().click();
  await expect(work().getByRole('tab')).toHaveText([/./, 'Offsite plan', 'Garden']);
  await go('Tasks');
  await expect(work().getByRole('tab')).toHaveText([/./, 'Offsite plan', 'Garden', 'Today']);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Budget notes');
  await shell().getByRole('option', { name: /^Budget notes/ }).first().click();
  await expect(work().getByRole('tab', { name: 'Budget notes' })).toHaveAttribute('aria-selected', 'true');
  await expect(work().getByRole('tab')).toHaveCount(5);
  await shot('title-row');

  // A tab goes back to its thing: the other document, in Docs.
  await work().getByRole('tab', { name: 'Garden' }).click();
  await expect(shell().getByRole('heading', { name: 'Garden' }).first()).toBeVisible();
  await work().getByRole('tab', { name: 'Budget notes' }).click();
  await expect(shell().locator('.ProseMirror').first()).toContainText('Rooms, travel and one dinner out.');

  // Closing the tab showing shows the next one along; a middle click closes one that is not showing.
  await shell().getByRole('button', { name: 'Close Budget notes' }).click();
  await expect(work().getByRole('tab')).toHaveCount(4);
  await expect(work().getByRole('tab', { name: 'Offsite plan' })).toHaveCount(1);
  await expect(work().locator('[aria-selected="true"]')).toHaveCount(1);
  await work().getByRole('tab').first().click({ button: 'middle' });
  await expect(work().getByRole('tab')).toHaveCount(3);
  // + opens the launcher, where anything is opened from.
  await shell().getByRole('button', { name: 'Open something else' }).click();
  await expect(shell().getByRole('combobox', { name: 'Find apps, pages and commands' })).toBeVisible();
  await shell().keyboard.press('Escape');

  // A row of their own: above the title row, which is as it was (title in the middle, the app's tabs in it).
  await work().getByRole('tab', { name: 'Offsite plan' }).click();
  await place('A row of their own');
  await expect(shell().locator('.title-row').getByRole('tablist', { name: 'Toolbar' })).toBeVisible();
  const rowY = (await work().boundingBox())!.y;
  const titleY = (await toolbar().boundingBox())!.y;
  expect(titleY).toBeGreaterThan(rowY + 20);
  await expect(shell().locator('.work-row .window-buttons, .work-row [aria-label="Close"]').first()).toBeVisible();
  await shot('own-row');

  // It is kept for the next time Mobius opens, and Off puts the bar back.
  await place('Off');
  await expect(work()).toHaveCount(0);
  await expect(shell().locator('.title-row').getByRole('tablist', { name: 'Toolbar' })).toBeVisible();
});
