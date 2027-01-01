import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barTools, deskFrom, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

/** Code with the Desk on (docs/design/apps-and-the-desk.md): the file alone, one capsule at the foot, Mobius's changes answered on their lines. */
const BUDGET = `// Splits a budget between teams by headcount.
const { roundCents } = require('./money');

/** Each team's share of the total, to the cent. */
function split(total, teams) {
  const people = teams.reduce((sum, t) => sum + t.people, 0);
  if (people === 0) return teams.map((t) => ({ ...t, share: 0 }));

  const shares = teams.map((t) => ({
    ...t,
    share: roundCents((total * t.people) / people),
  }));
  return shares;
}

/** What one person costs, for the summary. */
function perPerson(total, teams) {
  const people = teams.reduce((sum, t) => sum + t.people, 0);
  return total / people;
}

module.exports = { split, perPerson };
`;
const CENTS = `
  // The last team takes the cents that rounding leaves over.
  const given = shares.reduce((sum, t) => sum + t.share, 0);
  shares[shares.length - 1].share += roundCents(total - given);
  return shares;`;
const FILES: Record<string, string> = {
  'src/budget.js': BUDGET,
  'src/money.js': '/** Rounds to whole cents. */\nfunction roundCents(n) {\n  return Math.round(n * 100) / 100;\n}\n\nmodule.exports = { roundCents };\n',
  'tests/budget.test.js': "const test = require('node:test');\nconst assert = require('node:assert');\nconst { split } = require('../src/budget');\n\ntest('nobody, no shares', () => assert.deepEqual(split(10, []), []));\ntest('one team takes it all', () => assert.equal(split(10, [{ people: 2 }])[0].share, 10));\n",
  'package.json': '{\n  "name": "offsite-planner",\n  "scripts": {\n    "hello": "node -e \\"console.log(\'hello from run\')\\"",\n    "dev": "node -e \\"console.log(\'serving\'); setInterval(() => {}, 1000)\\""\n  }\n}\n',
  'README.md': '# Offsite planner\n\nSplits the offsite budget between teams.\n',
};

let fixture: Fixture, model: ModelFixture, mobius: Launched | undefined, userData: string, project: string;
const shell = () => mobius!.shell;
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: project, encoding: 'utf8' });
const foot = () => shell().getByRole('toolbar', { name: 'Run and check' });
const editor = () => shell().getByRole('textbox', { name: 'Contents of src/budget.js' });
const budget = () => { try { return fs.readFileSync(path.join(project, 'src', 'budget.js'), 'utf8'); } catch { return null; } };
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `code-${name}.png`) }); } };

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-code-desk-'));
  project = path.join(userData, 'workspace', 'code', 'offsite-planner');
  for (const [name, text] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true }); fs.writeFileSync(path.join(project, name), text); }
  git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-qm', 'Start');
  fs.writeFileSync(path.join(userData, 'code-tests.json'), JSON.stringify({ 'offsite-planner': 'node --test tests/budget.test.js' }));
  deskFrom(userData, true);
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus && mobius) console.log((await mobius.shell.locator('body').ariaSnapshot({ timeout: 2_000 }).catch(() => '')).slice(0, 6000));
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});

async function start(replies: ModelReply[] = []) {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await openCode();
}
async function openCode() {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Code');
  await shell().getByRole('option', { name: /^Code/ }).first().click();
  await expect(shell().locator('.ui-panels[data-app="code"]').first()).toBeVisible();
  await shell().getByRole('region', { name: 'Code' }).getByRole('button', { name: /budget\.js/ }).first().click();
  await expect(editor()).toBeVisible();
}

