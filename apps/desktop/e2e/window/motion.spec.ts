import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, openNamed, openSettings, removeTestData, startFixture, type Fixture, type Launched, goToSection } from '../harness';
import { startModel, type ModelFixture } from '../model-fixture';

let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-motion-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'sheets', 'Ledger'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'sheets', 'Ledger', 'Sheet 1.csv'), 'Item,Amount\nRent,1200\n');
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'chat-model' } });
  await expect(mobius.shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  // The test window is hidden, where nothing animates; this one is watched, so motion runs as it does on screen.
  await mobius.shell.evaluate(() => document.documentElement.setAttribute('data-motion-always', ''));
});
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await model.close(); await fixture.close(); removeTestData(userData); });

/** The animations running on the message box's + menu: their keyframes' properties and length. */
const menuMotion = (shell: Page) => shell.evaluate(() => document.querySelector('.popmenu-list')?.getAnimations().map((a) => {
  const effect = a.effect as KeyframeEffect;
  const frames = effect.getKeyframes();
  return { props: [...new Set(frames.flatMap((f) => Object.keys(f).filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k))))].sort(), duration: effect.getTiming().duration, last: frames.at(-1) };
}) ?? null);

test('a menu grows out of its button and goes back into it when it closes', async () => {
  const shell = mobius!.shell;
  await shell.getByRole('button', { name: 'Add context', exact: true }).click();
  const opening = await menuMotion(shell);
  expect(opening?.some((a) => a.props.includes('transform') && a.props.includes('opacity'))).toBe(true);
  await shell.keyboard.press('Escape');
  // Still there for a moment, on its way out: shrinking and fading toward the button, quicker than it came.
  const leaving = await menuMotion(shell);
  expect(leaving?.some((a) => a.duration === 150 && a.last?.opacity === '0' || a.last?.opacity === 0)).toBe(true);
  await expect(shell.locator('.popmenu-list')).toHaveCount(0);
});

test('with Reduce Motion a menu fades, rather than moving or not animating at all', async () => {
  const shell = mobius!.shell;
  await shell.emulateMedia({ reducedMotion: 'reduce' });
  await shell.getByRole('button', { name: 'Add context', exact: true }).click();
  const opening = await menuMotion(shell);
  expect(opening).toEqual([expect.objectContaining({ props: ['opacity'], duration: 150 })]);
  // And nothing repeats: the mark that moves while Mobius works stands still.
  expect(await shell.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--dur-loop').trim())).toMatch(/^0m?s$/);
});

test('the message box says what it would ask about in the app that is showing, Settings included', async () => {
  const shell = mobius!.shell;
  const ask = shell.getByRole('complementary', { name: 'Agent', exact: true }).getByRole('textbox', { name: 'Message Mobius' });
  const open = async (name: string) => {
    await shell.keyboard.press('Control+k');
    await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
    await shell.keyboard.press('Enter');
  };
  await open('Calendar');
  await expect(ask).toHaveAttribute('placeholder', 'Ask about your calendar');
  await openSettings(shell);
  await expect(ask).toHaveAttribute('placeholder', 'Ask about settings');
  await openSettings(shell);
  await open('Mail');
  await expect(ask).toHaveAttribute('placeholder', 'Ask about your mail');
});

test('a field shows one soft focus ring: never a ring inside a ring', async () => {
  const shell = mobius!.shell;
  const rings = (selector: string) => shell.evaluate((s) => {
    const field = document.querySelector<HTMLElement>(s)!;
    const box = field.closest('.hub-search, .settings-search') as HTMLElement | null;
    const ring = (el: HTMLElement) => { const st = getComputedStyle(el); return (st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0 ? 1 : 0) + (st.boxShadow !== 'none' && /0px 0px 0px [1-9]/.test(st.boxShadow) ? 1 : 0); };
    return ring(field) + (box ? ring(box) : 0);
  }, selector);
  // Settings' search field, reached from the keyboard.
  await openSettings(shell);
  await shell.keyboard.press('Shift');
  await shell.getByRole('searchbox', { name: 'Search settings' }).focus();
  expect(await rings('input[aria-label="Search settings"]')).toBe(1);
  await openSettings(shell);
});

/** The animations running on the left dock: their keyframes' properties and length. */
const dockMotion = (shell: Page) => shell.evaluate(() => document.querySelector('.ui-dock[data-dock="left"]')?.getAnimations().map((a) => {
  const effect = a.effect as KeyframeEffect;
  return { props: Object.keys(effect.getKeyframes()[0] ?? {}).filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k)).sort(), duration: effect.getTiming().duration };
}) ?? null);

