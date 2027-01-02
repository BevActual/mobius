// A change of Mobius's that waits belongs to its own page, also when another page is shown in between.
import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, resizeWindow, startFixture, toDesk, type Fixture, type Launched } from '../../harness';
import { callsTool, says, startModel, type ModelFixture } from '../../model-fixture';

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const at = (p: string) => path.join(userData, 'workspace', p);
const put = (p: string, what: string) => { fs.mkdirSync(path.dirname(at(p)), { recursive: true }); fs.writeFileSync(at(p), what); };
test.beforeEach(async () => { fixture = await startFixture(); userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-changes-stay-')); });
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

for (const [app, folder] of [['docs', 'Work'], ['notes', 'Home']] as const) {
  test(`${app}: another page shown in between leaves a waiting change as it was, and Discard puts back the page’s own words`, async () => {
    const file = `${app}/${folder}/Test plan.md`, was = '# Test plan\n\nWhat the sled costs.\n\nThat is all.\n';
    put(file, was);
    put(`${app}/${folder}/Other words.md`, '# Other words\n\nNothing waits here.\n');
    model = await startModel([callsTool('files-edit', { path: file, old: 'That is all.', new: 'That is all.\n\nThree things are left.' }), says(['Added it.'])]);
    mobius = await launch(fixture.origin + '/', { userData, desk: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
    const shell = mobius.shell, page = shell.locator('.ProseMirror').filter({ visible: true }).first(), changed = page.locator('.doc-change-new');
    await resizeWindow(mobius.app, 1440, 900);
    await toDesk(shell);
    const find = shell.getByRole('combobox', { name: 'Find apps, pages and commands' });
    const open = async (name: string) => { await shell.keyboard.press('Control+k'); await find.fill(name); await shell.getByRole('option', { name: new RegExp(`^${name}`) }).first().click(); };
    await find.fill('Please add what is left at the end of my plan');
    await shell.waitForTimeout(400);
    await shell.keyboard.press('Enter');
    await shell.getByRole('button', { name: 'Allow once' }).first().click();
    await expect.poll(() => fs.readFileSync(at(file), 'utf8')).toContain('Three things');
    await expect(shell.getByText('Added it.').first()).toBeVisible();
    await open('Test plan');
    await expect(changed).toHaveText(['Three things are left.']);
    await open('Other words');
    await expect(page).toContainText('Nothing waits here.');
    await open('Test plan');
    await expect(page).toContainText('What the sled costs.');
    await shell.waitForTimeout(800);
    if (process.env.MOBIUS_SCREENS) await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `${app}-changes-stay.png`) });
    await expect.soft(changed).toHaveText(['Three things are left.']);
    await page.getByRole('button', { name: 'Discard this change' }).first().click();
    await expect.poll(() => fs.readFileSync(at(file), 'utf8')).not.toContain('Three things');
    expect(fs.readFileSync(at(file), 'utf8')).toBe(was);
  });
}

/** One turn that changes these files, the words `was` in each becoming `now`, allowed and done, with the Desk in front. */
async function changesBoth(files: readonly string[], was: string, now: string): Promise<void> {
  model = await startModel([...files.map((file) => callsTool('files-edit', { path: file, old: was, new: now })), says(['Changed both.'])]);
  mobius = await launch(fixture.origin + '/', { userData, desk: true, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const { shell } = mobius;
  await resizeWindow(mobius.app, 1440, 900);
  await toDesk(shell);
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Please say what the sled costs in both');
  await shell.waitForTimeout(400);
  await shell.keyboard.press('Enter');
  for (const file of files) {
    await shell.getByRole('button', { name: 'Allow once' }).first().click();
    await expect.poll(() => fs.readFileSync(at(file), 'utf8')).toContain(now);
  }
  await expect(shell.getByText('Changed both.').first()).toBeVisible();
}
const keptNow = () => mobius!.shell.evaluate(async () => { const got = await window.mobius.changes.keptTurns!(); return got.ok ? got.turns.flatMap((t) => t.kept) : []; });

for (const [app, folder] of [['docs', 'Work'], ['notes', 'Home']] as const) {
  test(`${app}: Keep on one page leaves the same turn’s change on another to be seen`, async () => {
    const files = [`${app}/${folder}/First plan.md`, `${app}/${folder}/Other plan.md`];
    files.forEach((file, i) => put(file, `# ${i ? 'Other' : 'First'} plan\n\nThe sled.\n`));
    await changesBoth(files, 'The sled.', 'The sled costs 6500.');
    const { shell } = mobius!, page = shell.locator('.ProseMirror').filter({ visible: true }).first(), changed = page.locator('.doc-change-new');
    const open = async (name: string) => { await shell.keyboard.press('Control+k'); await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name); await shell.getByRole('option', { name: new RegExp(`^${name}`) }).first().click(); await expect(page).toContainText(name); };
    await open('First plan');
    await expect(changed).toHaveText(['The sled costs 6500.']);
    await page.getByRole('button', { name: 'Keep this change' }).click();
    await expect(changed).toHaveCount(0);
    await expect.poll(keptNow).toEqual([files[0]]);
    await open('Other plan');
    await expect(changed).toHaveText(['The sled costs 6500.']);
    await page.getByRole('button', { name: 'Keep this change' }).click();
    await expect.poll(keptNow).toEqual(files);
    // Kept stays kept.
    await open('First plan');
    await shell.waitForTimeout(500);
    await expect(changed).toHaveCount(0);
  });
}

