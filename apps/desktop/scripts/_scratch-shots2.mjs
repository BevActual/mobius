import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || '/tmp/claude-0/shots';
const server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } });
await server.listen();
const { port } = server.httpServer.address();
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForTimeout(2500);
await page.keyboard.press('Control+,');
await page.waitForTimeout(1200);
const nav = page.locator('nav[aria-label="Settings sections"]');
await nav.getByRole('button', { name: 'All apps', exact: true }).click();
await page.waitForTimeout(600);
await page.screenshot({ path: `${out}/apps-list.png` });
await nav.getByRole('button', { name: 'Launcher', exact: true }).click(); await page.waitForTimeout(600); await page.screenshot({ path: `${out}/launcher.png` }); await nav.getByRole('button', { name: 'All apps', exact: true }).click();
for (const app of []) {
  await page.getByRole('list', { name: 'Apps' }).getByRole('button', { name: new RegExp('^' + app) }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/apps-${app.toLowerCase()}.png` });
  await nav.getByRole('button', { name: 'All apps', exact: true }).click();
  await page.waitForTimeout(400);
}
await browser.close(); await server.close();
