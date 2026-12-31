import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, resizeWindow, runTool, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

/** Design's Website part: a page of a design looked at, checked and saved as web pages. */
const INK = '#1d1a22';
const text = (id: string, name: string, x: number, y: number, w: number, words: string, size: number, more: object = {}) => ({ id, type: 'text', name, x, y, w, h: Math.round(size * 1.3), text: words, size, weight: 600, color: INK, ...more });
const box = (id: string, name: string, x: number, y: number, w: number, h: number, fill: string, more: object = {}) => ({ id, type: 'rect', name, x, y, w, h, fill, ...more });
const SITE = {
  version: 1, styles: [{ name: 'Paper', color: '#f8f3ea' }],
  frames: [
    { id: 'f1', name: 'Home', x: 0, y: 0, w: 1280, h: 1100, fill: 'style:Paper', children: [
      text('n1', 'Logo', 56, 30, 200, 'Harbor', 20), text('n2', 'To prices', 1140, 32, 84, 'Prices', 16, { align: 'right', link: 'f2' }),
      text('n3', 'Title', 56, 160, 900, 'Your boat, looked after while you are away', 72, { lineHeight: 1.05 }),
      { id: 'n4', type: 'image', name: 'The harbor', x: 56, y: 400, w: 1168, h: 420, src: 'Harbor%20files/harbor.png', radius: 20 },
      ...[0, 1, 2].flatMap((k) => [box(`b${k}`, `Card ${k + 1}`, 56 + k * 399, 860, 370, 160, '#ffffff', { radius: 16 }), text(`t${k}`, `Card ${k + 1} title`, 80 + k * 399, 884, 320, ['Lines and fenders', 'Engine', 'A photo on Friday'][k]!, 20)]),
    ] },
    { id: 'f2', name: 'Prices', x: 1400, y: 0, w: 1280, h: 700, fill: '#ffffff', children: [
      text('n5', 'Heading', 56, 120, 700, 'What it costs', 56), box('n6', 'Write', 56, 240, 200, 52, INK, { radius: 26 }), text('n7', 'Write label', 56, 254, 200, 'Write to us', 17, { align: 'center', color: '#ffffff' }),
      text('n8', 'Lost', 56, 400, 200, 'Boats', 17, { link: 'f9' }),
    ] },
  ],
};
let fixture: Fixture, model: ModelFixture | undefined, mobius: Launched | undefined, userData: string;
const design = () => path.join(userData, 'workspace', 'designs', 'Site', 'Harbor.json');
const read = () => { try { return fs.readFileSync(design(), 'utf8'); } catch { return ''; } };
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-site-'));
  fs.mkdirSync(path.join(path.dirname(design()), 'Harbor files'), { recursive: true });
  fs.writeFileSync(design(), JSON.stringify(SITE));
  // One blue pixel, stretched: the page only needs a picture with a size.
  fs.writeFileSync(path.join(path.dirname(design()), 'Harbor files', 'harbor.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADAgH/q842iQAAAABJRU5ErkJggg==', 'base64'));
});
test.afterEach(async () => { await mobius?.close(); mobius = undefined; await model?.close(); model = undefined; await fixture.close(); removeTestData(userData); });

/** Mobius with the design open: it is the only one, so Design opens it. */
async function open() {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, stored: { 'mobius.layout.design.edit': { size: {}, shown: {}, kept: { layers: true } }, 'mobius.design.allSettings': '1' }, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  const shell = mobius.shell;
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell.getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell.keyboard.press('Control+k');
  await shell.getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Design');
  await shell.keyboard.press('Enter');
  await expect(shell.getByRole('application', { name: 'Canvas' })).toBeVisible();
  return shell;
}

