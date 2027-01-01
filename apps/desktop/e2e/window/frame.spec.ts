import { expect, test } from '@playwright/test';
import { launch, startFixture, type Fixture, type Launched } from '../harness';

let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeEach(async () => { fixture = await startFixture(); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await fixture.close(); });

test('corners are small and plain: a selected row in the left panel is rounded 9 px, a control 6 px', async () => {
  mobius = await launch(fixture.origin + '/');
  const shell = mobius.shell;
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Knowledge');
  await shell.keyboard.press('Enter');
  await shell.getByRole('button', { name: /^New pages/ }).click();
  const radii = await shell.evaluate(() => {
    const expected = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--radius-control'));
    const row = document.querySelector(':is(.dock.left, .ui-dock[data-dock="left"]) [aria-current="page"].list-row');
    return { expected, row: row ? parseFloat(getComputedStyle(row).borderTopLeftRadius) : -1 };
  });
  expect(radii.expected).toBe(6);
  expect(radii.row).toBe(9);
});
