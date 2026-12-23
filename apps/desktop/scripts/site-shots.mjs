// Takes the website's pictures of Mobius (site/assets/shots/<name>.webp and <name>-dark.webp) from the preview build
// with its sample data. Run from apps/desktop: `npm run site-shots`. It starts its own dev server.
// CAD isn't here: its solids come from the kernel in the real app, so cad.webp and cad-dark.webp are taken there.
// Photo isn't either: it shows a photograph edited by hand, kept outside the repository.
// `npm run site-shots -- music tasks` retakes only those. Look at every picture before committing it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, '../../site/assets/shots');
const only = process.argv.slice(2);
const APP = { width: 1440, height: 900 };
const MOMENT = { width: 1080, height: 720 };
/** Mobius Live's section: Calendar, tall enough that Live's bar lies clear of the afternoon. */
const LIVE = { width: 1280, height: 900 };
/** A weekday morning, so Home says Good morning and the sample week has the day ahead in it. */
const NOW = new Date('2026-12-23T10:20:00-08:00');

const button = (page, name) => page.getByRole('button', { name }).first();
/** The middle of a word on the page, to press on the word itself. */
const wordAt = (page, words) => page.evaluate((find) => {
  const walk = document.createTreeWalker(document.querySelector('.ProseMirror') ?? document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const i = n.data.indexOf(find);
    if (i < 0) continue;
    const r = document.createRange();
    r.setStart(n, i); r.setEnd(n, i + find.split(' ')[0].length);
    const b = r.getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }
  throw new Error(`"${find}" isn't on the page`);
}, words);

/** Drags the sample week's Design review to Friday at `hour`, as Mobius moves it in the Live section. */
const moveReview = async (page, hour) => {
  const box = (name) => page.getByText(name, { exact: true }).last().boundingBox();
  const review = await box('Design review'), friday = await box('Lunch with Priya'), one = await box('1 PM'), two = await box('2 PM');
  await page.mouse.move(review.x + 8, review.y + 6);
  await page.mouse.down();
  await page.mouse.move(friday.x + 40, review.y + 6 + (two.y - one.y) * (hour - 13), { steps: 12 });
  await page.mouse.up();
  // The "Moved" note lies where Live's bar goes.
  await page.getByText(/^Moved “Design review”/).locator('..').getByRole('button').last().click();
};

