/** The built phone page on a server of its own, and a phone-sized browser let in with a code (docs/design/phone.md). */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { chromium, devices, type Browser, type Page } from '@playwright/test';

export const RELAY = process.env.MOBIUS_PHONE_RELAY ?? '';
const PAGE = path.resolve(import.meta.dirname, '../../phone/dist');
/** A relay on this computer and the built page are both needed. */
export const canPhone = RELAY.startsWith('http://127.0.0.1') && existsSync(path.join(PAGE, 'link/mobius_phone_page_bg.wasm'));
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/json' };

export interface PhoneFixture { origin: string; browser: Browser; phone: Page; close(): Promise<void> }
export async function startPhone(): Promise<PhoneFixture> {
  const site = createServer((q, r) => {
    const file = path.join(PAGE, path.normalize(q.url === '/' ? '/index.html' : new URL(q.url!, 'http://x').pathname));
    if (!file.startsWith(PAGE) || !existsSync(file)) { r.writeHead(404).end(); return; }
    r.setHeader('content-type', TYPES[path.extname(file)] ?? 'text/plain').end(readFileSync(file));
  });
  await new Promise<void>((done) => { site.listen(0, '127.0.0.1', done); });
  const browser = await chromium.launch({ args: ['--no-sandbox'], ...(existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}) });
  const { defaultBrowserType: _, ...pixel } = devices['Pixel 7']!;
  const phone = await (await browser.newContext({ ...pixel, colorScheme: process.env.MOBIUS_DARK ? 'dark' : 'light' })).newPage();
  return { origin: `http://127.0.0.1:${(site.address() as { port: number }).port}/`, browser, phone, close: async () => { await browser.close(); site.close(); } };
}

/** Asks Settings for a code, as the person does, and answers the part of its link a phone needs. */
export async function phoneCode(shell: Page): Promise<string> {
  await shell.keyboard.press('Control+,');
  await shell.getByRole('button', { name: 'Computers and phones' }).first().click();
  await shell.getByRole('button', { name: 'Connect a phone…' }).click();
  await shell.evaluate(() => { Object.defineProperty(navigator.clipboard, 'writeText', { value: async (t: string) => { (window as unknown as { copied: string }).copied = t; } }); });
  await shell.getByRole('button', { name: 'Copy link' }).click({ timeout: 20_000 });
  const code = await shell.evaluate(() => (window as unknown as { copied: string }).copied);
  return code.slice(code.indexOf('#'));
}