test('a design is looked at as a website, put right and saved as web pages', async () => {
  test.setTimeout(90_000);
  const shell = await open();
  await expect(shell.getByRole('application', { name: 'Canvas' })).toBeVisible();

  // The page on a computer and a phone, side by side, as a browser draws it.
  await runTool(shell, 'Make it a website');
  const computer = shell.frameLocator('iframe[title="Computer, 1280 wide"]'), phone = shell.frameLocator('iframe[title="Phone, 390 wide"]');
  await expect(computer.getByRole('heading', { level: 1 })).toHaveText('Your boat, looked after while you are away');
  const at = async (page: typeof phone, name: string) => (await page.getByText(name, { exact: true }).evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top }; }));
  expect((await at(computer, 'Engine')).y).toBeCloseTo((await at(computer, 'Lines and fenders')).y, 0);
  expect((await at(phone, 'Engine')).y).toBeGreaterThan((await at(phone, 'Lines and fenders')).y + 60);

  // What is still wrong, in words.
  const checks = shell.getByRole('region', { name: 'Before it goes out' });
  await expect(checks).toContainText('Everything fits from 320 to 2560 wide');
  await expect(checks).toContainText('“Lost” on Prices goes to a frame that is not on this page of the design.');
  await expect(checks).toContainText('1 picture has no description');
  await checks.getByRole('button', { name: 'Write it' }).click();
  await checks.getByRole('textbox', { name: 'What The harbor shows' }).fill('Boats at their moorings in the evening');
  await shell.keyboard.press('Enter');
  await expect(checks).toContainText('Every picture says what it shows');
  await shell.getByRole('region', { name: 'Site' }).getByRole('textbox', { name: 'In search' }).fill('Boats looked after, week by week.');
  await shell.keyboard.press('Enter');
  await expect.poll(read).toContain('"about":"Boats looked after, week by week."');

  // A link goes to its page; any width can be tried.
  await computer.getByRole('link', { name: 'Prices' }).click();
  await expect(computer.getByRole('heading', { level: 1 })).toHaveText('What it costs');
  await shell.getByRole('slider', { name: 'Width of the page' }).press('Shift+ArrowLeft');
  await expect(shell.locator('iframe[title="Computer, 1180 wide"]')).toBeVisible();
  if (process.env.MOBIUS_SCREENS) await shell.screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'design-site.png') });

  // Saved into the person's own web pages, and again into the same place.
  const site = path.join(userData, 'workspace', 'pages', 'Harbor');
  await shell.getByRole('button', { name: 'Save website' }).click();
  await expect(shell.getByRole('status').filter({ hasText: 'Saved in pages/Harbor.' })).toBeVisible();
  const html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
  expect(html).toContain('alt="Boats at their moorings in the evening"');
  expect(html).toContain('<meta name="description" content="Boats looked after, week by week.">');
  expect(html).toContain('href="prices.html"');
  for (const f of ['prices.html', 'style.css', 'pictures/harbor.webp', 'fonts/inter.woff2', 'fonts/license.txt']) expect(fs.existsSync(path.join(site, f)), f).toBe(true);
  fs.appendFileSync(path.join(site, 'style.css'), '/* mine */');
  await shell.getByRole('button', { name: 'Save website' }).click();
  await expect(shell.getByRole('status').filter({ hasText: 'kept as style (yours).css' })).toBeVisible();
  expect(fs.readFileSync(path.join(site, 'style (yours).css'), 'utf8')).toContain('/* mine */');
});

test('a layer opens a web or email address on the website', async () => {
  test.setTimeout(60_000);
  const shell = await open();
  await shell.getByRole('button', { name: 'Write', exact: true }).first().click();
  await shell.getByRole('combobox', { name: 'On click' }).selectOption({ label: 'Open a web or email address' });
  const address = shell.getByRole('textbox', { name: 'Address' });
  await address.fill('not one');
  await address.press('Enter');
  await expect(shell.getByText('That is not a web or email address.')).toBeVisible();
  await address.fill('hello@harbor.example');
  await address.press('Enter');
  await expect.poll(read).toContain('"href":"mailto:hello@harbor.example"');
});
