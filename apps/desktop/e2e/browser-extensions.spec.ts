import { expect, test } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, startFixture, type Fixture, type Launched } from './harness';

// Chrome extensions run in Chromium only; the system web view has none, so its toolbar shows no buttons for them.
const PROBE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'extension');

let fixture: Fixture;
let mobius: Launched | undefined;
test.beforeEach(async () => {
  fixture = await startFixture();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
});

test('an installed extension has a toolbar button whose popup sees the page in the active tab', { tag: '@shell', annotation: { type: 'needs the shell', description: 'Chromium and its extensions' } }, async () => {
  test.fixme(process.env.MOBIUS_ENGINE === 'webview', 'the system web view runs no Chrome extensions');
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_TEST_EXTENSION: PROBE } });
  const extensions = mobius.shell.getByRole('group', { name: 'Extensions' });
  const probe = extensions.getByRole('button', { name: 'Mobius Probe' });
  await expect(probe).toBeVisible({ timeout: 15_000 });
  await probe.click();
  // The popup reports what it sees to the test's server: the active tab must be the page, not the popup itself.
  await expect.poll(() => fixture.hits.find((h) => h.startsWith('/extension-report')) ?? '', { timeout: 15_000 }).not.toBe('');
  const report = new URLSearchParams(fixture.hits.find((h) => h.startsWith('/extension-report'))!.split('?')[1]);
  console.log(`[e2e extension] popup saw active=${report.get('active')} tabs=${report.get('tabs')}`);
  expect(report.get('active')).toBe(fixture.origin + '/');
});
