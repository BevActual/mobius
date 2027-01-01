import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goTo, launch, removeTestData, type Launched, openNamed } from '../harness';

// An error while an app is drawn stays in that app (src/window/AppBoundary.tsx): the rest of the window carries on, and the app
// opens again once what it failed on is gone.
let mobius: Launched | undefined;
let userData: string;
test.beforeEach(async () => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-boundary-'));
  const book = path.join(userData, 'workspace', 'sheets', 'Budget');
  fs.mkdirSync(book, { recursive: true });
  fs.writeFileSync(path.join(book, 'Sheet 1.csv'), 'Rent,1200\nFood,400\n');
  mobius = await launch('about:blank', { userData, openMobius: false });
});
test.afterEach(async () => { await mobius?.close(); mobius = undefined; removeTestData(userData); });

/** Sheets' next reads come back without `field`, as a bug in Mobius would make them. */
const breakSheets = (field: string) => mobius!.shell.evaluate((field) => {
  const w = window as unknown as { mobius: { sheets: { read: (...a: unknown[]) => Promise<Record<string, unknown>> } }; mend: () => void };
  const read = w.mobius.sheets.read;
  w.mobius.sheets.read = async (...a) => {
    const got = await read(...a);
    const was = got[field];
    got[field] = null;
    w.mend = () => { got[field] = was; };
    return got;
  };
}, field);
/** What Sheets was last given is put right, where it is held. */
const mendSheets = () => mobius!.shell.evaluate(() => (window as unknown as { mend: () => void }).mend());

test('an app that cannot draw says so in its own place, and the rest of Mobius works', async () => {
  const { shell } = mobius!;
  await breakSheets('sheets');
  await openNamed(shell, 'Budget');
  const stopped = shell.getByRole('alert').filter({ hasText: 'Sheets ran into a problem' });
  await expect(stopped).toBeVisible();
  // Everything around it is still there, and other apps open.
  await expect(shell.getByRole('button', { name: /^Back to/ })).toBeVisible();
  await goTo(shell, 'Tasks');
  await expect(stopped).toHaveCount(0);
  await expect(shell.locator('.tasks-page')).toBeVisible();
  await openNamed(shell, 'Budget');
  await expect(stopped).toBeVisible();
  await stopped.getByRole('button', { name: 'Go to the Desk' }).click();
  await expect(stopped).toHaveCount(0);
});

test('opening the app again works once the problem is gone', async () => {
  const { shell } = mobius!;
  await breakSheets('sheets');
  await openNamed(shell, 'Budget');
  const stopped = shell.getByRole('alert').filter({ hasText: 'Sheets ran into a problem' });
  await expect(stopped).toBeVisible();
  // Not yet: it fails again, and says so again.
  await stopped.getByRole('button', { name: 'Open Sheets again' }).click();
  await expect(stopped).toBeVisible();
  await mendSheets();
  await stopped.getByRole('button', { name: 'Open Sheets again' }).click();
  await expect(stopped).toHaveCount(0);
  await expect(shell.getByRole('gridcell', { name: 'A1', exact: true })).toHaveText('Rent');
});

test('when the frame itself cannot draw, the window offers to reload instead of going blank', async () => {
  const { shell } = mobius!;
  // The worked-out values are read by the window's own frame too, not only by Sheets.
  await breakSheets('values');
  await openNamed(shell, 'Budget').catch(() => undefined);
  const stopped = shell.getByRole('alert').filter({ hasText: 'Mobius ran into a problem' });
  await expect(stopped).toBeVisible();
  await stopped.getByRole('button', { name: 'Reload window' }).click();
  // Reloaded, the break is gone with the page, and Sheets opens.
  await expect(shell.locator('html[data-keys-ready]')).toBeAttached({ timeout: 20_000 });
  await expect(shell.getByRole('region', { name: 'The Desk' }).or(shell.locator('.one-bar')).filter({ visible: true }).first()).toBeVisible();
  await expect(stopped).toHaveCount(0);
});
