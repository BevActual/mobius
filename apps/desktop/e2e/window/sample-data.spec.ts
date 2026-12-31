import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { goTo, launch, removeTestData, resizeWindow, startFixture, type Fixture, type Launched } from '../harness';
import { startModel, type ModelFixture } from '../model-fixture';
import { writeSamples } from '../samples';

// The sample content the dev preview shows (src/bridge/preview-samples.ts) is written as real files, and each app that
// would otherwise open blank reads its sample back through the real host: [app, its id, the sample's name in its list,
// words the opened sample shows].
const APPS: Array<[string, string, string, string]> = [
  ['Finance', 'money', 'Home budget', 'Maple Lettings'],
  ['Forms', 'forms', 'Offsite feedback', 'Which session was most useful?'],
  ['Cards', 'cards', 'Spanish basics', 'Show answer'],
  ['Type', 'type', 'Harbour Sans', '12 of 74'],
  ['Notebook', 'notebook', 'Spending by month', 'What stands out'],
  ['Page layout', 'publish', 'Riverside news', 'The Mill Lane News'],
  ['Whiteboard', 'board', 'Offsite retro', 'Lisbon offsite: retro'],
  ['Rooms', 'rooms', 'Garden flat', 'Living room'],
  ['Motion', 'motion', 'Launch sting', 'Accent bar'],
  ['3D', 'scene', 'Product shot', 'Product shot: all threads'],
  ['PDF', 'pdf', 'Flat lease', 'Page 1 of 2'],
];

/** Kept in a bigger app's list, under its icon. */
const IN: Record<string, string> = { cards: 'notes', pdf: 'docs', publish: 'docs', forms: 'database', notebook: 'code', type: 'design', motion: 'video' };

let fixture: Fixture;
let model: ModelFixture;
let mobius: Launched | undefined;
let userData: string;

test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-samples-'));
  await writeSamples(userData);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});

test('the sample content opens in each app that would otherwise start blank', async () => {
  test.setTimeout(180_000);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' }).first()).toBeEnabled({ timeout: 15_000 });

  await goTo(shell, 'Contacts');
  await expect(shell.locator('.app')).toHaveAttribute('data-app', 'contacts');
  await expect(shell.getByText('Aisha Rahman').first()).toBeVisible();
  await expect(shell.getByText('Lena Fischer').first()).toBeVisible();

  for (const [name, id, sample, shows] of APPS) {
    await goTo(shell, name);
    await expect(shell.locator('.app'), `${name} opens`).toHaveAttribute('data-app', IN[id] ?? id);
    // One thing alone may be open already; the rest are on the app's page or in its list.
    const open = shell.getByRole('button', { name: new RegExp(`^File: ${sample}`) }), listed = shell.getByRole('button', { name: new RegExp(`^${sample}`) }).or(shell.getByText(sample, { exact: true })).first();
    await expect(open.or(listed).first()).toBeVisible();
    if (!(await open.isVisible())) await listed.click();
    await expect(shell.getByText(shows).or(shell.getByRole('button', { name: shows, exact: true })).first(), `${name} shows ${sample}`).toBeVisible({ timeout: 10_000 });
  }
});
