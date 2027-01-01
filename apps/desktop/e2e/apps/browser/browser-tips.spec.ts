import { expect, test } from '@playwright/test';
import { launch, startFixture, views, type Fixture, type Launched } from '../../harness';

// A web page is drawn above the whole window, so a tooltip that falls over it (one under the top bar) would be hidden
// by the page. While such a tip shows the page steps aside, with its picture in its place, as for menus.
let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeAll(async () => { fixture = await startFixture(); });
test.afterAll(async () => { await fixture.close(); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; });

test('a tooltip under the top bar shows over the web page, which steps aside for it', { tag: '@shell', annotation: { type: 'needs the shell', description: 'a native web page over the window' } }, async () => {
  // The Mobius panel stays closed, so the bar's buttons at the right stand over the page.
  mobius = await launch(`${fixture.origin}/`, { openMobius: false });
  const shell = mobius.shell;
  await expect(shell.locator('.tab-title')).toHaveText(['Fixture home']);
  // A button with a tooltip right above the page (the strip's own, over the page's width), so its tip falls on the page.
  const pageBox = (await shell.getByTestId('surface-slot').boundingBox())!;
  const name = await shell.evaluate(({ x, y, width }) => {
    const buttons = [...document.querySelectorAll<HTMLElement>('button[title][aria-label]')];
    const above = buttons.find((b) => {
      const r = b.getBoundingClientRect();
      const middle = r.left + r.width / 2;
      return r.width > 0 && r.bottom <= y && r.bottom > y - 30 && middle > x + 40 && middle < x + width - 40;
    });
    above?.setAttribute('data-e2e-tip', '');
    return above?.getAttribute('aria-label') ?? null;
  }, pageBox);
  expect(name, 'a toolbar button right above the page').not.toBeNull();
  await shell.locator('[data-e2e-tip]').hover();
  const tip = shell.locator('.ui-tooltip');
  await expect(tip).toBeVisible();
  const tipBox = (await tip.boundingBox())!;
  console.log(`[e2e tips] ${name}: tip ${JSON.stringify(tipBox)} page ${JSON.stringify(pageBox)}`);
  expect(tipBox.y + tipBox.height).toBeGreaterThan(pageBox.y);
  // The native page steps aside (its picture, when one can be taken, stands in its place), so the tip is seen.
  const shownPages = async () => (await views(mobius!.app)).filter((view) => view.visible).length;
  await expect(tip).toHaveAttribute('data-over-page', 'true');
  // The page goes once its picture is there to stand in for it (as for hovers, so it never flashes).
  await expect.poll(shownPages, { timeout: 15_000 }).toBe(0);
  await expect(tip).toBeVisible();
  // Gone with the tip (a key press puts tips away): the page is itself again.
  await shell.keyboard.press('Shift');
  await expect(tip).toBeHidden();
  await expect.poll(shownPages).toBe(1);
  await expect(shell.getByTestId('page-cover')).toBeHidden();
});
