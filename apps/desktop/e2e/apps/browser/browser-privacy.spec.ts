import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launch, startFixture, type Fixture, type Launched } from '../../harness';

// Mobius's Chromium makes no background calls to Google that are not about security (docs/design/chromium-patches.md,
// item 2). A fresh profile opens a page in Mobius's own window, which Chromium draws too, and sits for a while with Chromium's network log on; every host it contacted is
// listed in the test's output, and anything outside the page itself and the security services fails the test.
//
// Allowed, on purpose: Safe Browsing's lists and the component updater, which carries certificate revocation lists
// (CRLSets) and Safe Browsing's own data, with the Google download hosts those come from.
const SECURITY_HOSTS = [
  /^safebrowsing\.googleapis\.com$/,
  /^safebrowsingohttpgateway\.googleapis\.com$/,
  /^sb-ssl\.google\.com$/,
  /^update\.googleapis\.com$/,
  /^clients2\.google\.com$/,
  /^clients2\.googleusercontent\.com$/,
  /^edgedl\.me\.gvt1\.com$/,
  /^redirector\.gvt1\.com$/,
  /^[a-z0-9-]+\.gvt1\.com$/,
  /^dl\.google\.com$/,
  /^www\.gstatic\.com$/,
];
/** How long the profile is left to itself: past Chromium's first background checks after start. */
const SETTLE_MS = 45_000;

let fixture: Fixture;
let mobius: Launched | undefined;
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture?.close();
});

/** The log without the addresses Chromium only keeps for later: a Report-To header in a reply (the update service's, since
 * 23 December 2026) names where to send reports, and the log lists it with the uploads so far. One with any upload stays. */
const withoutUnusedReporting = (text: string) =>
  text.replace(/"failed":\{"reports":\d+,"uploads":0\},"priority":\d+,"successful":\{"reports":\d+,"uploads":0\},"url":"[^"]*"/g, '"url":""');

/** Every host a Chromium network log shows being contacted: the address of each request and the host of each lookup
 * and connection. Read loosely, so a log cut short at shutdown still counts; addresses that are only named (inside a
 * response's headers, such as a Content-Security-Policy listing Google's image hosts) are not contacts. */
function hostsInNetLog(text: string): string[] {
  const hosts = new Set<string>();
  for (const match of text.matchAll(/"url":"(?:https?|wss?):\/\/([a-z0-9.-]+)(?::\d+)?/gi)) hosts.add(match[1]!.toLowerCase());
  for (const match of text.matchAll(/"host":"([a-z0-9.-]+)(?::\d+)?"/gi)) hosts.add(match[1]!.toLowerCase());
  return [...hosts].sort();
}

/** For a host the profile should not have contacted: the requests that named it, with what started each (a page's
 * address as initiator, or none for Chromium itself), so a failure says where the call came from. */
function whoAsked(text: string, host: string): string[] {
  const seen = new Set<string>();
  const escaped = host.replace(/[.]/g, '\\.');
  for (const match of text.matchAll(new RegExp(`.{0,400}(?:https?|wss?)://${escaped}[^"]{0,160}.{0,400}`, 'gi'))) {
    const around = match[0];
    const url = /"url":"([^"]+)"/.exec(around)?.[1] ?? /(?:https?|wss?):\/\/[^"\s]+/i.exec(around)?.[0] ?? '';
    const initiator = /"initiator":"([^"]+)"/.exec(around)?.[1] ?? '-';
    const site = /"(?:network_isolation_key|network_anonymization_key)":"([^"]+)"/.exec(around)?.[1] ?? '-';
    seen.add(`${url.slice(0, 160)} (initiator ${initiator}, key ${site.slice(0, 80)})`);
    if (seen.size >= 4) break;
  }
  return [...seen];
}

test('a fresh profile contacts only the page and the security services', { tag: '@shell', annotation: { type: 'needs the shell', description: "Chromium's network log" } }, async () => {
  test.skip(process.platform !== 'win32', 'Chromium drives the Browser on Windows');
  test.setTimeout(SETTLE_MS + 90_000);
  fixture = await startFixture();
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-netlog-')), 'net.json');
  mobius = await launch(`${fixture.origin}/`, { tabsAt: 'top', env: { MOBIUS_CEF_SWITCHES: `log-net-log=${log} net-log-capture-mode=Default use-fake-device-for-media-stream use-fake-ui-for-media-stream` } });
  await expect(mobius.shell.locator('.tab-title')).toHaveText(['Fixture home'], { timeout: 20_000 });
  // Typing in a field of Mobius's own window: until 0.1.45 its fields were asked about at Google (Chromium's autofill).
  const address = mobius.shell.getByRole('textbox', { name: 'Address or question' });
  await address.fill('');
  await address.pressSequentially('something private');
  await address.press('Escape');
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  await mobius.close({ keepUserData: false });
  mobius = undefined;
  await expect.poll(() => fs.existsSync(log) && fs.statSync(log).size > 0, { timeout: 15_000 }).toBe(true);
  const text = withoutUnusedReporting(fs.readFileSync(log, 'utf8'));
  const hosts = hostsInNetLog(text);
  console.log(`[e2e privacy] hosts a fresh profile contacted: ${hosts.join(', ') || '(none)'}`);
  const local = new URL(fixture.origin).hostname;
  // Mobius's own window, which the app itself answers (interface.rs): these addresses never leave the computer.
  const ownWindow = ['tauri.localhost', 'media.localhost'];
  // wpad is the local network's proxy discovery (Windows' "detect settings automatically"), not a call to Google.
  // The update service's own CSP reports (csp.withgoogle.com/csp/clientupdate-aus/…) go with the component updater,
  // which is kept; any other report there (Google search's, say) is a call home.
  const updaterReportsOnly = [...text.matchAll(/"url":"https:\/\/csp\.withgoogle\.com(\/[^"]*)"/g)].every((m) => m[1]!.startsWith('/csp/clientupdate-aus/'));
  const unexpected = hosts.filter((h) => h !== local && !ownWindow.includes(h) && h !== 'localhost' && h !== 'wpad' && !(h === 'csp.withgoogle.com' && updaterReportsOnly) && !SECURITY_HOSTS.some((r) => r.test(h)));
  for (const host of unexpected) console.log(`[e2e privacy] ${host}: ${whoAsked(text, host).join(' | ') || '(only named, never requested)'}`);
  expect(unexpected, 'background calls that are not the page or security').toEqual([]);
});
