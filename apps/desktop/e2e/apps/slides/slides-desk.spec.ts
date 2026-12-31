import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { says, startModel, type ModelFixture } from '../../model-fixture';
import { barTools, launch, removeTestData, resizeWindow, runTool, startFixture, type Fixture, type Launched } from '../../harness';

/** Slides with the Desk on, where it has no side bar: the picked box's tools beside it, and the time while presenting. */
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture;
let userData: string;
const DECK = `# Kestrel P2, ready to roll

Notes:
Welcome, everyone.

---

<!-- box: {"kind":"text","x":8,"y":24,"w":56,"h":30,"text":"Two running\\nchassis by Friday","size":3,"color":"#1d1a2e"} -->
<!-- box: {"kind":"rect","x":68,"y":60,"w":24,"h":26,"text":"8 packs","fill":"#ffcc00"} -->
<!-- box: {"kind":"table","x":8,"y":62,"w":50,"h":24,"table":{"rows":[["Part","Ready"],["Motors","2"]],"header":true}} -->

Notes:
Say this first: both chassis leave the floor on Friday.

---

<!-- style: dark -->
## One motor, one bolt pattern

---

<!-- style: accent -->
## Questions
`;
const file = () => path.join(userData, 'workspace', 'slides', 'Presentations', 'Investor update.md');
const saved = () => fs.readFileSync(file(), 'utf8');
const shell = () => mobius!.shell;
const slides = () => shell().getByRole('navigation', { name: 'Slides' });
const box = (name: RegExp) => shell().locator('.slides-canvas').getByRole('button', { name });
const beside = () => shell().getByRole('toolbar', { name: 'Chosen box', exact: true });
const pick = async (tool: string | RegExp, row: string) => { await beside().getByRole('button', { name: tool }).click(); await shell().getByRole('menuitem', { name: row, exact: true }).or(shell().getByRole('menuitemcheckbox', { name: row, exact: true })).click(); await expect(shell().locator('.ui-menu:visible')).toHaveCount(0); };
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().mouse.move(5, 500); await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `slides-${name}.png`) }); } };

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-slides-desk-'));
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), DECK);
  model = await startModel([says(['Shorter now.'])]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().locator('.one-bar').first()).toBeVisible({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Back to the Desk');
  await expect(shell().getByRole('option').first()).toHaveAccessibleName(/^Back to the Desk/);
  await shell().keyboard.press('Enter');
  const desk = shell().getByRole('region', { name: 'The Desk' });
  await desk.getByRole('button', { name: 'All apps' }).click();
  await desk.getByRole('dialog', { name: 'All apps' }).getByRole('button', { name: 'Slides', exact: true }).click();
  await desk.getByRole('dialog', { name: 'Slides', exact: true }).getByRole('group', { name: 'Carry on' }).getByRole('button', { name: /Investor update/ }).click();
  await slides().getByRole('button', { name: /^Slide 2: / }).click();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});

