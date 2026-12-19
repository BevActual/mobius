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
for (const scheme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForTimeout(2500);
  await page.keyboard.press('Control+k'); await page.waitForTimeout(400); await page.keyboard.type('Calendar'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
  const open = await page.evaluate(() => document.documentElement.querySelector('[data-chat]')?.getAttribute('data-chat'));
  console.log('chat', open);
  if (open !== 'open') { await page.locator('.strip-mobius').first().click(); await page.waitForTimeout(800); }
  await page.evaluate(async () => { const m = await import('/src/live-state.ts'); m.setLive({ status: 'listening', heard: 'move the design review to Friday afternoon and tell Sam', saying: '' }); });
  await page.waitForTimeout(300);
  await page.locator('.strip-mobius').first().click(); await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/live-${scheme}-listening.png` });
  await page.evaluate(async () => { const m = await import('/src/live-state.ts'); m.setLive({ status: 'hearing', level: 0.7 }); });
  await page.waitForTimeout(300);
  await page.locator('.live-bar').screenshot({ path: `${out}/live-${scheme}-hearing.png` });
  console.log(await page.locator('.live-bar').innerText());
  await page.close();
}
await browser.close(); await server.close();
