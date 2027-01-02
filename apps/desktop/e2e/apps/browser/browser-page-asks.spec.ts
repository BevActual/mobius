import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { launch, runInPage, views, type Launched } from '../../harness';
import { callsTool, says, startModel } from '../../model-fixture';

// A page's alert, confirm, prompt, "Leave this page?" and a site's sign-in are asked in the Browser's strip, in Mobius's
// look, not in Chromium's grey box over the page; the page waits for the answer and gets it.
let server: http.Server;
let origin = '';
let mobius: Launched | undefined;

test.beforeEach(async () => {
  server = http.createServer((req, res) => {
    const url = req.url ?? '/';
    if (url.startsWith('/private')) {
      // Basic authentication: ann / pw lets the page through.
      const expected = `Basic ${Buffer.from('ann:pw').toString('base64')}`;
      if (req.headers.authorization !== expected) {
        res.writeHead(401, { 'www-authenticate': 'Basic realm="Staff only"', 'content-type': 'text/html' });
        res.end('<title>refused</title>');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<title>signed in</title>');
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(url.startsWith('/leave')
      ? '<title>leave</title><input id="i"><script>addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; });</script>'
      : url.startsWith('/delete') ? `<title>delete</title><button onclick="if (confirm('Delete your account for good?')) document.title = 'deleted'">Delete my account</button>`
      : '<title>asks</title><p>A page that asks</p>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  mobius = await launch(`${origin}/`);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const shell = () => mobius!.shell;
const titles = () => shell().locator('.tab-title');
const ask = () => shell().getByRole('alertdialog');
const tab = async () => (await views(mobius!.app)).find((v) => v.visible)!.id;
// The page's own statement runs later, so the call that starts it is not left waiting on the box.
const later = async (code: string) => runInPage(mobius!.app, await tab(), `setTimeout(() => { ${code} }, 0); 0`);

test('alert, confirm and prompt are asked in the strip and the page gets the answer', { tag: '@shell', annotation: { type: 'needs the shell', description: "Chromium's page boxes" } }, async () => {
  test.skip(process.platform !== 'win32', 'Chromium drives the Browser on Windows');
  await expect(titles()).toHaveText(['asks']);
  await later("alert('Saved'); document.title = 'after alert'");
  await expect(ask()).toContainText('127.0.0.1');
  await expect(ask()).toContainText('Saved');
  await ask().getByRole('button', { name: 'OK' }).click();
  await expect(titles()).toHaveText(['after alert']);
  await expect(ask()).toBeHidden();

  await later("document.title = 'confirm:' + confirm('Delete it?')");
  await expect(ask()).toContainText('Delete it?');
  await ask().getByRole('button', { name: 'Cancel' }).click();
  await expect(titles()).toHaveText(['confirm:false']);

  await later("document.title = 'prompt:' + prompt('Your name?', 'Ann')");
  const answer = ask().getByRole('textbox', { name: 'Answer' });
  await expect(answer).toHaveValue('Ann');
  await answer.fill('Bea');
  await answer.press('Enter');
  await expect(titles()).toHaveText(['prompt:Bea']);

  // Stopped from asking: the next confirm is answered Cancel without showing anything.
  await later("alert('Spam')");
  await ask().getByRole('button', { name: 'Stop this page asking' }).click();
  await later("document.title = 'quiet:' + confirm('Again?')");
  await expect(titles()).toHaveText(['quiet:false']);
  await expect(ask()).toBeHidden();
  // The address bar is back once nothing is asked.
  await expect(shell().getByRole('textbox', { name: 'Address or question' })).toBeVisible();
});

test('a site that wants a user name and password asks in the strip, and Leave this page asks before going', { tag: '@shell', annotation: { type: 'needs the shell', description: "Chromium's page boxes" } }, async () => {
  test.skip(process.platform !== 'win32', 'Chromium drives the Browser on Windows');
  await expect(titles()).toHaveText(['asks']);
  const address = shell().getByRole('textbox', { name: 'Address or question' });
  await address.fill(`${origin}/private`);
  await address.press('Enter');
  const signIn = await ask().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  if (!signIn && process.env.MOBIUS_TAURI_LOG && fs.existsSync(process.env.MOBIUS_TAURI_LOG)) {
    // What the shell said about it: whether Chromium asked Mobius at all.
    const said = fs.readFileSync(process.env.MOBIUS_TAURI_LOG, 'utf8').split(/\r?\n/).filter((l) => /sign-in|auth|login/i.test(l)).slice(-20);
    console.log(`[e2e page asks] shell log on sign-in:\n${said.join('\n')}`);
  }
  await expect(ask()).toContainText('Sign in to 127.0.0.1');
  await ask().getByRole('textbox', { name: 'User name' }).fill('ann');
  await ask().getByLabel('Password').fill('pw');
  await ask().getByRole('button', { name: 'Sign in' }).click();
  await expect(titles()).toHaveText(['signed in']);

  // A page that asks before it is left. Chromium asks only once the person has used the page, which a test cannot
  // always give it; then the page leaves without asking, which is also what Chrome does.
  await address.fill(`${origin}/leave`);
  await address.press('Enter');
  await expect(titles()).toHaveText(['leave']);
  await later(`location.href = '${origin}/'`);
  const asked = await ask().waitFor({ timeout: 3000 }).then(() => true).catch(() => false);
  if (asked) {
    await expect(ask()).toContainText('Leave this page?');
    await ask().getByRole('button', { name: 'Stay' }).click();
    await expect(titles()).toHaveText(['leave']);
  } else {
    await expect(titles()).toHaveText(['asks']);
  }
});

test('when a site asks again itself after the person’s yes, Mobius is told that it is not done and what the site asks', { tag: '@shell', annotation: { type: 'needs the shell', description: "Chromium's page boxes" } }, async () => {
  test.skip(process.platform !== 'win32', 'Chromium drives the Browser on Windows');
  await mobius?.close();
  const model = await startModel([callsTool('browser-look', {}), callsTool('browser-commit', { site: origin, n: 1, control: 'Delete my account', ask: 'Delete your account?' }), says(['The site asks you once more.'])]);
  try {
    mobius = await launch(`${origin}/delete`, { env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
    await shell().evaluate(() => window.mobius.preferences.set({ approvalMode: 'off' }));
    await expect(titles()).toHaveText(['delete']);
    const box = shell().getByRole('textbox', { name: 'Message Mobius' });
    await expect(box).toBeEnabled({ timeout: 15_000 });
    await box.fill('delete my account there');
    await box.press('Enter');
    const card = shell().getByRole('group', { name: /Approval needed/ });
    await expect(card).toContainText('Delete your account?');
    await card.getByRole('button', { name: 'Delete' }).click();
    await expect(ask()).toContainText('Delete your account for good?');
    await expect.poll(() => JSON.stringify(model.requests.at(-1)), { timeout: 30_000 }).toContain('NOT done yet');
    expect(JSON.stringify(model.requests.at(-1))).toContain('Delete your account for good?');
    await expect(titles()).toHaveText(['delete']);
    await ask().getByRole('button', { name: 'OK' }).click();
    await expect(titles()).toHaveText(['deleted']);
  } finally {
    await model.close();
  }
});