/** A receipt dropped on Money finds its payment. */
const receipt = async (p) => { await p.getByLabel('Receipt to find the payment of').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64') }); await p.waitForTimeout(2500); };
/** A document as it was two saves ago. */
const backInTime = async (p) => { await p.keyboard.press('Control+Alt+Shift+h'); await p.waitForTimeout(1500); const at = p.getByLabel('Moment'); await at.focus(); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(500); await p.keyboard.press('ArrowLeft'); };
/** What Take care of this makes from an email. The preview has no AI, so what it would have called is given here. */
const takenCare = async (page) => {
  await page.evaluate(() => {
    const call = (id, name, args, content) => [{ role: 'assistant', text: '', tool_calls: [{ id, name, arguments: args }] }, { role: 'tool', call_id: id, name, content, is_error: false }];
    const made = [{ role: 'user', text: 'Take care of this' },
      ...call('1', 'calendar.add', { title: 'Motor call with Sam', start: '2026-12-24T10:00' }, JSON.stringify([{ id: 'e2', calendar: 'Kestrel P2', title: 'Motor call with Sam', start: '2026-12-24T10:00' }])),
      ...call('2', 'tasks.add', { list: 'P2 build', tasks: [{ text: 'Send Sam the load figures', due: '2026-12-24' }] }, 'Added'),
      ...call('3', 'files.write', { path: 'docs/Motor call brief.md' }, 'Written')];
    const real = window.mobius;
    const agent = new Proxy(real.agent, { get: (all, key) => (key === 'history' ? async (id) => (id === 'care' ? made : all.history(id)) : all[key]) });
    window.mobius = new Proxy(real, { get: (all, key) => (key === 'agent' ? agent : all[key]) });
    localStorage.setItem('mobius.taken-care', JSON.stringify([['mail:m3', 'care']]));
  });
  await page.getByText('Motor call').first().click();
  await page.waitForTimeout(1500);
  // The sample email says Friday, and the sample week has the call on Thursday.
  await page.evaluate(() => { const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (walk.nextNode()) walk.currentNode.data = walk.currentNode.data.replace('before the end of Thursday', 'before the call').replace('Friday at 10:00', 'Thursday at 10:00'); });
};

// The picture's name, the app's row in the launcher (Ctrl+K), and what to do there so the app is seen in use.
const SHOTS = [
  ['home', 'Home'],
  ['mail', 'Mail', takenCare],
  ['calendar', 'Calendar', async (p) => { await p.getByText('Motor call with Sam').last().click(); }], ['messages', 'Messages'],
  ['contacts', 'Contacts', async (p) => { await p.getByText('Priya Nair').first().click(); }],
  ['tasks', 'Tasks'], ['notes', 'Notes'], ['files', 'Files'],
  ['browser', 'Browser', async (p) => { await p.getByText('Why battery packs ship by sea').first().click(); }],
  ['passwords', 'Passwords', async (p) => { await p.locator('input[type=password]').first().fill('sample'); await p.keyboard.press('Enter'); await p.getByText('One-time codes').first().click(); await p.getByText('Northway Bank').first().click(); }],
  ['media', 'Media'], ['docs', 'Docs', backInTime], ['sheets', 'Sheets'], ['slides', 'Slides'],
  ['database', 'Database', async (p) => { await p.getByRole('radio', { name: 'Board' }).first().click(); }],
  ['board', 'Board', async (p) => { await p.getByText('Offsite retro').first().click(); }],
  ['money', 'Money', receipt], ['canvas', 'Canvas'], ['design', 'Design'], ['video', 'Video', async (p) => { await p.waitForTimeout(16_000); }], ['music', 'Music'],
  ['scene', 'Scene'], ['rooms', 'Rooms', async (p) => { await p.getByRole('radio', { name: '3D' }).first().click(); await p.waitForTimeout(2500); }],
  ['code', 'Notebook'],
  // Mobius Live's three pictures: the week as it was, the review on Friday at two, then at three.
  ['live-1', 'Calendar', async () => {}, LIVE],
  ['live-2', 'Calendar', (p) => moveReview(p, 14), LIVE],
  ['live-3', 'Calendar', (p) => moveReview(p, 15), LIVE],
  // The moments, in a smaller window so the words can be read at half the size.
  ['moment-name', 'Docs', async (p) => { const at = await wordAt(p, 'Sam needs'); await p.mouse.move(at.x, at.y); await p.mouse.down(); await p.waitForTimeout(1200); }, MOMENT],
  ['moment-free', 'Messages', async (p) => { await button(p, /^Priya Natarajan/).click(); await p.getByText('after lunch').first().click(); }, MOMENT],
  ['moment-receipt', 'Money', receipt, MOMENT],
  ['moment-time', 'Docs', backInTime, MOMENT],
];

mkdirSync(out, { recursive: true });
const server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1', fs: { strict: false }, watch: null, hmr: false } });
await server.listen();
const { port } = server.httpServer.address();
// deviceScaleFactor alone draws glass wrongly at its edges, so the browser itself is started at twice the size.
const browser = await chromium.launch({ args: ['--force-device-scale-factor=2'], ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });

async function take(scheme, [name, app, then, size = APP]) {
  const context = await browser.newContext({ viewport: size, deviceScaleFactor: 2, colorScheme: scheme, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  try {
    await page.clock.install({ time: NOW });
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForSelector('.app[data-one], .stage', { timeout: 40_000 }); await page.waitForTimeout(1500);
    await page.evaluate(() => document.fonts.ready);
    await page.addStyleTag({ content: '*{caret-color:transparent!important}' });
    for (const open of name === 'home' ? ['Mail', 'Calendar', 'Notes', 'Home'] : [app]) {
      await page.keyboard.press('Control+k');
      await page.waitForTimeout(400);
      await page.keyboard.type(open);
      await page.locator('[role=option]').filter({ hasText: new RegExp(`^${open}(?![a-z])`) }).first().click();
      await page.waitForTimeout(1500);
    }
    if (then) { await then(page); await page.waitForTimeout(900); }
    if (!name.startsWith('moment')) await page.mouse.move(size.width - 1, size.height - 1);
    await page.waitForTimeout(300);
    const png = await page.screenshot({ animations: 'disabled' });
    // The browser makes the WebP, so no picture library is needed.
    const webp = await page.evaluate(async (data) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = Math.min(2160, img.width); c.height = Math.round(img.height * (c.width / img.width));
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/webp', 0.82).split(',')[1];
    }, png.toString('base64'));
    writeFileSync(resolve(out, `${name}${scheme === 'dark' ? '-dark' : ''}.webp`), Buffer.from(webp, 'base64'));
    return true;
  } catch (e) {
    console.error(`${name} (${scheme}): ${String(e.message).split('\n')[0]}`);
    process.exitCode = 1;
    return false;
  } finally { await context.close(); }
}

try {
  const jobs = ['light', 'dark'].flatMap((scheme) => SHOTS.filter(([name]) => !only.length || only.includes(name)).map((shot) => [scheme, shot]));
  let taken = 0;
  // Three at a time: the first load of each app is mostly waiting.
  await Promise.all([1, 2, 3].map(async () => { for (let job = jobs.shift(); job; job = jobs.shift()) if (await take(...job)) taken++; }));
  console.log(`site-shots: ${taken} pictures in site/assets/shots`);
} finally {
  await browser.close();
  await server.close();
}
