import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, removeTestData, runTool, startFixture, type Fixture, type Launched } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

type Book = { currency: string; accounts: { id: string; name: string }[]; categories: { id: string; budget?: number }[]; rules: { match: string; category: string; learned?: boolean }[]; goals?: { name: string; target: number; account?: string }[] };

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
const view = (): Locator => shell().getByRole('region', { name: 'Finance: Household' });
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

/** Opens the book, from the Desk or, with `oldHome`, as Mobius is without it: with a side bar, and every view in one row. */
let oldHome = false;
async function start(old = !!process.env.MOBIUS_OLD_HOME): Promise<void> {
  oldHome = old;
  if (!old) deskFrom(userData);
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeEnabled({ timeout: 15_000 });
  if (!old) {
    await shell().keyboard.press('Alt+Home');
    const desk = shell().getByRole('region', { name: 'The Desk' });
    await desk.getByRole('button', { name: 'All apps' }).click({ timeout: 15_000 });
    await desk.getByRole('dialog', { name: 'All apps' }).getByRole('button', { name: 'Finance', exact: true }).click();
    await expect(view()).toBeVisible();
    return;
  }
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Finance');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Household', exact: true }).click();
  await expect(view()).toBeVisible();
}
/** Goes to one of Finance's views: Goals and Reports are in the bar, the others under the book's name. */
async function show(name: 'Transactions' | 'Budget' | 'Goals' | 'Subscriptions' | 'Reports'): Promise<void> {
  if (oldHome || name === 'Goals' || name === 'Reports') await shell().getByRole('radio', { name, exact: true }).click();
  else await runTool(shell(), name === 'Transactions' ? 'All transactions' : name);
}
/** Brings in one of the test's files from the bar's Add (the file picker claimed, never shown). */
async function bringIn(name: string): Promise<Locator> {
  const [chooser] = await Promise.all([shell().waitForEvent('filechooser'), runTool(shell(), 'Bank file…')]);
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
  // Read whole, so nothing is asked: the choices wait until they are wanted.
  await expect(dialog.getByLabel('Decimal mark')).toBeHidden();
  await shot('01-import-preview.png');
  await dialog.getByText('Something wrong? Change how it is read').click();
  await expect(dialog.getByLabel('Decimal mark')).toHaveValue(',');
  await dialog.getByRole('button', { name: 'Bring in 15' }).click();
  await expect(dialog).toBeHidden();

  // One CSV a year beside the book; well-known payees filed (Netflix, Tesco, Uber), the corner shop not yet.
  await expect.poll(() => rows('2026').length).toBe(15);
  expect(rows('2026').find((r) => r.includes('NETFLIX'))).toMatch(/,-15\.49,subscriptions,,N1,,$/);
  expect(rows('2026').find((r) => r.includes('TESCO'))).toContain(',-82.10,groceries,,T4');
  expect(rows('2026').find((r) => r.includes('UBER'))).toContain(',transport,');

  // April shows; filing the corner shop learns a rule and files its other months too.
  await show('Transactions');
  await expect(view().getByRole('heading', { name: 'April 2026' })).toBeVisible();
  const table = view().getByRole('table', { name: 'Transactions' });
  await expect(table).toContainText('TESCO STORES');
  await table.getByLabel('Category of CORNER SHOP #3 LONDON on 2026-04-09').selectOption('groceries');
  await expect.poll(() => book().rules).toEqual([{ match: 'corner shop london', category: 'groceries', learned: true }]);
  await expect.poll(() => rows('2026').filter((r) => r.includes('CORNER SHOP') && r.includes(',groceries,')).length).toBe(4);
  await expect(view().getByRole('status')).toContainText('Filed 3 more');
  await shot('02-transactions.png');

  // Undo puts the rule and all four back as one step.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => rows('2026').filter((r) => r.includes('CORNER SHOP') && r.includes(',groceries,')).length).toBe(0);
  await expect.poll(() => book().rules).toEqual([]);
  await shell().getByRole('button', { name: 'Redo' }).first().click();
  await expect.poll(() => book().rules.length).toBe(1);

  // Budget: what was spent against each budget; a budget typed in is kept in the book in cents.
  await show('Budget');
  const groceries = view().getByLabel('Budget for Groceries');
  await groceries.fill('300');
  await groceries.press('Enter');
  // It reads as money until it is typed in again.
  await expect(groceries).toHaveValue('$300.00');
  await expect.poll(() => book().categories.find((c) => c.id === 'groceries')?.budget).toBe(30000);
  await expect(view().getByRole('meter', { name: 'Groceries spent of budget' })).toHaveAttribute('aria-valuenow', '9335');
  await expect(view().getByRole('group', { name: 'This month' })).toContainText('$3,000.00');
  await shot('03-budget.png');

  // Subscriptions: Netflix every month, and it went up.
  await show('Subscriptions');
  const subs = view().getByRole('list', { name: 'Repeating charges' });
  await expect(subs).toContainText('NETFLIX.COM');
  await expect(subs).toContainText('Monthly');
  await expect(subs).toContainText('Went up');
  await shot('04-subscriptions.png');

  await show('Reports');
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
  await show('Transactions');
  await expect(shell().getByRole('complementary', { name: 'Accounts' })).toContainText('$501.25');

  // The same file again: its bank ids are already there, and it goes to the account whose name ends with its number.
  dialog = await bringIn('savings.ofx');
  await expect(dialog.getByRole('status')).toHaveText('0 to bring in · 2 already here');
  await expect(dialog.getByRole('button', { name: 'Bring in 0' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(rows('2026').length).toBe(2);
});

test('a payment splits across categories, keeps a receipt, and a goal fills from its savings account', async () => {
  const b = JSON.parse(STARTER) as Book;
  b.accounts.push({ id: 'a2', name: 'Rainy day', kind: 'savings', opening: 100000 } as Book['accounts'][number]);
  fs.writeFileSync(bookFile(), JSON.stringify(b, null, 2));
  fs.mkdirSync(path.dirname(year('2026')), { recursive: true });
  fs.writeFileSync(year('2026'), [
    'id,date,account,payee,amount,category,memo,ref,splits,receipt',
    't1,2026-04-01,a1,ACME PAYROLL,3000.00,salary,,,,',
    't2,2026-04-12,a1,COSTCO WHOLESALE,-120.00,groceries,,,,',
  ].join('\n') + '\n');
  await start();
  // A receipt drawn on a canvas, kept as a PNG for the picker.
  const png = await shell().evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 180; c.height = 240;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, 180, 240);
    g.fillStyle = '#222'; g.font = '13px monospace';
    ['COSTCO WHOLESALE', '', 'Groceries    90.00', 'Food court   30.00', '', 'TOTAL       120.00'].forEach((l, i) => g.fillText(l, 14, 30 + i * 22));
    return c.toDataURL('image/png').split(',')[1] ?? '';
  });
  fs.writeFileSync(path.join(files, 'receipt.png'), Buffer.from(png, 'base64'));

  await show('Transactions');
  const table = view().getByRole('table', { name: 'Transactions' });
  await table.getByRole('button', { name: 'COSTCO WHOLESALE', exact: true }).click();
  const dialog = shell().getByRole('dialog', { name: /COSTCO WHOLESALE/ });
  await dialog.getByRole('button', { name: 'Split this payment…' }).click();
  await dialog.getByLabel('Category of part 1').selectOption('eating-out');
  await dialog.getByLabel('Amount of part 1').fill('30');
  await dialog.getByLabel('Amount of part 1').press('Tab');
  await expect(dialog).toContainText('$90.00 is the rest');
  // More than the payment can't be saved.
  await dialog.getByLabel('Amount of part 1').fill('150');
  await dialog.getByLabel('Amount of part 1').press('Tab');
  await expect(dialog).toContainText('$30.00 more than the payment');
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await dialog.getByLabel('Amount of part 1').fill('30');
  await dialog.getByLabel('Amount of part 1').press('Tab');

  const [chooser] = await Promise.all([shell().waitForEvent('filechooser'), dialog.getByRole('button', { name: 'Add a receipt…' }).click()]);
  await chooser.setFiles(path.join(files, 'receipt.png'));
  await expect(dialog.getByRole('img', { name: 'Receipt for COSTCO WHOLESALE' })).toBeVisible();
  await shot('06-split-and-receipt.png');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  // The year's CSV keeps the parts and the receipt's name; the receipt sits in the book's files folder.
  await expect.poll(() => rows('2026').find((r) => r.startsWith('t2,'))).toBe('t2,2026-04-12,a1,COSTCO WHOLESALE,-120.00,groceries,,,eating-out:-30.00,Receipt 2026-04-12 COSTCO WHOLESALE.png');
  expect(fs.existsSync(path.join(folder(), 'Household files', 'Receipt 2026-04-12 COSTCO WHOLESALE.png'))).toBe(true);
  await expect(table.getByRole('button', { name: 'Split, 2 parts' })).toBeVisible();
  await expect(table.getByRole('img', { name: 'Has a receipt' })).toBeVisible();
  await shot('07-split-row.png');

  // The budget counts each part under its own category.
  await show('Budget');
  await view().getByLabel('Budget for Eating out').fill('100');
  await view().getByLabel('Budget for Eating out').press('Enter');
  await expect(view().getByRole('meter', { name: 'Eating out spent of budget' })).toHaveAttribute('aria-valuenow', '3000');

  // Goals: one tied to the savings account fills from its balance.
  await show('Goals');
  await view().getByRole('button', { name: 'New goal' }).click();
  const goal = shell().getByRole('dialog', { name: 'New goal' });
  await goal.getByLabel('Name').fill('Holiday');
  await goal.getByLabel('How much').fill('4000');
  await goal.getByLabel('How much').press('Tab');
  await goal.getByLabel('Saved in').selectOption('a2');
  await goal.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => book().goals?.map((g) => [g.name, g.target, g.account])).toEqual([['Holiday', 400000, 'a2']]);
  await expect(view().getByRole('meter', { name: 'Holiday saved' })).toHaveAttribute('aria-valuenow', '100000');
  await expect(view().getByRole('list', { name: 'Goals' })).toContainText('$1,000.00 of $4,000.00');
  await shot('08-goals.png');
});

