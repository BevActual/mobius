import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from '../harness';

let fixture: Fixture;
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-no-copy-'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
  removeTestData(userData);
});

test('an update that could not copy what was here says so; the next start makes the copy, named for what it is', async () => {
  fs.writeFileSync(path.join(userData, 'preferences.json'), '{}');
  fs.writeFileSync(path.join(userData, 'last-version'), '0.1.1');
  // A file where the copies go, so none can be made.
  fs.writeFileSync(path.join(userData, 'backups'), 'in the way');
  mobius = await launch(fixture.origin + '/', { userData });
  const said = () => mobius!.shell.getByRole('button', { name: 'No copy was made before this update' });
  await expect(said()).toBeVisible({ timeout: 15_000 });
  if (process.env.MOBIUS_SCREENS) await mobius.shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'no-copy.png') });
  await said().click();
  await expect(said()).toHaveCount(0);
  await mobius.close({ keepUserData: true });
  fs.rmSync(path.join(userData, 'backups'));
  mobius = await launch(fixture.origin + '/', { userData });
  await expect(mobius.shell.locator('.core-status')).toHaveText('Core ready', { timeout: 15_000 });
  await expect(said()).toHaveCount(0);
  expect(fs.readdirSync(path.join(userData, 'backups')).join()).toMatch(/ after opening in /);
});
