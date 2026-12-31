import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, removeTestData, resizeWindow, runTool, startFixture, type Fixture, type Launched } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

/** Finance with the Desk on: it opens on the month, and what the side bar and the row of views had is under its name. */
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture;
let userData: string;
const folder = () => path.join(userData, 'workspace', 'money', 'Home');
const bookFile = () => path.join(folder(), 'Household.json');
const BOOK = {
  version: 1, currency: 'USD',
  accounts: [{ id: 'chk', name: 'Checking', kind: 'checking', opening: 300000 }, { id: 'card', name: 'Credit card', kind: 'credit', opening: 0 }],
  categories: [
    { id: 'pay', name: 'Pay', group: 'Income', income: true },
    { id: 'rent', name: 'Rent', group: 'Home', budget: 160000 }, { id: 'repairs', name: 'Home repairs', group: 'Home', budget: 40000 },
    { id: 'groceries', name: 'Groceries', group: 'Food', budget: 60000 }, { id: 'eating-out', name: 'Eating out', group: 'Food', budget: 30000 },
    { id: 'transport', name: 'Transport', group: 'Getting around', budget: 30000 }, { id: 'fun', name: 'Fun', group: 'Life', budget: 50000 }, { id: 'subscriptions', name: 'Subscriptions', group: 'Life', budget: 10000 },
  ],
  rules: [], goals: [{ id: 'g1', name: 'A week by the sea', target: 200000, saved: 50000 }],
};
/** The day it is in these tests, so the numbers can be said. */
const TODAY = '2026-12-21';
const rows: string[] = [];
let n = 0;
const pay = (date: string, account: string, payee: string, amount: string, category: string) => rows.push(`t${String(++n).padStart(4, '0')},${date},${account},${payee},${amount},${category},,,,`);
for (const m of ['07', '08', '09', '10', '11', '12']) {
  pay(`2026-${m}-01`, 'chk', 'Acme payroll', '4200.00', 'pay');
  pay(`2026-${m}-01`, 'chk', 'Fieldstone Rentals', '-1600.00', 'rent');
  pay(`2026-${m}-04`, 'card', 'Harborview Market', '-182.40', 'groceries');
  pay(`2026-${m}-09`, 'card', 'Pinegate Transit', '-88.00', 'transport');
  pay(`2026-${m}-12`, 'card', 'Lumen Films', '-14.99', 'subscriptions');
  if (m !== '12') { pay(`2026-${m}-19`, 'card', 'Harborview Market', '-205.10', 'groceries'); pay(`2026-${m}-23`, 'chk', 'Brightwater Power', '-96.00', 'repairs'); pay(`2026-${m}-26`, 'card', 'Oak Hardware', '-60.00', 'repairs'); }
}
pay('2026-12-15', 'card', 'Corner Table', '-262.00', 'eating-out');
pay('2026-12-17', 'card', 'Juniper Books', '-120.00', 'fun');
pay('2026-12-19', 'chk', 'Hilltop Hardware', '-64.18', '');
pay('2026-12-20', 'card', 'Quillon', '-31.50', '');

test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-money-desk-'));
  fs.mkdirSync(path.join(folder(), 'Household files'), { recursive: true });
  fs.writeFileSync(bookFile(), JSON.stringify(BOOK, null, 2));
  fs.writeFileSync(path.join(folder(), 'Household files', '2026.csv'), `id,date,account,payee,amount,category,memo,ref,splits,receipt\n${rows.join('\n')}\n`);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const view = () => shell().getByRole('region', { name: 'Finance: Household' });
const csv = () => fs.readFileSync(path.join(folder(), 'Household files', '2026.csv'), 'utf8');
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `money-${name}.png`) }); } };

async function start(): Promise<void> {
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Alt+Home');
  await expect(shell().getByRole('region', { name: 'The Desk' })).toBeVisible({ timeout: 15_000 });
  await shell().clock.setFixedTime(new Date(`${TODAY}T12:00:00`));
  const desk = shell().getByRole('region', { name: 'The Desk' });
  await desk.getByRole('button', { name: 'All apps' }).click();
  await desk.getByRole('dialog', { name: 'All apps' }).getByRole('button', { name: 'Finance', exact: true }).click();
  await expect(view()).toBeVisible();
}

