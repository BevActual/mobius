import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';

/** Another program (Explorer, git, a script) renames or moves a project's folder while its files are open: what is typed still has somewhere to go. */
let fixture: Fixture, mobius: Launched | undefined, userData: string, code: string;
const shell = () => mobius!.shell;
const read = (...at: string[]) => { try { return fs.readFileSync(path.join(...at), 'utf8'); } catch { return null; } };
const first = (name: string) => shell().locator('.code-pane-main').getByRole('textbox', { name: `Contents of ${name}` });
const second = (name: string) => shell().locator('.code-pane-side').getByRole('textbox', { name: `Contents of ${name}` });
const type = async (at: ReturnType<typeof first>, text: string) => { await at.focus(); await shell().keyboard.press('Control+End'); await shell().keyboard.type(text); };
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `code-${name}.png`) }); } };

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-code-renamed-'));
  code = path.join(userData, 'workspace', 'code');
  fs.mkdirSync(path.join(code, 'planner', 'src'), { recursive: true });
  fs.writeFileSync(path.join(code, 'planner', 'src', 'budget.js'), 'one\n');
  fs.writeFileSync(path.join(code, 'planner', 'src', 'money.js'), 'two\n');
  deskFrom(userData, true);
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && mobius) console.log((await mobius.shell.locator('body').ariaSnapshot({ timeout: 2_000 }).catch(() => '')).slice(0, 6000));
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
  removeTestData(userData);
});

/** Code with budget.js in the first editor and money.js in the second. */
async function start(env: Record<string, string> = {}) {
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false, env });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Code');
  await shell().getByRole('option', { name: /^Code/ }).first().click();
  const quick = async (name: string) => {
    await shell().keyboard.press('Control+p');
    await shell().getByRole('combobox', { name: 'File to open' }).fill(name);
    // The project just opened may still be reading its files.
    await expect(shell().getByRole('option', { name: new RegExp(name.replace('.', '\\.')) }).first()).toBeVisible();
    await shell().keyboard.press('Enter');
  };
  await expect(shell().locator('.ui-panels[data-app="code"]').first()).toBeVisible();
  await quick('budget.js');
  await expect(first('src/budget.js')).toBeVisible();
  await first('src/budget.js').focus();
  await shell().keyboard.press('Control+\\');
  await expect(second('src/budget.js')).toBeFocused();
  await quick('money.js');
  await expect(second('src/money.js')).toHaveValue('two\n');
}

test('a project renamed by another program is found by its new name, and what is typed in both editors saves there', async () => {
  await start();
  await type(first('src/budget.js'), 'typed');
  await type(second('src/money.js'), 'too');
  fs.renameSync(path.join(code, 'planner'), path.join(code, 'offsite'));
  await shell().keyboard.press('Control+s');
  await expect.poll(() => read(code, 'offsite', 'src', 'money.js')).toMatch(/^two\ntoo\n?$/);
  // The first editor keeps its typing under the new name, and saves there too.
  await expect(first('src/budget.js')).toHaveValue('one\ntyped');
  await first('src/budget.js').focus();
  await shell().keyboard.press('Control+s');
  await expect.poll(() => read(code, 'offsite', 'src', 'budget.js')).toMatch(/^one\ntyped\n?$/);
  await expect(shell().getByRole('alert')).toHaveCount(0);
  expect(fs.existsSync(path.join(code, 'planner'))).toBe(false);

  // Coming back to the window is enough; nothing has to be saved first.
  await type(first('src/budget.js'), 'more');
  fs.renameSync(path.join(code, 'offsite'), path.join(code, 'retreat'));
  await shell().evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => shell().evaluate(() => JSON.parse(window.localStorage.getItem('mobius.code.last') ?? '{}').project as string)).toBe('retreat');
  await expect(first('src/budget.js')).toHaveValue(/more$/);
  await expect(second('src/money.js')).toHaveValue(/too\n?$/);
  await expect(shell().getByRole('alert')).toHaveCount(0);
});

test('a project moved away can have a copy of what was typed saved, and goes on once its folder is chosen', async () => {
  const away = path.join(userData, 'elsewhere', 'planner');
  await start({ MOBIUS_TEST_CODE_FOLDER: away });
  await type(second('src/money.js'), 'too');
  await type(first('src/budget.js'), 'typed');
  fs.mkdirSync(path.dirname(away));
  fs.renameSync(path.join(code, 'planner'), away);
  await shell().keyboard.press('Control+s');
  const lost = shell().getByRole('alert').filter({ hasText: 'The folder of planner isn’t where it was' });
  await expect(lost).toContainText('What you typed is still here');
  await shot('folder-gone');
  // Nothing is made at the old place.
  expect(fs.existsSync(path.join(code, 'planner'))).toBe(false);

  await lost.getByRole('button', { name: 'Save a copy…' }).click();
  await expect(lost).toContainText('Saved a copy:');
  expect(read(away, 'planner', 'src', 'budget.js')).toBe('one\ntyped');
  expect(read(away, 'planner', 'src', 'money.js')).toBe('two\ntoo');

  await lost.getByRole('button', { name: 'Choose its folder…' }).click();
  await expect(lost).toHaveCount(0);
  // The save that was waiting is made.
  await expect.poll(() => read(away, 'src', 'budget.js')).toMatch(/^one\ntyped\n?$/);
  await second('src/money.js').focus();
  await shell().keyboard.press('Control+s');
  await expect.poll(() => read(away, 'src', 'money.js')).toMatch(/^two\ntoo\n?$/);
});
