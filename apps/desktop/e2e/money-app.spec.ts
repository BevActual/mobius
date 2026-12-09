import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

type Book = { currency: string; accounts: { id: string; name: string }[]; categories: { id: string; budget?: number }[]; rules: { match: string; category: string; learned?: boolean }[] };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
let files: string;
const folder = () => path.join(userData, 'workspace', 'money', 'Home');
const bookFile = () => path.join(folder(), 'Household.json');
const year = (y: string) => path.join(folder(), 'Household files', `${y}.csv`);
const STARTER = `{
  "version": 1,
  "currency": "USD",
  "accounts": [
    {"id":"a1","name":"Everyday account","kind":"checking","opening":50000}
  ],
  "categories": [
    {"id":"salary","name":"Salary","group":"Income","income":true},
    {"id":"rent","name":"Rent or mortgage","group":"Home"},
    {"id":"groceries","name":"Groceries","group":"Food"},
    {"id":"eating-out","name":"Eating out","group":"Food"},
    {"id":"transport","name":"Transport","group":"Getting around"},
    {"id":"subscriptions","name":"Subscriptions","group":"Life"},
    {"id":"transfer","name":"Transfers","group":"Transfers","transfer":true}
  ],
  "rules": []
}
`;
/** A UK bank's export: semicolons, day first, decimal commas, money out and in apart. */
const BANK_CSV = [
  'Date;Description;Debit;Credit;Transaction ID',
  '01/01/2026;ACME PAYROLL;;3.000,00;P1', '05/01/2026;NETFLIX.COM 866-579;15,49;;N1', '10/01/2026;CORNER SHOP #3 LONDON;12,40;;C1',
  '01/02/2026;ACME PAYROLL;;3.000,00;P2', '05/02/2026;NETFLIX.COM 866-579;15,49;;N2', '12/02/2026;CORNER SHOP #3 LONDON;9,80;;C2',
  '01/03/2026;ACME PAYROLL;;3.000,00;P3', '05/03/2026;NETFLIX.COM 866-579;15,49;;N3', '11/03/2026;CORNER SHOP #3 LONDON;14,10;;C3',
  '01/04/2026;ACME PAYROLL;;3.000,00;P4', '05/04/2026;NETFLIX.COM 866-579;17,99;;N4', '09/04/2026;CORNER SHOP #3 LONDON;11,25;;C4',
  '15/04/2026;TESCO STORES 3021;82,10;;T4', '20/04/2026;UBER *TRIP HELP.UBER.COM;18,00;;U4', '22/04/2026;SQ *BLUE BOTTLE COFFEE;4,50;;B4',
].join('\r\n');
const OFX = `OFXHEADER:100
DATA:OFXSGML
VERSION:102

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD<BANKACCTFROM><BANKID>1<ACCTID>99887766<ACCTTYPE>SAVINGS</BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260402<TRNAMT>500.00<FITID>S1<NAME>Transfer from current</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260430<TRNAMT>1.25<FITID>S2<NAME>Interest</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>
`;

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-money-'));
  files = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-money-files-'));
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(bookFile(), STARTER);
  fs.writeFileSync(path.join(files, 'statement.csv'), BANK_CSV);
  fs.writeFileSync(path.join(files, 'savings.ofx'), OFX);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
  fs.rmSync(files, { recursive: true, force: true });
});

const shell = () => mobius!.shell;
const book = () => JSON.parse(fs.readFileSync(bookFile(), 'utf8')) as Book;
const rows = (y: string) => (fs.existsSync(year(y)) ? fs.readFileSync(year(y), 'utf8').trim().split('\n').slice(1) : []);
const view = (): Locator => shell().getByRole('region', { name: 'Money: Household' });
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};
const tool = (name: string) => shell().locator('.strip-btn').getByText(name, { exact: true });