test('a year’s report by category, what counts for taxes saved as CSV, and charges worth a look', async () => {
  const b = JSON.parse(STARTER) as Book & { categories: { id: string; name: string; group: string }[] };
  b.categories.push({ id: 'charity', name: 'Gifts to charity', group: 'Life' });
  fs.writeFileSync(bookFile(), JSON.stringify(b, null, 2));
  fs.mkdirSync(path.dirname(year('2026')), { recursive: true });
  fs.writeFileSync(year('2026'), [
    'id,date,account,payee,amount,category,memo,ref,splits,receipt',
    't1,2026-01-01,a1,ACME PAYROLL,3000.00,salary,,,,',
    't2,2026-01-05,a1,CORNER SHOP,-12.00,groceries,,,,',
    't3,2026-02-05,a1,CORNER SHOP,-11.00,groceries,,,,',
    't4,2026-03-05,a1,CORNER SHOP,-13.00,groceries,,,,',
    't5,2026-04-05,a1,CORNER SHOP,-96.00,groceries,,,,',
    't6,2026-04-10,a1,CITY GYM,-40.00,,,,,',
    't7,2026-04-11,a1,CITY GYM,-40.00,,,,,',
    't8,2026-04-20,a1,RED CROSS,-50.00,charity,december appeal,,,',
  ].join('\n') + '\n');
  fs.writeFileSync(year('2025'), 'id,date,account,payee,amount,category,memo,ref,splits,receipt\nt0,2025-12-20,a1,CORNER SHOP,-10.00,groceries,,,,\n');
  await start();
  await show('Reports');

  // Worth a look: the gym twice in two days and a shop bill far over its usual.
  const odd = view().getByRole('region', { name: 'Worth a look' });
  await expect(odd.locator('.money-odd-row')).toHaveCount(2);
  await expect(odd).toContainText('Charged twice? Same amount on 2026-04-10 too');
  await expect(odd).toContainText('Bigger than usual: 8× the usual $12.00');
  await odd.locator('.money-odd-row').filter({ hasText: 'CITY GYM' }).getByRole('button', { name: 'Looks fine' }).click();
  await expect(odd.locator('.money-odd-row')).toHaveCount(1);
  await expect.poll(() => (book() as Book & { fine?: string[] }).fine).toEqual(['t7']);

  // A year: by category, and the categories that count for taxes.
  await view().getByRole('combobox', { name: 'Period' }).selectOption('2026');
  await expect(view().getByRole('heading', { name: 'The year 2026' })).toBeVisible();
  const cats = view().getByRole('region', { name: 'By category' });
  await expect(cats.getByRole('row', { name: /Groceries/ })).toContainText('$132.00');
  await expect(cats.getByRole('row', { name: /Not filed yet/ })).toContainText('$80.00');
  const taxes = view().getByRole('region', { name: 'For taxes' });
  await taxes.getByRole('button', { name: 'Choose categories…' }).click();
  const pick = shell().getByRole('dialog', { name: 'Categories that count for taxes' });
  await pick.getByRole('checkbox', { name: 'Gifts to charity (Life)' }).check();
  await pick.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => (book().categories as { id: string; tax?: boolean }[]).find((c) => c.id === 'charity')?.tax).toBe(true);
  await expect(taxes).toContainText('Gifts to charity');
  await expect(taxes.locator('.money-tax-total')).toHaveText('$50.00');
  await shot('09-year-report.png');

  await view().getByRole('button', { name: 'Save as CSV' }).click();
  const csv = path.join(folder(), 'Household files', 'Report 2026.csv');
  await expect.poll(() => fs.existsSync(csv)).toBe(true);
  const text = fs.readFileSync(csv, 'utf8');
  expect(text.split('\n')[0]).toBe('Category,Group,Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec,Year');
  expect(text).toContain('Groceries,Food,-12.00,-11.00,-13.00,-96.00,');
  expect(text).toContain('Gifts to charity,2026-04-20,RED CROSS,-50.00,december appeal,');
  // The 2025 year file is a year of its own.
  await view().getByRole('combobox', { name: 'Period' }).selectOption('2025');
  await expect(view().getByRole('region', { name: 'By category' }).getByRole('row', { name: /Groceries/ })).toContainText('$10.00');
});

