import { expect, test } from '@playwright/test';
import { launch, linkBench, startFixture, views, type Fixture, type Launched } from './harness';

// The link between Mobius and a page, which the agent reads and acts on pages through: DevTools messages inside the
// process (no debugging port). A read in Mobius's own script world takes one call into the page, not three, since the
// world is made once per document. The times are printed for Launch to compare across machines.
let fixture: Fixture;
let mobius: Launched | undefined;
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture?.close();
});

interface Times { count: number; p50: number; p95: number; max: number }
interface Bench { read: Times | null; bare: Times | null; worldsMade: number; methods: Record<string, Times> }

test("the agent's read of a page takes one call into it, and its times are measured", { tag: '@shell', annotation: { type: 'needs the shell', description: "Chromium's DevTools link" } }, async () => {
  test.skip(process.platform !== 'win32', 'Chromium drives the Browser on Windows');
  test.fixme(process.env.MOBIUS_ENGINE === 'webview', 'the system web view is reached through its debugging port');
  fixture = await startFixture();
  mobius = await launch(`${fixture.origin}/`, { tabsAt: 'top' });
  await expect(mobius.shell.locator('.tab-title')).toHaveText(['Fixture home'], { timeout: 20_000 });
  const tab = (await views(mobius.app)).find((v) => v.visible)!.id;
  const bench = await linkBench<Bench>(mobius.app, tab, 40);
  console.log(`[e2e link] read ${JSON.stringify(bench.read)} bare ${JSON.stringify(bench.bare)} methods ${JSON.stringify(bench.methods)}`);
  expect(bench.read, 'reads answered').not.toBeNull();
  expect(bench.bare, 'bare calls answered').not.toBeNull();
  // The world is made at most once for 40 reads (none if an earlier read made it), not 40 times.
  expect(bench.worldsMade).toBeLessThanOrEqual(1);
  // A read costs about one call into the page.
  expect(bench.read!.p50).toBeLessThanOrEqual(bench.bare!.p50 * 1.5 + 5);
});