async function start(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Money');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Household', exact: true }).click();
  await expect(view()).toBeVisible();
}
/** Brings in one of the test's files with the toolbar's Bring in (the file picker claimed, never shown). */
async function bringIn(name: string): Promise<Locator> {
  const [chooser] = await Promise.all([shell().waitForEvent('filechooser'), tool('Bring in').click()]);
  await chooser.setFiles(path.join(files, name));
  const dialog = shell().getByRole('dialog', { name: `Bring in ${name}` });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('a bank export comes in with a preview, is filed, and filing one payee teaches the book', async () => {
  await start();
  await expect(view()).toContainText('Bring in your bank');

  const dialog = await bringIn('statement.csv');
  // The columns, the day-first dates and the decimal commas are guessed; the preview shows the rows as read.
  await expect(dialog.getByRole('status')).toHaveText('15 to bring in');
  await expect(dialog.getByRole('table', { name: 'Preview' })).toContainText('NETFLIX.COM');
  await expect(dialog.getByRole('table', { name: 'Preview' })).toContainText('Subscriptions');
  await expect(dialog.getByRole('table', { name: 'Preview' })).toContainText('+$3,000.00');
  await shot('01-import-preview.png');
  await dialog.getByRole('button', { name: 'Bring in 15' }).click();
  await expect(dialog).toBeHidden();

  // One CSV a year beside the book; well-known payees filed (Netflix, Tesco, Uber), the corner shop not yet.
  await expect.poll(() => rows('2026').length).toBe(15);
  expect(rows('2026').find((r) => r.includes('NETFLIX'))).toMatch(/,-15\.49,subscriptions,,N1$/);
  expect(rows('2026').find((r) => r.includes('TESCO'))).toContain(',-82.10,groceries,,T4');
  expect(rows('2026').find((r) => r.includes('UBER'))).toContain(',transport,');

  // April shows; filing the corner shop learns a rule and files its other months too.
  await expect(view().getByRole('heading', { name: 'April 2026' })).toBeVisible();
  const table = view().getByRole('table', { name: 'Transactions' });
  await expect(table).toContainText('TESCO STORES');
  await table.getByLabel('Category of CORNER SHOP #3 LONDON on 2026-04-09').selectOption('groceries');
  await expect.poll(() => book().rules).toEqual([{ match: 'corner shop london', category: 'groceries', learned: true }]);
  await expect.poll(() => rows('2026').filter((r) => r.includes('CORNER SHOP') && r.includes(',groceries,')).length).toBe(4);
  await expect(view().getByRole('status')).toContainText('Filed 3 more');
  await shot('02-transactions.png');

  // Undo puts the rule and all four back as one step.
  await shell().getByRole('button', { name: 'Undo' }).first().click();
  await expect.poll(() => rows('2026').filter((r) => r.includes('CORNER SHOP') && r.includes(',groceries,')).length).toBe(0);
  await expect.poll(() => book().rules).toEqual([]);
  await shell().getByRole('button', { name: 'Redo' }).first().click();
  await expect.poll(() => book().rules.length).toBe(1);

  // Budget: what was spent against each budget; a budget typed in is kept in the book in cents.
  await shell().getByRole('radio', { name: 'Budget', exact: true }).click();
  const groceries = view().getByLabel('Budget for Groceries');
  await groceries.fill('300');
  await groceries.press('Enter');
  await expect.poll(() => book().categories.find((c) => c.id === 'groceries')?.budget).toBe(30000);
  await expect(view().getByRole('meter', { name: 'Groceries spent of budget' })).toHaveAttribute('aria-valuenow', '9335');
  await expect(view().getByRole('group', { name: 'This month' })).toContainText('$3,000.00');
  await shot('03-budget.png');

  // Subscriptions: Netflix every month, and it went up.
  await shell().getByRole('radio', { name: 'Subscriptions', exact: true }).click();
  const subs = view().getByRole('list', { name: 'Repeating charges' });
  await expect(subs).toContainText('NETFLIX.COM');
  await expect(subs).toContainText('Monthly');
  await expect(subs).toContainText('Went up');
  await shot('04-subscriptions.png');

  await shell().getByRole('radio', { name: 'Reports', exact: true }).click();
  await expect(view().getByRole('heading', { name: 'Where it went' })).toBeVisible();
  await expect(view().getByRole('img', { name: /Money in and spent by month/ }).or(view().locator('svg').first())).toBeVisible();
  await shot('05-reports.png');
});

test('an OFX statement comes in to a new account once, and again adds nothing', async () => {
  await start();
  let dialog = await bringIn('savings.ofx');
  await expect(dialog.getByRole('status')).toHaveText('2 to bring in');
  // An empty book's one account is offered first; a savings statement goes to a new account named by its number.
  await expect(dialog.getByLabel('Into')).toHaveValue('a1');
  await dialog.getByLabel('Into').selectOption('new');
  await expect(dialog.getByLabel("New account's name")).toHaveValue('Account 7766');
  await dialog.getByLabel("New account's name").fill('Savings 7766');
  await dialog.getByRole('button', { name: 'Bring in 2' }).click();
  await expect.poll(() => book().accounts.map((a) => a.name)).toEqual(['Everyday account', 'Savings 7766']);
  await expect(view().getByRole('complementary', { name: 'Accounts' })).toContainText('$501.25');

  // The same file again: its bank ids are already there, and it goes to the account whose name ends with its number.
  dialog = await bringIn('savings.ofx');
  await expect(dialog.getByRole('status')).toHaveText('0 to bring in · 2 already here');
  await expect(dialog.getByRole('button', { name: 'Bring in 0' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(rows('2026').length).toBe(2);
});