test('budgets carry what is left into the next month, and repeating charges coming up show the balance after', async () => {
  const b = JSON.parse(STARTER) as Book;
  b.categories.find((c) => c.id === 'groceries')!.budget = 10000;
  fs.writeFileSync(bookFile(), JSON.stringify(b, null, 2));
  fs.mkdirSync(path.dirname(year('2026')), { recursive: true });
  fs.writeFileSync(year('2026'), [
    'id,date,account,payee,amount,category,memo,ref,splits,receipt',
    ...['01', '02', '03', '04'].map((m) => `s${m},2026-${m}-03,a1,STREAMCO,-15.00,subscriptions,,,,`),
    't1,2026-01-10,a1,CORNER SHOP,-60.00,groceries,,,,',
    't2,2026-02-10,a1,CORNER SHOP,-80.00,groceries,,,,',
    't3,2026-03-10,a1,CORNER SHOP,-120.00,groceries,,,,',
    't4,2026-04-20,a1,CORNER SHOP,-30.00,groceries,,,,',
  ].join('\n') + '\n');
  await start();
  await show('Budget');
  await expect(view().getByRole('heading', { name: 'April 2026' })).toBeVisible();
  const groceries = view().locator('.money-budget-row').filter({ hasText: 'Groceries' });
  await expect(groceries.locator('.money-budget-left')).toHaveText('$70.00 left');

  // Carried over: January's $40 and February's $20 left, March's $20 over, so April has $40 more.
  await runTool(shell(), 'Carry over what is left each month');
  await expect(groceries.locator('.money-budget-left')).toHaveText('$110.00 left$40.00 carried in');
  await expect.poll(() => (book() as Book & { rollover?: boolean }).rollover).toBe(true);
  await shot('20-budget-rollover.png');
  await view().getByRole('button', { name: 'Previous month' }).click();
  await expect(groceries.locator('.money-budget-left')).toHaveText('$40.00 left$60.00 carried in');

  // Coming up: the next StreamCo charge after the newest transaction, and what the account holds after it.
  await show('Subscriptions');
  const soon = view().getByRole('table', { name: 'Charges and pay coming up' });
  await expect(soon.getByRole('row')).toHaveCount(1);
  await expect(soon.getByRole('row').first()).toHaveText(/May 3.*STREAMCO.*−\$15\.00.*\$101\.78/);
  // The shop is not a repeating charge, but what usually goes there is counted: $230 over the last 90 days.
  const coming = view().getByRole('region', { name: 'Coming up' });
  await expect(coming).toContainText('your usual $78 a month of other spending');
  await expect(coming).toContainText('Lowest: $58 about Wed, May 20.');
  await shot('21-coming-up.png');
  await coming.getByRole('combobox', { name: 'Look ahead' }).selectOption({ label: 'The next 12 months' });
  await expect(coming.locator('[data-low]').first()).toHaveText('Lowest: −$963 in April 2027.');
  await shot('22-look-ahead-year.png');

  // Reports: what the accounts held at the end of each month.
  await show('Reports');
  const have = view().getByRole('region', { name: 'Net worth' });
  // The month looked at is still March, so the months end there.
  await expect(have).toContainText('$195, $230 less than at the end of January 2026');
  await have.scrollIntoViewIfNeeded();
  await shot('23-what-you-have.png');
});

