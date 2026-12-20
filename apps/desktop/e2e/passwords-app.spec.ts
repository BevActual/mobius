import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, runInPage, startFixture, views, type Fixture, type Launched, removeTestData } from './harness';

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

async function start(env: Record<string, string> = {}, page = '/'): Promise<void> {
  mobius = await launch(fixture.origin + page, { userData, env });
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
  await expect(unlock.getByRole('alert')).toHaveText('That password does not open this vault. If it needs a key file too, choose it.');
  await shot('04-locked.png');
  await unlock.getByLabel('Main password').fill('Maple-otter-violin-quartz7');
  await unlock.getByRole('button', { name: 'Unlock' }).click();
  await expect(view().getByRole('list', { name: 'Entries' })).toContainText('Bank');

  // Sync with the person's other computers: the vault moves into the workspace folder their Mobius server carries,
  // stays open, and keeps saving there.
  const side = shell().getByRole('complementary', { name: 'Passwords' });
  await side.getByRole('button', { name: /^Home/ }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: 'Sync with your other computers' }).click();
  await expect(side.getByRole('button', { name: /^Home/ })).toContainText('Synced');
  const synced = path.join(userData, 'workspace', 'passwords', 'Home.kdbx');
  expect(fs.existsSync(synced) && !fs.existsSync(vaultFile())).toBe(true);
  await expect(view().getByRole('list', { name: 'Entries' })).toContainText('Bank');
});

