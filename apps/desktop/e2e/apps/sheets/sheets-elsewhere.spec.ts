// An open sheet that another program changes.
import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

let fixture: Fixture;
let model: ModelFixture | undefined;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-sheets-'));
  const book = path.join(userData, 'workspace', 'sheets', 'Offsite budget');
  fs.mkdirSync(book, { recursive: true });
  fs.writeFileSync(path.join(book, 'Budget.csv'), 'Item,Qty,Unit,Total\nHotel,14,320,=B2*C2\nTerrace venue,1,620,=B3*C3\nLunch,=People!B1,40,=B4*C4\nTotal,,,=SUM(D2:D4)\n');
  fs.writeFileSync(path.join(book, 'People.csv'), 'People,8\n');
  fs.writeFileSync(path.join(book, '.order'), '["Budget","People"]');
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
const grid = (): Locator => shell().getByRole('grid');
const cell = (name: string): Locator => grid().getByRole('gridcell', { name, exact: true });
const file = (sheet: string) => path.join(userData, 'workspace', 'sheets', 'Offsite budget', `${sheet}.csv`);

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, tabsAt: 'top', env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Sheets');
  await shell().keyboard.press('Enter');
  await shell().getByRole('navigation', { name: 'Workbooks' }).getByRole('button', { name: /^Offsite budget/ }).click();
  await expect(grid()).toBeVisible();
}

test('another program’s change to an open sheet shows on coming back to Mobius; a value typed over one that wasn’t seen comes back with Undo', async () => {
  await start();
  // Someone types in the sheet, then another program changes another cell and this one.
  await cell('A2').click();
  await shell().keyboard.type('Inn');
  await shell().keyboard.press('Enter');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Inn');
  fs.writeFileSync(file('Budget'), fs.readFileSync(file('Budget'), 'utf8').replace('Inn', 'Hostel'));
  await expect(cell('A2')).toHaveText('Inn');
  await shell().evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(cell('A2')).toHaveText('Hostel');
  // Undo has nothing of its own left to put over it.
  await cell('A2').click();
  await shell().keyboard.press('Control+z');
  await expect(cell('A2')).toHaveText('Hostel');

  // Changed again with Mobius in front the whole time: nothing tells it, and the same cell is typed in.
  fs.writeFileSync(file('Budget'), fs.readFileSync(file('Budget'), 'utf8').replace('Hostel', 'Cabin'));
  await shell().keyboard.type('Tent');
  await shell().keyboard.press('Enter');
  await expect(cell('A2')).toHaveText('Tent');
  await expect(shell().getByText('A2 was changed to “Cabin” somewhere else meanwhile. Undo brings that back.')).toBeVisible();
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Tent');
  await shell().keyboard.press('Control+z');
  await expect(cell('A2')).toHaveText('Cabin');
  await expect.poll(() => fs.readFileSync(file('Budget'), 'utf8')).toContain('Cabin');
  await shell().keyboard.press('Control+y');
  await expect(cell('A2')).toHaveText('Tent');
});
