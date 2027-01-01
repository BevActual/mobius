import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, type Launched } from '../harness';

// Years of work and big files, which the budgets in speed.spec.ts are too small to show (docs/developers/speed.md, "Work
// that has piled up"). What is drawn is counted, as that is the same on every machine; the keys are timed against a limit
// several times what they take, which the faults these came from went past by far.
test.describe.configure({ timeout: 180_000 });
test.use({ trace: 'off' });

let mobius: Launched | undefined;
let userData: string;
const shell = () => mobius!.shell;
const put = (rel: string, text: string) => { const to = path.join(userData, 'workspace', rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, text); };

test.beforeEach(() => { userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-big-')); });
test.afterEach(async () => { await mobius?.close(); mobius = undefined; removeTestData(userData); });

async function open(name: string): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
  await expect(shell().getByRole('option', { name: new RegExp(`^${name}(,|$)`) }).first()).toBeVisible();
  await shell().keyboard.press('Enter');
}
const elements = (page: Page) => page.evaluate(() => document.querySelectorAll('*').length);

/** The median time from a key to the frame that shows it. */
async function keyTime(keys: string): Promise<number> {
  await shell().evaluate(() => {
    const w = window as unknown as { keyTimes?: number[] };
    if (!w.keyTimes) window.addEventListener('keydown', (e) => requestAnimationFrame(() => { const drawn = new MessageChannel(); drawn.port1.onmessage = () => w.keyTimes!.push(performance.now() - e.timeStamp); drawn.port2.postMessage(0); }), true);
    w.keyTimes = [];
  });
  for (const k of keys) await shell().keyboard.press(k);
  await expect.poll(() => shell().evaluate(() => (window as unknown as { keyTimes: number[] }).keyTimes.length)).toBe(keys.length);
  const all = (await shell().evaluate(() => (window as unknown as { keyTimes: number[] }).keyTimes)).sort((a, b) => a - b);
  const mid = Math.round(all[all.length >> 1]!);
  console.log(`[big files] a key: ${mid} ms`);
  return mid;
}

test('a sheet of 20,000 rows and a code file of 20,000 lines keep up with typing', async () => {
  put('sheets/Big/Data.csv', `Id,Name,City,Amount\n${Array.from({ length: 20_000 }, (_, i) => `${i},Person ${i},Leeds,${i % 97}`).join('\n')}\n`);
  put('code/big/long.js', Array.from({ length: 20_000 }, (_, i) => `const line${i} = ${i} // a comment`).join('\n'));
  mobius = await launch('about:blank', { userData, openMobius: false });
  await open('Sheets');
  await shell().getByText('Big', { exact: true }).last().click();
  await shell().locator('.sheet-page').getByText('Person 5', { exact: true }).click();
  expect(await keyTime('words here')).toBeLessThan(800);
  await shell().keyboard.press('Escape');
  await open('Code');
  await shell().getByText('long.js', { exact: true }).last().click();
  await shell().getByRole('textbox', { name: /^Contents of / }).focus();
  expect(await keyTime('words here')).toBeLessThan(400);
});

test('long lists draw what is in view: 1,500 tasks, 1,500 people, 2,000 notes in twenty notebooks, a song of 20,000 notes', async () => {
  const day = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
  for (let l = 0; l < 30; l++) put(`tasks/List ${l}.md`, `# List ${l}\n\n${Array.from({ length: 50 }, (_, i) => `- [ ] Task ${l}-${i} (due ${day(i * 2)})`).join('\n')}\n`);
  for (let i = 0; i < 1500; i++) put(`contacts/Contacts/p${i}.vcf`, `BEGIN:VCARD\r\nVERSION:3.0\r\nUID:p${i}\r\nFN:Person ${i}\r\nN:${i};Person;;;\r\nEMAIL:p${i}@example.com\r\nEND:VCARD\r\n`);
  for (let i = 0; i < 2000; i++) put(`notes/Book ${i % 20}/Note ${i}.md`, `# Note ${i}\n\nA few words.\n`);
  put('studio/Songs/Big song.json', JSON.stringify({ version: 2, tempo: 112, key: 'A minor', bars: 80, tracks: Array.from({ length: 32 }, (_, t) => ({ id: `t${t}`, name: `Track ${t}`, instrument: 'piano', color: 'blue', volume: 0.7, clips: Array.from({ length: 20 }, (_, c) => ({ id: `c${t}-${c}`, start: c * 16, length: 16, notes: Array.from({ length: 32 }, (_, n) => ({ pitch: 40 + ((n * 7) % 30), start: n / 2, length: 0.5, velocity: 0.8 })) })) })) }));
  mobius = await launch('about:blank', { userData, openMobius: false });
  await open('Tasks');
  await expect(shell().locator('.task-line').first()).toBeVisible();
  const before = await shell().locator('.task-line').count();
  expect(before).toBeLessThan(400);
  // The rest come as the list is scrolled.
  await shell().locator('.task-line').first().hover();
  for (let i = 0; i < 12; i++) { await shell().mouse.wheel(0, 900); await shell().waitForTimeout(30); }
  await expect.poll(() => shell().locator('.task-line').count()).toBeGreaterThan(before);
  await open('Contacts');
  await expect(shell().getByText('Person 0', { exact: true }).first()).toBeVisible();
  expect(await elements(shell())).toBeLessThan(5000);
  await open('Notes');
  await shell().keyboard.press('Control+f');
  await expect(shell().locator('.notes-side .list-row').nth(60)).toBeAttached();
  expect(await shell().locator('.notes-side .list-row').count()).toBeLessThan(700);
  await open('Music');
  await expect(shell().locator('.studio-clip').first()).toBeVisible();
  await expect(shell().locator('.studio-clip-notes path').first()).toBeAttached();
  expect(await elements(shell())).toBeLessThan(9000);
});