test('the capsule at the foot runs, tests, and opens the changes and the terminal, and Code remembers what stays open', async () => {
  await start();
  // The file alone: no list, no words to switch between, and the whole capsule at the foot.
  await expect(shell().getByRole('radiogroup', { name: 'Work on' })).toHaveCount(0);
  await expect(barTools(shell()).getByRole('button', { name: 'Search', exact: true })).toBeVisible();
  await expect(foot().getByRole('button', { name: 'Run', exact: true })).toBeVisible();
  await expect(foot().getByRole('button', { name: 'No changes' })).toBeVisible();
  await shot('light');

  // Run: with nothing run yet it asks what to run, and after that it runs the same again.
  await foot().getByRole('button', { name: 'Run', exact: true }).click();
  await shell().getByRole('option', { name: /npm run dev/ }).click();
  await expect(foot().getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await foot().getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(foot().getByRole('button', { name: 'Run', exact: true })).toBeVisible();
  await foot().getByRole('button', { name: 'Ways to run' }).click();
  await shell().getByRole('menuitem', { name: /Run something else/ }).click();
  await shell().getByRole('option', { name: /npm run hello/ }).click();
  await expect(shell().getByRole('region', { name: 'Console' })).toContainText('hello from run');

  // Tests: opens the panel; what it found stands at the foot, until a file changes.
  await foot().getByRole('button', { name: 'Tests', exact: true }).click();
  const tests = shell().getByRole('region', { name: 'Tests' });
  await tests.getByRole('button', { name: 'Run', exact: true }).click();
  const passed = foot().getByRole('button', { name: '2 tests pass' });
  await expect(passed).toBeVisible();
  await passed.click();
  await expect(tests).toHaveCount(0);
  await expect(passed).not.toHaveAttribute('data-old', /.*/);

  // The bar's Undo is the editor's own.
  await editor().focus();
  await shell().keyboard.press('Control+Home');
  await shell().keyboard.type('/*1*/');
  await shell().getByRole('button', { name: /^Undo/ }).first().click();
  await expect(editor()).toHaveValue(BUDGET);
  await shell().getByRole('button', { name: /^Redo/ }).first().click();
  await expect(editor()).toHaveValue(`/*1*/${BUDGET}`);
  await shell().keyboard.press('Control+s');
  await expect.poll(budget).toBe(`/*1*/${BUDGET}`);
  await expect(foot().locator('.code-foot-tests')).toHaveAttribute('data-old', 'true');

  // Changes: opens at the side with the commit in it, and is still open after a restart.
  await foot().getByRole('button', { name: '1 change' }).click();
  const changes = shell().getByRole('region', { name: 'Changes' }).first();
  await expect(changes.getByRole('button', { name: 'Commit…' })).toBeVisible();
  await foot().getByRole('button', { name: 'Terminal' }).click();
  await expect(foot().getByRole('button', { name: 'Terminal' })).toHaveAttribute('aria-pressed', 'true');
  await shot('kept-open');
  await foot().getByRole('button', { name: 'Terminal' }).click();
  await mobius!.close({ keepUserData: true });
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  // The window opens on Code again by itself; opening it from here as well would race that.
  await expect(foot()).toBeVisible({ timeout: 20_000 });
  await expect(foot().getByRole('button', { name: '1 change' })).toHaveAttribute('aria-pressed', 'true');
});

test('a file opened again is at the line it was left on', async () => {
  await start();
  await shell().getByRole('textbox', { name: 'Contents of src/budget.js' }).focus();
  await shell().keyboard.press('Control+g');
  await shell().getByRole('textbox', { name: 'Line number' }).fill('7');
  await shell().keyboard.press('Enter');
  const line = shell().locator('.code-editor').getByText(/^Ln 7, Col 1/);
  await expect(line).toBeVisible();
  // Resting there a moment is what keeps it.
  await expect.poll(() => shell().evaluate(() => localStorage.getItem('mobius.stops') ?? '')).toContain('budget.js, line 7');
  await shell().reload();
  await expect(line).toBeVisible({ timeout: 15_000 });
});

test('files and branches stand at the left, other projects are under the name, and what left the bar is still found', async () => {
  await start();
  const list = shell().locator('.ui-dock[data-stands]');
  await expect(list.getByRole('tree', { name: 'Files in offsite-planner' })).toBeVisible();
  await expect(list.getByRole('button', { name: /^main/ })).toBeVisible();
  await shot('list');
  await list.getByRole('button', { name: /Earlier versions/ }).click();
  await expect(shell().getByRole('region', { name: 'History' })).toContainText('Start');
  await shell().getByRole('button', { name: /^File: / }).click();
  const menu = shell().getByRole('menu').first();
  for (const name of ['Split the editor', 'Compare with the last commit', 'Close file', 'offsite-planner', 'Problems']) await expect(menu.getByText(name, { exact: true })).toBeVisible();
  await shot('name');
  await menu.getByText('Compare with the last commit', { exact: true }).click();
  // A comparison has nothing typed to take back, and its own way out.
  await expect(shell().getByRole('button', { name: /^Undo/ }).first()).toBeDisabled();
  await shell().getByRole('button', { name: 'Done', exact: true }).click();
  await expect(editor()).toBeVisible();
});

test('Mobius’s changes are answered one by one under their own lines', async () => {
  const second = '  return people ? roundCents(total / people) : 0;';
  const at = 'code/offsite-planner/src/budget.js';
  await start([
    callsTool('files-edit', { path: at, old: '\n  return shares;', new: `\n${CENTS}` }),
    says(['The shares now add up. The last team takes the cents that rounding leaves over.']),
    callsTool('files-edit', { path: at, old: '// Splits a budget', new: '// Shares a budget' }),
    callsTool('files-edit', { path: at, old: '  return total / people;', new: second }),
    says(['No division by zero.']),
  ]);
  await openMobius();
  const composer = shell().getByRole('textbox', { name: 'Message Mobius' });
  const ask = async (words: string) => {
    await composer.fill(words);
    await composer.press('Enter');
  };
  await ask('Make the shares add up');
  const change = shell().getByRole('region', { name: 'Suggested change' });
  await expect(change.locator('.change-float')).toHaveCount(1);
  await expect(change.locator('.change-float')).toContainText('The shares now add up');
  await shot('change');
  if (process.env.MOBIUS_SCREENS) {
    await shell().locator('.one-ask').click();
    await shot('alone');
    await shell().emulateMedia({ colorScheme: 'dark' });
    await shot('dark');
    await shell().emulateMedia({ colorScheme: 'light' });
    await resizeWindow(mobius!.app, 720, 760);
    await shot('alone-720');
    await resizeWindow(mobius!.app, 1000, 760);
    await shot('alone-1000');
    await resizeWindow(mobius!.app, 1440, 900);
    await openMobius();
  }
  await change.getByRole('button', { name: /^Keep/ }).click();
  await expect(change).toHaveCount(0);
  await expect(editor()).toHaveValue(BUDGET.replace('\n  return shares;', `\n${CENTS}`));

  // Two changes in one turn: one is undone, the other kept, each by its own bar.
  await ask('Guard the division');
  await expect(change.locator('.change-float')).toHaveCount(2);
  await shot('two-changes');
  await change.locator('.change-float').first().getByRole('button', { name: /^Discard/ }).click();
  await expect.poll(budget).toContain('// Splits a budget');
  await expect(change.locator('.change-float')).toHaveCount(1);
  await change.locator('.change-float').getByRole('button', { name: /^Keep/ }).click();
  await expect(change).toHaveCount(0);
  expect(budget()).toContain(second);
});

async function openMobius() {
  await shell().locator('.one-ask').click();
  await shell().locator('.ask-box').getByRole('button', { name: /^(Open the side panel|See what it needs|Keep talking|Open in chat|Choose an AI)$/ }).click();
}

test('a new file takes the keyboard, and Run offers the open file where the project names nothing', async () => {
  fs.rmSync(path.join(project, 'package.json'));
  await start();
  await barTools(shell()).getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'New file…' }).click();
  await shell().getByRole('textbox', { name: 'File name' }).fill('second.js');
  await shot('name-a-file');
  await shell().keyboard.press('Enter');
  const made = shell().getByRole('textbox', { name: 'Contents of second.js' });
  await expect(made).toBeFocused();
  await shell().keyboard.type("console.log('from the ' + 'new file');");
  await expect(made).toHaveValue(/from the/);

  // What is typed and not saved yet is what runs.
  await foot().getByRole('button', { name: 'Run', exact: true }).click();
  await expect(shell().getByRole('option', { name: /node second\.js/ })).toContainText('the open file');
  await shell().keyboard.press('Enter');
  const output = shell().getByRole('region', { name: 'Console' });
  await expect(output).toContainText('from the new file');
  expect(fs.readFileSync(path.join(project, 'second.js'), 'utf8')).toContain('from the');
  await shot('console');

  // In a small window the list lies over the page: a file picked in it takes the keyboard too, as the list goes.
  await resizeWindow(mobius!.app, 720, 760);
  // The list leaves its place at the side a moment after the window is small; the key before that would fold it there.
  await expect(shell().getByRole('button', { name: 'Show the list', exact: true })).toBeVisible();
  await shell().keyboard.press('Alt+l');
  await shell().getByRole('dialog', { name: 'Explorer', exact: true }).getByRole('treeitem', { name: /README\.md/ }).click();
  await expect(shell().getByRole('textbox', { name: 'Contents of README.md' })).toBeFocused();
});

test('from nothing: a project is named, a file made in it, and the typing is in the file', async () => {
  fs.rmSync(project, { recursive: true });
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, openMobius: false, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Code');
  await shell().getByRole('option', { name: /^Code/ }).first().click();
  await shell().getByRole('region', { name: 'Explorer' }).getByRole('button', { name: 'New project' }).click();
  await expect(shell().getByRole('textbox', { name: 'Project name' })).toBeFocused();
  await shot('name-a-project');
  await shell().keyboard.type('Tasks');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('textbox', { name: 'Project name' })).toHaveCount(0);
  await barTools(shell()).getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'New file…' }).click();
  await shell().getByRole('textbox', { name: 'File name' }).fill('list.js');
  await shell().keyboard.press('Enter');
  const made = shell().getByRole('textbox', { name: 'Contents of list.js' });
  await expect(made).toBeFocused();
  await shell().keyboard.type('const left = 2;');
  await expect(made).toHaveValue('const left = 2;');
});
