import { expect, test } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort, launch, startFixture, type Fixture, type Launched } from './harness';

// Chrome extensions run in Chromium only; the system web view has none, so its toolbar shows no buttons for them.
const ID = 'iiohlcmhnjpkiiobfbbglmmmpfgofkpj';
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

test('an extension\'s right-click menu opens Chromium\'s own page for it, where it can be removed', { tag: '@shell', annotation: { type: 'needs the shell', description: 'Chromium and its extensions' } }, async () => {
  test.fixme(process.env.MOBIUS_ENGINE === 'webview', 'the system web view runs no Chrome extensions');
  // Chromium's own debugging port, to see the window it opens: that page is never a tab, so Mobius cannot see it.
  const port = await freePort();
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_TEST_EXTENSION: PROBE, MOBIUS_REMOTE_DEBUGGING_PORT: String(port) } });
  const probe = mobius.shell.getByRole('group', { name: 'Extensions' }).getByRole('button', { name: 'Mobius Probe' });
  await expect(probe).toBeVisible({ timeout: 15_000 });
  await probe.click({ button: 'right' });
  await mobius.shell.getByRole('menuitem', { name: 'Manage or remove…' }).click();
  await expect(mobius.shell.getByRole('menuitem', { name: 'Manage or remove…' })).toHaveCount(0);
  const page = `chrome://extensions/?id=${ID}`;
  type Target = { url: string; webSocketDebuggerUrl?: string };
  const targets = async (): Promise<Target[]> => {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`).catch(() => null);
    return res?.ok ? ((await res.json()) as Target[]) : [];
  };
  await expect.poll(async () => (await targets()).map((t) => t.url), { timeout: 15_000 }).toContain(page);
  // Asked of the page itself over a bare debugging connection: Playwright's own, once closed, would close Chromium too.
  const target = (await targets()).find((t) => t.url === page)!;
  const ask = (expression: string) => new Promise<unknown>((resolve, reject) => {
    const socket = new WebSocket(target.webSocketDebuggerUrl!);
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    socket.onmessage = (event) => { const answer = JSON.parse(String(event.data)); if (answer.id === 1) { socket.close(); resolve(answer.result?.result?.value); } };
    socket.onerror = () => reject(new Error('no debugging connection to the page'));
  });
  // Chrome's details page is for this extension, and Chrome lets it be removed (Remove extension shows).
  const info = `new Promise((r) => chrome.developerPrivate.getExtensionInfo(${JSON.stringify(ID)}, (i) => r(i ? { name: i.name, locked: !!i.mustRemainInstalled } : null)))`;
  await expect.poll(() => ask(info).catch(() => null), { timeout: 15_000 }).toEqual({ name: 'Mobius Probe', locked: false });
  // Quitting closes Chromium's window too: CEF waits on any window still open, and Mobius would hang on the way out.
  const ended = await mobius.close();
  mobius = undefined;
  expect(ended).toBe(true);
});