test('sign-ins exported from another password manager come in once, and the export can then be deleted', async () => {
  const list = path.join(userData, 'bitwarden_export.csv');
  fs.writeFileSync(list, [
    'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp',
    'Banks,1,login,My bank,,,0,https://bank.example,ann@example.com,Bank-pass-1,JBSWY3DPEHPK3PXP',
    'Shops,0,login,Shop,,,0,https://shop.example/account,ann,Shop-pass-2,',
    ',0,login,Mail,,,0,https://mail.example,ann,Mail-pass-3,',
  ].join('\n'));
  await start({ MOBIUS_TEST_PASSWORDS_CSV: list });
  const make = view().getByRole('form', { name: 'Make a vault' });
  await make.getByRole('textbox', { name: 'Name' }).fill('Home');
  await make.getByLabel('Main password').fill('Maple-otter-violin-quartz7');
  await make.getByLabel('Again').fill('Maple-otter-violin-quartz7');
  await make.getByRole('button', { name: 'Make vault' }).click();
  await expect(view()).toHaveAttribute('aria-label', 'Passwords: Home');

  await shell().getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Bring in' }).click();
  let dialog = shell().getByRole('dialog', { name: 'Bring in bitwarden_export.csv' });
  await expect(dialog).toContainText('A list from Bitwarden');
  await expect(dialog.getByRole('status')).toHaveText('3 to bring in');
  await expect(dialog.getByRole('table', { name: 'What comes in' })).toContainText('bank.example');
  // The names come to the page; the passwords stay in the host.
  expect(await shell().content()).not.toContain('Bank-pass-1');
  await shot('05-bring-in.png');
  await dialog.getByRole('button', { name: 'Bring in 3' }).click();

  const done = shell().getByRole('dialog', { name: '3 entries brought in' });
  await expect(done).toContainText('From Bitwarden');
  await expect(done).toContainText('plain text');
  await shot('06-brought-in.png');
  await done.getByRole('button', { name: 'Delete bitwarden_export.csv' }).click();
  await expect(done).toContainText('is deleted');
  expect(fs.existsSync(list)).toBe(false);
  await done.getByRole('button', { name: 'Done' }).click();

  // The new group is open, with a group inside it for each of the list's folders.
  await expect(view().getByRole('list', { name: 'Entries' }).getByRole('button')).toHaveCount(3);
  const side = shell().getByRole('complementary', { name: 'Passwords' });
  await expect(side).toContainText('From Bitwarden');
  await expect(side).toContainText('Banks');
  await view().getByRole('list', { name: 'Entries' }).getByRole('button', { name: /My bank/ }).click();
  const card = view().getByRole('article', { name: 'My bank' });
  await expect(card.getByLabel('Code', { exact: true })).toHaveText(/^\d{3} \d{3}$/);
  await card.getByRole('button', { name: 'Show' }).click();
  await expect(card.getByLabel('Password', { exact: true })).toHaveText('Bank-pass-1');

  // The same list again: everything is already there.
  fs.writeFileSync(list, ['name,url,username,password,note', 'Mail,https://www.mail.example/,ann,Mail-pass-3,'].join('\n'));
  await shell().getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Bring in' }).click();
  dialog = shell().getByRole('dialog', { name: 'Bring in bitwarden_export.csv' });
  await expect(dialog).toContainText('A list from Chrome or Edge');
  await expect(dialog.getByRole('status')).toHaveText('0 to bring in · 1 already in this vault');
  await expect(dialog.getByRole('button', { name: 'Bring in 0' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('the Browser fills a sign-in from the open vault on its own site, and the page gets it from the host', { tag: '@shell', annotation: { type: 'needs the shell', description: "the browser's own pages and tabs" } }, async () => {
  await start();
  const make = view().getByRole('form', { name: 'Make a vault' });
  await make.getByRole('textbox', { name: 'Name' }).fill('Home');
  await make.getByLabel('Main password').fill('Maple-otter-violin-quartz7');
  await make.getByLabel('Again').fill('Maple-otter-violin-quartz7');
  await make.getByRole('button', { name: 'Make vault' }).click();
  await shell().getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Entry' }).click();
  const form = view().getByRole('form', { name: 'New entry' });
  await form.getByRole('textbox', { name: 'Title' }).fill('Fixture');
  await form.getByRole('textbox', { name: 'User name' }).fill('ann@example.com');
  await form.getByLabel('Password', { exact: true }).fill('Fill-me-in-7');
  await form.getByRole('textbox', { name: 'Website' }).fill(`${fixture.origin}/sign-in`);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(view().getByRole('article', { name: 'Fixture' })).toBeVisible();

  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Browser');
  await shell().keyboard.press('Enter');
  const address = shell().getByRole('textbox', { name: 'Address or question' });
  await address.fill(`${fixture.origin}/sign-in`);
  await address.press('Enter');
  const key = shell().getByRole('group', { name: 'Sign in' }).getByRole('button', { name: 'Fill sign-in for ann@example.com' });
  await expect(key).toBeVisible({ timeout: 10_000 });
  await shot('07-fill-key.png');
  // The key shows as soon as the address matches; the page's form can still be loading, so wait for it as a person would.
  await expect.poll(async () => { const tabs = await views(mobius!.app); return tabs[0] ? runInPage(mobius!.app, tabs[0].id, '!!document.getElementById("u")').catch(() => false) : false; }, { timeout: 10_000 }).toBe(true);
  await key.click();
  await expect(shell().getByRole('status').filter({ hasText: 'Press Sign in on the page' })).toBeVisible();
  const tab = (await views(mobius!.app))[0]!;
  expect(await runInPage(mobius!.app, tab.id, 'document.getElementById("u").value')).toBe('ann@example.com');
  expect(await runInPage(mobius!.app, tab.id, 'document.getElementById("p").value')).toBe('Fill-me-in-7');
  // The window itself never held the password.
  expect(await shell().content()).not.toContain('Fill-me-in-7');

  // Locked, the key goes.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Passwords');
  await shell().keyboard.press('Enter');
  await shell().getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Lock' }).click();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Browser');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('group', { name: 'Sign in' })).toHaveCount(0);
});

test('the security check finds weak, reused and breached passwords, and deleted entries wait in the Recycle bin', async () => {
  await start({ MOBIUS_PWNED_URL: `${fixture.origin}/pwned/` });
  const make = view().getByRole('form', { name: 'Make a vault' });
  await make.getByRole('textbox', { name: 'Name' }).fill('Home');
  await make.getByLabel('Main password').fill('Maple-otter-violin-quartz7');
  await make.getByLabel('Again').fill('Maple-otter-violin-quartz7');
  await make.getByRole('button', { name: 'Make vault' }).click();
  const add = async (title: string, password: string) => {
    await shell().getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Entry' }).click();
    const form = view().getByRole('form', { name: 'New entry' });
    await form.getByRole('textbox', { name: 'Title' }).fill(title);
    await form.getByLabel('Password', { exact: true }).fill(password);
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(view().getByRole('article', { name: title })).toBeVisible();
  };
  await add('Shop', 'password1');
  await add('Forum', 'password1');
  await add('Bank', 'q7#Lm2!vRt9z-Kp');

  // Weak and reused are found at once; the card says so.
  const side = shell().getByRole('complementary', { name: 'Passwords' });
  await side.getByRole('button', { name: /^Security check/ }).click();
  const check = view().getByRole('region', { name: 'Security check' });
  await expect(check).toContainText('2 entries need a new password. Breaches are not checked yet.');
  const entries = view().getByRole('list', { name: 'Entries' });
  await expect(entries.getByRole('button')).toHaveCount(2);
  await expect(entries.getByRole('button').first()).toContainText('Reused');
  // Breaches only when asked: one five-character prefix goes out, never a password or a whole hash.
  expect(fixture.hits.some((h) => h.startsWith('/pwned/'))).toBe(false);
  await check.getByRole('button', { name: 'Check for breaches' }).click();
  await expect(entries.getByRole('button').first()).toContainText('Breached');
  const asked = fixture.hits.filter((h) => h.startsWith('/pwned/'));
  expect(asked).toHaveLength(2);
  expect(asked).toContain('/pwned/E38AD');
  expect(asked.every((h) => /^\/pwned\/[0-9A-F]{5}$/.test(h))).toBe(true);
  await entries.getByRole('button', { name: /^Shop/ }).click();
  await expect(view().getByRole('article', { name: 'Shop' }).getByRole('note')).toContainText('Found in data breaches 2,427,683 times · Also used for 1 other entry · Weak.');
  await shot('05-security-check.png');

  // Delete puts an entry in the Recycle bin; Restore brings it back; Empty deletes it for good.
  await view().getByRole('article', { name: 'Shop' }).getByRole('button', { name: 'Delete entry' }).click();
  await expect(view().getByRole('status')).toContainText('Moved to the Recycle bin');
  await side.getByRole('button', { name: /^Recycle bin/ }).click();
  const bin = view().getByRole('list', { name: 'Recycle bin' });
  await expect(bin).toContainText('Shop');
  await shot('06-recycle-bin.png');
  await bin.getByRole('button', { name: 'Restore Shop' }).click();
  await expect(bin).toContainText('Deleted entries wait here');
  await side.getByRole('button', { name: /^All entries/ }).click();
  await view().getByRole('list', { name: 'Entries' }).getByRole('button', { name: /^Shop/ }).click();
  await view().getByRole('article', { name: 'Shop' }).getByRole('button', { name: 'Delete entry' }).click();
  await side.getByRole('button', { name: /^Recycle bin/ }).click();
  await view().getByRole('button', { name: 'Empty recycle bin' }).click();
  await shell().getByRole('alertdialog').getByRole('button', { name: 'Empty recycle bin' }).click();
  await expect(bin).toContainText('Deleted entries wait here');
  await side.getByRole('button', { name: /^All entries/ }).click();
  await expect(view().getByRole('list', { name: 'Entries' }).getByRole('button')).toHaveCount(2);
});

test('a vault locked with a key file as well opens only with both', async () => {
  const usb = path.join(userData, 'usb');
  fs.mkdirSync(usb, { recursive: true });
  const key = path.join(usb, 'Home.keyx');
  await start({ MOBIUS_TEST_PASSWORDS_KEYFILE_SAVE: key, MOBIUS_TEST_PASSWORDS_KEYFILE: key });
  const make = view().getByRole('form', { name: 'Make a vault' });
  await make.getByRole('textbox', { name: 'Name' }).fill('Home');
  await make.getByLabel('Main password').fill('Maple-otter-violin-quartz7');
  await make.getByLabel('Again').fill('Maple-otter-violin-quartz7');
  await make.getByRole('checkbox', { name: /Also lock it with a key file/ }).check();
  await expect(make).toContainText('keep a copy somewhere safe');
  await make.getByRole('button', { name: 'Make vault' }).click();
  await expect(view().getByRole('form', { name: 'Make a vault' })).toBeHidden();
  expect(fs.readFileSync(key, 'utf8')).toContain('<Version>2.0</Version>');
  // The settings name where the key file is; it is never in the workspace.
  expect(fs.readFileSync(path.join(userData, 'passwords.json'), 'utf8')).toContain('Home.keyx');

  await shell().getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Lock' }).click();
  const unlock = view().getByRole('form', { name: 'Unlock' });
  const keyGroup = unlock.getByRole('group', { name: 'Key file' });
  await expect(keyGroup).toContainText('Key file: Home.keyx');
  await shot('05-key-file.png');

  // Without the key file, the password alone does not open it.
  await keyGroup.getByRole('button', { name: 'None' }).click();
  await expect(keyGroup.getByRole('button', { name: 'It needs a key file too…' })).toBeVisible();
  await unlock.getByLabel('Main password').fill('Maple-otter-violin-quartz7');
  await unlock.getByRole('button', { name: 'Unlock' }).click();
  await expect(unlock.getByRole('alert')).toHaveText('That password does not open this vault. If it needs a key file too, choose it.');

  // Chosen again, both open it.
  await keyGroup.getByRole('button', { name: 'It needs a key file too…' }).click();
  await expect(keyGroup).toContainText('Key file: Home.keyx');
  await unlock.getByLabel('Main password').fill('Maple-otter-violin-quartz7');
  await unlock.getByRole('button', { name: 'Unlock' }).click();
  await expect(view().getByRole('form', { name: 'Unlock' })).toBeHidden();
});

test('an entry keeps its earlier versions, and an old password shows only when asked for', async () => {
  await start();
  const make = view().getByRole('form', { name: 'Make a vault' });
  await make.getByRole('textbox', { name: 'Name' }).fill('Home');
  await make.getByLabel('Main password').fill('Maple-otter-violin-quartz7');
  await make.getByLabel('Again').fill('Maple-otter-violin-quartz7');
  await make.getByRole('button', { name: 'Make vault' }).click();
  await shell().getByRole('group', { name: 'Add' }).getByRole('button', { name: 'Entry' }).click();
  const form = view().getByRole('form', { name: 'New entry' });
  await form.getByRole('textbox', { name: 'Title' }).fill('Bank');
  await form.getByRole('textbox', { name: 'User name' }).fill('ann@example.com');
  await form.getByLabel('Password', { exact: true }).fill('First-Pass-1');
  await form.getByRole('button', { name: 'Save' }).click();
  const card = view().getByRole('article', { name: 'Bank' });
  await expect(card).toContainText('ann@example.com');
  await card.getByRole('button', { name: 'Earlier versions' }).click();
  await expect(card.getByRole('region', { name: 'Earlier versions' })).toContainText('No earlier versions');
  await card.getByRole('button', { name: 'Hide earlier versions' }).click();

  // A new password and user name: the version before is kept.
  await card.getByRole('button', { name: 'Edit' }).click();
  const edit = view().getByRole('form', { name: 'Edit entry' });
  await edit.getByRole('textbox', { name: 'User name' }).fill('ann@bank.example');
  await edit.getByLabel('Password', { exact: true }).fill('Second-Pass-2');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(card).toContainText('ann@bank.example');
  await card.getByRole('button', { name: 'Earlier versions' }).click();
  const versions = card.getByRole('region', { name: 'Earlier versions' }).getByRole('listitem');
  await expect(versions).toHaveCount(1);
  await expect(versions.first()).toContainText('Password changed after');
  await expect(versions.first()).toContainText('User ann@example.com');
  expect(await shell().content()).not.toContain('First-Pass-1');
  await versions.first().getByRole('button', { name: /^Show the password from/ }).click();
  await expect(versions.first().getByLabel('Old password')).toHaveText('First-Pass-1');
  await shot('20-earlier-versions.png');
  await versions.first().getByRole('button', { name: /^Hide the password from/ }).click();
  await expect(versions.first().getByLabel('Hidden old password')).toBeVisible();
});
