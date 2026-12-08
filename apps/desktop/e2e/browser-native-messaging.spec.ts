import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, startFixture, type Fixture, type Launched } from './harness';

// A password manager's desktop app (Bitwarden, 1Password) talks to its extension through native messaging, and registers
// its host for Chrome only. Mobius's Chromium finds hosts under its own Chromium key and, failing that, under Chrome's,
// so those apps reach their extension in Mobius with nothing more to set up. The CEF and Mobius keys are not read.
const PROBE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'extension');
const ID = 'iiohlcmhnjpkiiobfbbglmmmpfgofkpj';
const KEYS: Record<string, string> = {
  'com.mobius.probe_chromium': 'HKCU\\Software\\Chromium\\NativeMessagingHosts',
  'com.mobius.probe_chrome': 'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts',
  'com.mobius.probe_cef': 'HKCU\\Software\\CEF\\NativeMessagingHosts',
  'com.mobius.probe_mobius': 'HKCU\\Software\\Mobius\\NativeMessagingHosts',
};

let fixture: Fixture;
let mobius: Launched | undefined;
test.afterEach(async () => {
  await mobius?.close();
  await fixture?.close();
  for (const [name, key] of Object.entries(KEYS)) {
    try { execFileSync('reg', ['delete', `${key}\\${name}`, '/f']); } catch { /* not there */ }
  }
});

test('an extension reaches a desktop app registered for Chrome or Chromium through native messaging', { tag: '@shell', annotation: { type: 'needs the shell', description: 'Chromium and its extensions' } }, async () => {
  test.skip(process.platform !== 'win32', 'hosts are found in the Windows registry');
  test.fixme(process.env.MOBIUS_ENGINE === 'webview', 'the system web view runs no Chrome extensions');
  fixture = await startFixture();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nm-probe-'));
  const ext = path.join(dir, 'ext');
  fs.mkdirSync(ext);
  const manifest = JSON.parse(fs.readFileSync(path.join(PROBE, 'manifest.json'), 'utf8'));
  manifest.permissions = ['tabs', 'nativeMessaging'];
  fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify(manifest));
  fs.copyFileSync(path.join(PROBE, 'popup.html'), path.join(ext, 'popup.html'));
  fs.writeFileSync(path.join(ext, 'popup.js'), `(async () => {
  const names = ${JSON.stringify(Object.keys(KEYS))};
  const out = {};
  for (const n of names) {
    out[n] = await new Promise((resolve) => {
      try {
        chrome.runtime.sendNativeMessage(n, { ping: 1 }, (r) => resolve(chrome.runtime.lastError ? 'error: ' + chrome.runtime.lastError.message : 'answer: ' + JSON.stringify(r)));
      } catch (e) { resolve('threw: ' + e.message); }
    });
  }
  const all = await chrome.tabs.query({});
  const web = all.find((t) => (t.url || '').startsWith('http://127.0.0.1'));
  if (web) await fetch(new URL('/extension-report?nm=' + encodeURIComponent(JSON.stringify(out)), web.url));
})();`);
  fs.writeFileSync(path.join(dir, 'host.js'), `const name = process.argv[2];
let buf = Buffer.alloc(0);
process.stdin.on('data', (d) => {
  buf = Buffer.concat([buf, d]);
  if (buf.length < 4) return;
  const len = buf.readUInt32LE(0);
  if (buf.length < 4 + len) return;
  const body = Buffer.from(JSON.stringify({ host: name, args: process.argv.slice(3) }));
  const head = Buffer.alloc(4); head.writeUInt32LE(body.length, 0);
  process.stdout.write(Buffer.concat([head, body]), () => process.exit(0));
});`);
  for (const [name, key] of Object.entries(KEYS)) {
    const bat = path.join(dir, `${name}.bat`);
    fs.writeFileSync(bat, `@echo off\r\n"${process.execPath}" "${path.join(dir, 'host.js')}" ${name} %*\r\n`);
    const json = path.join(dir, `${name}.json`);
    fs.writeFileSync(json, JSON.stringify({ name, description: 'probe', path: bat, type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`] }));
    execFileSync('reg', ['add', `${key}\\${name}`, '/ve', '/t', 'REG_SZ', '/d', json, '/f']);
  }
  mobius = await launch(fixture.origin + '/', { env: { MOBIUS_TEST_EXTENSION: ext } });
  const probe = mobius.shell.getByRole('group', { name: 'Extensions' }).getByRole('button', { name: 'Mobius Probe' });
  await expect(probe).toBeVisible({ timeout: 15_000 });
  await probe.click();
  await expect.poll(() => fixture.hits.find((h) => h.startsWith('/extension-report')) ?? '', { timeout: 30_000 }).not.toBe('');
  const report = new URLSearchParams(fixture.hits.find((h) => h.startsWith('/extension-report'))!.split('?')[1]);
  const answers = JSON.parse(report.get('nm')!) as Record<string, string>;
  console.log(`[e2e native messaging] ${JSON.stringify(answers)}`);
  expect(answers['com.mobius.probe_chrome']).toContain('"host":"com.mobius.probe_chrome"');
  expect(answers['com.mobius.probe_chromium']).toContain('"host":"com.mobius.probe_chromium"');
});