test('net worth counts a house and what is owed on it, over every year, and one step of Undo takes a change back', async () => {
  fs.mkdirSync(path.dirname(year('2025')), { recursive: true });
  const head = 'id,date,account,payee,amount,category,memo,ref,splits,receipt';
  fs.writeFileSync(year('2025'), [head, 't1,2025-10-01,a1,ACME PAYROLL,3000.00,salary,,,,', 't2,2025-11-03,a1,HARBOUR HOMES,-1000.00,rent,,,,'].join('\n') + '\n');
  fs.writeFileSync(year('2026'), [head, 't3,2026-01-02,a1,ACME PAYROLL,3000.00,salary,,,,', 't4,2026-02-03,a1,HARBOUR HOMES,-1000.00,rent,,,,'].join('\n') + '\n');
  await start();
  await show('Reports');
  const worth = view().getByRole('region', { name: 'Net worth' });
  await expect(worth).toContainText('$4,500, $1,000 more than at the end of October 2025.');

  const add = async (name: string, owe: boolean, on: string, amount: string) => {
    await worth.getByRole('button', { name: '+ Something you own or owe' }).click();
    const dialog = shell().getByRole('dialog', { name: 'Something you own or owe' });
    await dialog.getByLabel('Name').fill(name);
    if (owe) await dialog.getByRole('radio', { name: 'I owe it' }).click();
    await dialog.getByLabel('Date 1').fill(on);
    await dialog.getByLabel('Amount 1').fill(amount);
    await dialog.getByLabel('Amount 1').press('Tab');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toBeHidden();
  };
  await add('House', false, '2025-10-10', '300000');
  await add('Mortgage', true, '2025-12-10', '200000');
  await expect(worth).toContainText('$104,500, $199,000 less than at the end of October 2025. Mortgage counts from December 2025.');
  await expect(worth.locator('.money-worth-row')).toHaveText(['Accounts$4,500', /^HouseWorth on Oct 10, 2025\$300,000$/, /^MortgageOwed on Dec 10, 2025−\$200,000$/]);
  type Things = { things?: { name: string; owe?: boolean; worth: { on: string; amount: number }[] }[] };
  const things = () => (book() as Book & Things).things;
  await expect.poll(() => things()?.map((t) => [t.name, !!t.owe, t.worth])).toEqual([['House', false, [{ on: '2025-10-10', amount: 30000000 }]], ['Mortgage', true, [{ on: '2025-12-10', amount: 20000000 }]]]);

  // A new worth for the house joins the one before it; Undo takes it back.
  await worth.getByRole('button', { name: /^House/ }).click();
  const change = shell().getByRole('dialog', { name: 'Change House' });
  await change.getByRole('button', { name: '+ Another date' }).click();
  await change.getByLabel('Date 1', { exact: true }).fill('2026-02-20');
  await change.getByLabel('Amount 1').fill('310000');
  await change.getByLabel('Amount 1').press('Tab');
  await shot('24-net-worth-dialog.png');
  await change.getByRole('button', { name: 'Save' }).click();
  await expect(worth).toContainText('$114,500');
  await expect.poll(() => things()?.[0]?.worth.length).toBe(2);
  await shot('25-net-worth.png');
  await shell().keyboard.press('Control+z');
  await expect(worth).toContainText('$104,500');

  // Every year at once: money by year, net worth still by month. One account alone shows only what it holds.
  await view().getByRole('combobox', { name: 'Period' }).selectOption({ label: 'All years' });
  await expect(view().getByRole('table', { name: 'Money in and spent by year' })).toContainText('2025');
  await expect(worth).toContainText('$104,500, $199,000 less than at the end of October 2025');
  await shot('26-net-worth-all-years.png');
  await shell().getByRole('button', { name: /^Everyday account/ }).click();
  await expect(view().getByRole('region', { name: 'What you have' })).toContainText('In this account, at the end of each month: $4,500');
  await expect(worth).toHaveCount(0);
});