test('the month opens on what is left to spend, and a payment is sorted from there', async () => {
  await start();
  // Budgets of 3,800; spent: rent, groceries, transport, films, eating out, books and the two not filed.
  const month = view().getByRole('region', { name: 'Left to spend in December' });
  await expect(month.locator('strong')).toHaveText('$1,437');
  await expect(month).toContainText('$3,800 budgeted, $2,363 spent.');
  await expect(month).toContainText('You usually spend $2,246 in a month.');
  await expect(month.getByRole('img', { name: /Left of the budgets: \$3,800 on Dec 1, \$1,437 today/ })).toBeVisible();
  await expect(view().getByRole('region', { name: 'Where it went' })).toContainText('Home$1,600 of $2,000');
  await expect(view().getByRole('region', { name: 'Coming up' })).toContainText('Brightwater Power');
  await expect(view().getByRole('region', { name: 'Lately' })).toContainText('QuillonYesterday, Credit card$31.50');
  await shot('1-month');
  await shell().emulateMedia({ colorScheme: 'dark' });
  await shot('2-month-dark');
  await shell().emulateMedia({ colorScheme: 'light' });

  // The hardware shop is offered from others like it; the other is not guessed at.
  const sort = view().getByRole('region', { name: 'To sort' });
  await expect(sort).toContainText('Two to sort');
  await expect(sort.getByLabel('Category of Quillon on 2026-12-20')).toHaveValue('');
  await sort.getByRole('button', { name: 'File Hilltop Hardware under Home repairs' }).click();
  await expect.poll(csv).toMatch(/Hilltop Hardware,-64\.18,repairs/);
  await expect(sort).toContainText('One to sort');
  await shell().keyboard.press('Control+z');
  await expect(sort).toContainText('Two to sort');
  await sort.getByLabel('Category of Quillon on 2026-12-20').selectOption('fun');
  await expect.poll(csv).toMatch(/Quillon,-31\.50,fun/);

  // A group opens its payments; the way back is at the top.
  await view().getByRole('button', { name: /^Food/ }).click();
  const table = view().getByRole('table', { name: 'Transactions' });
  await expect(table).toContainText('Corner Table');
  await expect(table).not.toContainText('Juniper Books');
  await shot('3-payments');
  await shell().getByRole('button', { name: 'Back to Month' }).click();
  await view().getByRole('button', { name: 'Previous month' }).click();
  await expect(view().getByRole('region', { name: 'Left over in November' })).toBeVisible();
});

test('everything else is in the bar or under the name, and a small window keeps the number first', async () => {
  await start();
  for (const [name, heading] of [['Goals', 'A week by the sea'], ['Reports', 'Where it went']] as const) {
    await shell().getByRole('radio', { name, exact: true }).click();
    await expect(view()).toContainText(heading);
    await shot(`4-${name.toLowerCase()}`);
  }
  for (const [tool, there] of [['Budget', view().getByLabel('Budget for Groceries')], ['Subscriptions', view().getByRole('list', { name: 'Repeating charges' })], ['All transactions', view().getByRole('table', { name: 'Transactions' })]] as const) {
    await runTool(shell(), tool);
    await expect(there).toBeVisible();
    await shot(`5-${tool.toLowerCase().replace(' ', '-')}`);
  }
  await runTool(shell(), 'Find transactions');
  await expect(view().getByPlaceholder('Find in all months')).toBeFocused();
  await shell().getByRole('button', { name: 'Back to Month' }).click();

  // One account: budgets are for the whole book, so the number is what was spent from it.
  await shell().locator('.one-bar').getByRole('button', { name: /Household/ }).first().click();
  await shot('6-name');
  await shell().getByRole('menuitemcheckbox', { name: /Credit card/ }).or(shell().getByRole('menuitem', { name: /Credit card/ })).first().click();
  await expect(view().getByRole('region', { name: 'Spent so far in December' }).locator('strong')).toHaveText('$699');
  await shot('7-one-account');
  await view().getByRole('button', { name: /Credit card ×/ }).click();
  // The accounts stand at the left as well, with what is in each, and the page has no row of them.
  const side = shell().getByRole('complementary', { name: 'Accounts' });
  await side.getByRole('button', { name: /^Checking/ }).click();
  await expect(side.getByRole('button', { name: /^Checking/ })).toHaveAttribute('aria-current', 'page');
  await side.getByRole('button', { name: 'Budget' }).click();
  await expect(view().getByLabel('Budget for Groceries')).toBeVisible();
  await expect(side).toHaveCount(1);
  await side.getByRole('button', { name: /^All accounts/ }).click();
  await expect(view().getByRole('region', { name: 'Left to spend in December' })).toBeVisible();

  for (const w of [1000, 720]) {
    await resizeWindow(mobius!.app, w, 900);
    await expect.poll(() => shell().evaluate(() => innerWidth)).toBe(w);
    await shot(`8-${w}`);
  }
  const number = (await view().getByRole('region', { name: 'Left to spend in December' }).boundingBox())!, sort = (await view().getByRole('region', { name: 'To sort' }).boundingBox())!;
  expect(sort.y).toBeGreaterThan(number.y + number.height - 1);
  await expect(shell().getByRole('radio', { name: 'Goals', exact: true })).toBeVisible();
});

test('without budgets it says what was spent, and too few months are not called usual', async () => {
  fs.writeFileSync(bookFile(), JSON.stringify({ ...BOOK, categories: BOOK.categories.map(({ budget: _b, ...c }) => c) }));
  fs.writeFileSync(path.join(folder(), 'Household files', '2026.csv'), `id,date,account,payee,amount,category,memo,ref,splits,receipt\n${rows.filter((r) => /2026-1[12]/.test(r)).join('\n')}\n`);
  await start();
  const month = view().getByRole('region', { name: 'Spent so far in December' });
  await expect(month.locator('strong')).toHaveText('$2,363');
  await expect(month).toContainText('more than by this day last month. $4,200 came in.');
  await expect(month).not.toContainText('usually');
  await expect(view().getByRole('button', { name: 'Set budgets' })).toBeVisible();
  await shot('9-no-budgets');
});
