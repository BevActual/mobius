import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } });
await server.listen();
const { port } = server.httpServer.address();
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForTimeout(3000);
const out = {};
for (let round = 0; round < 4; round++) for (const [name, panel] of [['Notes','Notebooks'],['Tasks','Lists'],['Docs','Documents']]) {
  await page.keyboard.press('Control+k');
  const field = page.getByRole('combobox', { name: 'Find apps, pages and commands' });
  await field.fill(name);
  await page.waitForTimeout(300);
  await page.evaluate(() => { window.t0 = -1; if (!window.l) window.addEventListener('keydown', (e) => { if (e.key === 'Enter' && window.t0 < 0) window.t0 = e.timeStamp; }, { capture: true }); window.l = 1; });
  await field.press('Enter');
  const ms = await page.evaluate((panel) => new Promise((res) => { const look = () => { const s = document.querySelector(`aside[aria-label="${panel}"]`); if (window.t0 >= 0 && s?.checkVisibility()) requestAnimationFrame(() => res(performance.now() - window.t0)); else requestAnimationFrame(look); }; look(); }), panel);
  (out[name] ??= []).push(Math.round(ms));
}
console.log(JSON.stringify(out));
await browser.close(); await server.close();