test('the picked box has its font, size, bold and color beside it, and the bar stays still', async () => {
  const tools = await barTools(shell()).getByRole('button').count();
  await expect(barTools(shell()).getByRole('button', { name: 'Format', exact: true })).toHaveCount(0);
  await box(/^Text box: Two running/).click();
  await expect(beside()).toBeVisible();
  expect(await barTools(shell()).getByRole('button').count()).toBe(tools);
  const words = (await box(/^Text box: Two running/).boundingBox())!, at = (await beside().boundingBox())!;
  expect(at.y + at.height).toBeLessThanOrEqual(words.y);
  expect(Math.abs(at.x - words.x)).toBeLessThan(3);
  await expect(beside().getByRole('button', { name: 'Size: 65' })).toBeVisible();
  await shot('beside');
  if (process.env.MOBIUS_SCREENS) {
    await shell().emulateMedia({ colorScheme: 'dark' });
    await shot('beside-dark');
    await shell().emulateMedia({ colorScheme: 'light' });
    for (const [w, h] of [[1000, 760], [720, 760]] as const) { await resizeWindow(mobius!.app, w, h); await expect.poll(() => shell().evaluate(() => innerWidth)).toBeLessThanOrEqual(w); await shot(`beside-${w}`); }
    await resizeWindow(mobius!.app, 1440, 900);
    await expect.poll(() => shell().evaluate(() => innerWidth)).toBeGreaterThan(1300);
  }
  await pick(/^Font/, 'Serif');
  await pick(/^Size/, '44');
  await beside().getByRole('button', { name: 'Bold' }).click();
  await expect(beside().getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
  await beside().getByRole('button', { name: 'Text color' }).click();
  await shell().getByRole('button', { name: 'Blue', exact: true }).click();
  await expect.poll(saved).toContain('"text":"**Two running**\\n**chassis by Friday**","size":2.04,"font":"serif","color":"#0a84ff"');
  await expect(box(/^Text box/).locator('strong').first()).toHaveCSS('font-family', /Georgia/);
  // The rest is one step further, and is found by name.
  await runTool(shell(), 'Mono font');
  await expect.poll(saved).toContain('"font":"mono"');
  await beside().getByRole('button', { name: 'More' }).click();
  await shell().getByRole('menuitem', { name: /^Delete box/ }).click();
  await expect(beside()).toHaveCount(0);
  await expect(box(/^Text box/)).toHaveCount(0);
});

test('a table and a shape have what is their own beside them; several boxes are arranged together', async () => {
  await box(/^Table/).click();
  await expect(beside().getByRole('button', { name: 'Bold' })).toHaveCount(0);
  await pick('Rows and columns', 'Row below');
  await expect.poll(saved).toContain('["Motors","2"],["",""]');
  await box(/^Rectangle/).click();
  await expect(beside().getByRole('button', { name: 'Fill' })).toBeVisible();
  await box(/^Table/).click({ modifiers: ['Shift'] });
  const both = shell().getByRole('toolbar', { name: 'Chosen boxes' });
  await expect(both).toContainText('2 selected');
  await both.getByRole('button', { name: 'More' }).click();
  await shell().getByRole('menuitem', { name: 'Align top' }).click();
  await expect.poll(async () => Math.round((await box(/^Table/).boundingBox())!.y - (await box(/^Rectangle/).boundingBox())!.y)).toBe(0);
});

test('Mobius beside the box asks about its words', async () => {
  await box(/^Text box: Two running/).click();
  await beside().getByRole('button', { name: 'Ask Mobius about this' }).click();
  const ask = shell().getByRole('dialog', { name: 'Ask Mobius' });
  await expect(ask).toContainText('With the words you selected');
  await ask.getByRole('textbox', { name: 'Ask Mobius' }).fill('Say it shorter');
  await shell().keyboard.press('Enter');
  await expect(ask).toContainText('Shorter now.');
  expect(JSON.stringify(model.requests)).toContain('chassis by Friday');
});

test('with a time set for the talk, the presenter sees the time, and whether it is going to plan; with none, only the clock', async () => {
  const play = () => shell().locator('.one-bar').getByRole('button', { name: 'Play', exact: true });
  const top = shell().locator('.slide-presenter-top');
  await play().click();
  await shell().keyboard.press('p');
  await expect(top).toContainText('2 of 4');
  await expect(top).not.toContainText('minutes');
  await expect(shell().locator('.slide-presenter-pace')).toHaveCount(0);
  await top.getByRole('button', { name: 'Stop' }).click();

  await shell().locator('.one-bar').getByRole('button', { name: /Investor update/ }).click();
  await shell().getByRole('menuitemcheckbox', { name: 'Format' }).or(shell().getByRole('menuitem', { name: 'Format' })).click();
  const format = shell().getByRole('complementary', { name: 'Format' });
  await format.getByRole('radio', { name: 'Deck' }).click();
  await format.getByRole('spinbutton', { name: /Time for the talk/ }).fill('10');
  await expect.poll(saved).toContain('<!-- theme: {"minutes":10} -->');
  await shot('format');
  await format.getByRole('button', { name: 'Play from the start' }).click();
  await shell().keyboard.press('p');
  await expect(top).toContainText('of 10 minutes');
  await expect(shell().locator('.slide-presenter-pace')).toHaveText('On time. You have about two and a half minutes left on this slide.');
  await shell().locator('.slide-presenter-strip').getByRole('button', { name: /^Slide 2/ }).click();
  await expect(top).toContainText('2 of 4');
  await expect(shell().locator('.slide-presenter-pace')).toHaveText('You are about two and a half minutes ahead.');
  await shot('presenter');
  await shell().keyboard.press('Escape');
  await expect(shell().locator('.slide-play')).toHaveCount(0);
});
