import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';

let fixture: Fixture;
let mobius: Launched | undefined;
let userData: string;

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-passwords-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
const view = (): Locator => shell().locator('section.pw-view');
const vaultFile = () => path.join(userData, 'Passwords', 'Home.kdbx');
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Passwords');
  await shell().keyboard.press('Enter');
  await expect(view()).toBeVisible({ timeout: 15_000 });
}

test('a vault is made, an entry kept with a code, and the password stays hidden until asked for', async () => {
  await start();
  const make = view().getByRole('form', { name: 'Make a vault' });
  await make.getByRole('textbox', { name: 'Name' }).fill('Home');
  await make.getByLabel('Main password').fill('short');
  await make.getByLabel('Again').fill('short');
  await make.getByRole('button', { name: 'Make vault' }).click();
  await expect(make.getByRole('alert')).toContainText('at least 8 characters');
  await make.getByLabel('Main password').fill('Maple-otter-violin-quartz7');
  await expect(make.getByText('Very strong')).toBeVisible();
  await make.getByLabel('Again').fill('Maple-otter-violin-quartz7');
  await shot('01-make-vault.png');
  await make.getByRole('button', { name: 'Make vault' }).click();
  await expect(view()).toHaveAttribute('aria-label', 'Passwords: Home');
  // A KeePass file (KDBX signature), outside the workspace.
  expect([...fs.readFileSync(vaultFile()).subarray(0, 4)]).toEqual([0x03, 0xd9, 0xa2, 0x9a]);
  expect(fs.existsSync(path.join(userData, 'workspace', 'Passwords'))).toBe(false);

  // A new entry starts with a strong password already made.
  await shell().getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Entry' }).click();
  const form = view().getByRole('form', { name: 'New entry' });
  const made = await form.getByLabel('Password', { exact: true }).inputValue();
  expect(made).toHaveLength(20);
  await form.getByRole('textbox', { name: 'Title' }).fill('Bank');
  await form.getByRole('textbox', { name: 'User name' }).fill('ann@example.com');
  await form.getByLabel('Password', { exact: true }).fill('Correct-Horse-9');
  await form.getByRole('textbox', { name: 'Website' }).fill('https://www.bank.example/login');
  await form.getByRole('textbox', { name: 'One-time code' }).fill('JBSW Y3DP EHPK 3PXP');
  await shot('02-new-entry.png');
  await form.getByRole('button', { name: 'Save' }).click();

  const card = view().getByRole('article', { name: 'Bank' });
  await expect(card).toContainText('ann@example.com');
  await expect(card.getByLabel('Hidden password')).toHaveText('••••••••••••');
  await expect(card.getByLabel('Code', { exact: true })).toHaveText(/^\d{3} \d{3}$/);
  // The page never had the password until Show.
  expect(await shell().content()).not.toContain('Correct-Horse-9');
  await card.getByRole('button', { name: 'Show' }).click();
  await expect(card.getByLabel('Password', { exact: true })).toHaveText('Correct-Horse-9');
  await shot('03-entry.png');
  await card.getByRole('button', { name: 'Hide' }).click();

  await shell().getByRole('complementary', { name: 'Passwords' }).getByRole('button', { name: /^One-time codes/ }).click();
  await expect(view().getByRole('list', { name: 'Entries' }).getByRole('button')).toHaveCount(1);

  // Lock: nothing of the vault is left on the page; the wrong password does not open it.
  await shell().getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Lock' }).click();
  const unlock = view().getByRole('form', { name: 'Unlock' });
  await expect(unlock).toContainText('Home is locked');
  expect(await shell().content()).not.toContain('ann@example.com');
  await unlock.getByLabel('Main password').fill('wrong one');
  await unlock.getByRole('button', { name: 'Unlock' }).click();
  await expect(unlock.getByRole('alert')).toHaveText('That password does not open this vault.');
  await shot('04-locked.png');
  await unlock.getByLabel('Main password').fill('Maple-otter-violin-quartz7');
  await unlock.getByRole('button', { name: 'Unlock' }).click();
  await expect(view().getByRole('list', { name: 'Entries' })).toContainText('Bank');
});