test('a QIF file from Quicken comes in, its dates read month first and a split payment as one', async () => {
  fs.writeFileSync(path.join(files, 'quicken.qif'), ['!Type:Bank', "D3/14'26", 'T-42.50', 'PCORNER SHOP', 'SGroceries', '$-30.00', 'SHousehold', '$-12.50', '^', 'D03/28/2026', 'T3,000.00', 'PACME PAYROLL', '^'].join('\r\n'));
  await start();
  const dialog = await bringIn('quicken.qif');
  await expect(dialog).toContainText('A QIF file');
  await expect(dialog.getByRole('status')).toHaveText('2 to bring in');
  await dialog.getByRole('button', { name: 'Bring in 2' }).click();
  await expect.poll(() => rows('2026').map((r) => r.split(',').slice(1, 5).join(','))).toEqual(['2026-03-14,a1,CORNER SHOP,-42.50', '2026-03-28,a1,ACME PAYROLL,3000.00']);
});

/** A one-page PDF with these lines of text on it, as a shop emails one. */
function receiptPdf(lines: readonly string[]): Buffer {
  const text = `BT /F1 12 Tf 60 720 Td 18 TL ${lines.map((l) => `(${l}) Tj T*`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const from = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return from; });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

test('a receipt finds its payment, is kept and filed with it, and Undo puts it back; one with no payment offers to add it', async () => {
  fs.mkdirSync(path.dirname(year('2026')), { recursive: true });
  fs.writeFileSync(bookFile(), STARTER);
  fs.writeFileSync(year('2026'), [
    'id,date,account,payee,amount,category,memo,ref,splits,receipt',
    't1,2026-04-14,a1,SQ *HILLTOP HARDWARE 0412,-34.75,,,,,',
    't2,2026-04-12,a1,COSTCO WHOLESALE,-34.75,groceries,,,,',
    't3,2026-05-02,a1,ACME PAYROLL,3000.00,salary,,,,',
  ].join('\n') + '\n');
  await start();
  await show('Transactions');
  const table = view().getByRole('table', { name: 'Transactions' });
  await expect(table.getByRole('button', { name: 'ACME PAYROLL', exact: true })).toBeVisible();
  const card = () => view().getByRole('group', { name: 'Receipt' });
  // Let go on Finance, as from a folder or an email.
  const drop = (name: string, lines: readonly string[]) => shell().evaluate(({ data, file }) => {
    const at = document.querySelector('.money-view')!;
    const moved = new DataTransfer();
    moved.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], file, { type: 'application/pdf' }));
    at.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: moved, clientX: 700, clientY: 300 }));
  }, { data: receiptPdf(lines).toString('base64'), file: name });

  await drop('scan0012.pdf', ['HILLTOP HARDWARE', 'Hinges x4 12.50', 'Wood stain 18.40', 'Sandpaper 3.85', 'TOTAL 34.75', '04/13/2026 CARD']);
  await expect(card()).toContainText('Same shop, a day later, same amount');
  // Its month comes up, with the payment ringed; no rule knows this shop and the book has nowhere for a hardware shop, so it asks.
  await expect(table.locator('tr[data-found]')).toContainText('HILLTOP HARDWARE');
  await expect(card()).toContainText('What was it for?');
  await card().getByLabel('Category of this payment').selectOption('transport');
  await expect.poll(() => rows('2026').find((r) => r.startsWith('t1,'))).toBe('t1,2026-04-14,a1,SQ *HILLTOP HARDWARE 0412,-34.75,transport,,,,Receipt 2026-04-14 SQ HILLTOP HARDWARE 0412.pdf');
  expect(fs.existsSync(path.join(folder(), 'Household files', 'Receipt 2026-04-14 SQ HILLTOP HARDWARE 0412.pdf'))).toBe(true);
  await shot('07-receipt-found.png');
  await card().getByRole('button', { name: 'Undo' }).click();
  await expect(card()).toHaveCount(0);
  await expect.poll(() => rows('2026').find((r) => r.startsWith('t1,'))).toBe('t1,2026-04-14,a1,SQ *HILLTOP HARDWARE 0412,-34.75,,,,,');

  // Nothing has this amount: it is never put on another payment, and can be added as it is.
  await drop('bakery.pdf', ['CORNER BAKERY', 'Loaf 4.20', 'Total 4.20', '2026-04-20']);
  await expect(card()).toContainText('No payment of $4.20 yet');
  await card().getByRole('button', { name: 'Add the payment…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Add a transaction' });
  await expect(dialog.getByLabel('Payee')).toHaveValue('Corner Bakery');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect.poll(() => rows('2026').find((r) => r.includes('Corner Bakery'))).toMatch(/,2026-04-20,a1,Corner Bakery,-4\.20,.*,Receipt 2026-04-20 Corner Bakery\.pdf$/);
});

test('a picture of a receipt is drawn where it was let go, from an address the window allows', async () => {
  fs.mkdirSync(path.dirname(year('2026')), { recursive: true });
  fs.writeFileSync(bookFile(), STARTER);
  fs.writeFileSync(year('2026'), 'id,date,account,payee,amount,category,memo,ref,splits,receipt\nt1,2026-04-14,a1,CORNER SHOP,-4.20,,,,,\n');
  await start();
  await show('Transactions');
  await expect(view().getByRole('button', { name: 'CORNER SHOP', exact: true })).toBeVisible();
  // These tests run without the window's own rules (bypassCSP), so what matters is the address: img-src has data:, not blob:.
  const drawn = await shell().evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 40; canvas.height = 60;
    canvas.getContext('2d')!.fillRect(5, 5, 20, 30);
    const blob = await new Promise<Blob>((r) => { canvas.toBlob((b) => r(b!), 'image/png'); });
    const seen = new Promise<string>((r) => { const look = new MutationObserver(() => { const img = document.querySelector<HTMLImageElement>('.receipt-paper img'); if (img) { look.disconnect(); void img.decode().then(() => r(`${img.src.slice(0, 22)} ${img.naturalWidth}`), () => r('not drawn')); } }); look.observe(document.body, { childList: true, subtree: true }); });
    const moved = new DataTransfer();
    moved.items.add(new File([blob], 'receipt.png', { type: 'image/png' }));
    document.querySelector('.money-view')!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: moved, clientX: 700, clientY: 300 }));
    return Promise.race([seen, new Promise<string>((r) => { setTimeout(() => r('never shown'), 8000); })]);
  });
  expect(drawn).toBe('data:image/png;base64, 40');
});