test('a dock of panels slides back into its edge as it closes, and is kept at the side again', async () => {
  const shell = mobius!.shell;
  await openNamed(shell, 'Ledger');
  const dock = shell.locator('.ui-dock[data-dock="left"]');
  // All workbooks, by its key, unless it stands there already.
  await expect(shell.getByRole('grid')).toBeVisible();
  if (!(await dock.isVisible())) await shell.keyboard.press('Control+\\');
  await expect(dock).toBeVisible();
  await expect.poll(() => dockMotion(shell)).toEqual([]);
  await shell.keyboard.press('Control+\\');
  // Still drawn for a moment, narrowing to nothing (its gap to the page too) and out of reach meanwhile.
  expect(await dockMotion(shell)).toEqual([{ props: ['marginRight', 'opacity', 'width'], duration: 150 }]);
  await expect(dock).toHaveCount(0);
  // Called again it lies over the page, and can be kept at the side.
  await shell.keyboard.press('Control+\\');
  await shell.getByRole('button', { name: 'Keep it open at the side' }).click();
  // Going to Settings and back changes place: the dock goes and comes back with Sheets, without sliding.
  await expect.poll(() => dockMotion(shell)).toEqual([]);
  const sheetsDock = '.ui-panels[data-app="sheets"] .ui-dock[data-dock="left"]';
  await openSettings(shell);
  await expect(shell.locator(sheetsDock)).toHaveCount(0);
  await shell.keyboard.press('Escape');
  await expect(shell.locator(sheetsDock)).toBeVisible();
  expect(await motionOn(shell, sheetsDock)).toEqual([]);
});

/** The animations on an element: their keyframes' properties and length. */
const motionOn = (shell: Page, selector: string) => shell.evaluate((s) => document.querySelector(s)?.getAnimations().map((a) => {
  const effect = a.effect as KeyframeEffect;
  return { props: [...new Set(effect.getKeyframes().flatMap((f) => Object.keys(f).filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k))))].sort(), duration: effect.getTiming().duration };
}) ?? null, selector);

test('the launcher fades out as it closes, the focus already back, and a Settings section turns like a page', async () => {
  const shell = mobius!.shell;
  const field = shell.getByRole('textbox', { name: 'Message Mobius' });
  await field.focus();
  await shell.keyboard.press('Control+k');
  const find = shell.getByRole('combobox', { name: 'Find apps, pages and commands' });
  await expect(find).toBeFocused();
  await shell.keyboard.press('Escape');
  // Still drawn for a moment, fading out and out of reach; the keys are already the app's.
  expect(await motionOn(shell, '.launcher')).toEqual([{ props: ['opacity', 'transform'], duration: 120 }]);
  await expect(field).toBeFocused();
  await expect(shell.locator('.launcher[open]')).toHaveCount(0);
  // Opened again at once, it is whole and takes the keys.
  await shell.keyboard.press('Control+k');
  await shell.keyboard.press('Escape');
  await shell.keyboard.press('Control+k');
  await expect(find).toBeFocused();
  await expect(shell.locator('.launcher[open]')).toBeVisible();
  await shell.keyboard.press('Escape');
  await openSettings(shell);
  await goToSection(shell, 'Appearance');
  expect(await motionOn(shell, '.settings-content')).toEqual([{ props: ['opacity', 'transform'], duration: 150 }]);
});
