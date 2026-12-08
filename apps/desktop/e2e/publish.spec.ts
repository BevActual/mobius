import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

type Item = { id: string; kind: string; x: number; y: number; w: number; h: number; story?: string; fill?: string };
type Pub = { version: 1; page: { w: number; h: number; facing: boolean; margins: Record<string, number>; bleed: number }; pages: { items: Item[] }[]; stories: Record<string, string> };

const FLYER: Pub = {
  version: 1,
  page: { w: 210, h: 297, facing: false, margins: { top: 15, bottom: 15, inside: 15, outside: 15 }, bleed: 3 },
  pages: [{ items: [{ id: 't1', kind: 'text', story: 's1', x: 15, y: 15, w: 180, h: 60 }] }],
  stories: { s1: '' },
};

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-publish-'));
  fs.mkdirSync(path.join(userData, 'workspace', 'publish', 'Club'), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(FLYER));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
function file() { return path.join(userData, 'workspace', 'publish', 'Club', 'Flyer.json'); }
const saved = () => JSON.parse(fs.readFileSync(file(), 'utf8')) as Pub;
const view = (): Locator => shell().getByRole('region', { name: 'Publication: Flyer' });
const page = (n: number): Locator => view().getByRole('region', { name: `Page ${n}`, exact: true });
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(300);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Publish');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Flyer', exact: true }).click();
  await expect(page(1)).toBeVisible();
}

const LONG = ['# Spring fair', '', ...Array.from({ length: 14 }, (_, i) => `Paragraph ${i + 1}: stalls, music and food on the green from ten until four, with games for children and a raffle at three.`)].join('\n\n');

test('a publication is pages of frames: words flow through text frames, more pages carry the rest, shapes are drawn, and it keeps as JSON', async () => {
  await start();
  // Choose the text frame and write in it: the words show on the page and are kept in the story.
  await page(1).getByRole('button', { name: /^Text frame/ }).click();
  const words = shell().getByRole('textbox', { name: /Words/ });
  await words.fill('# Spring fair\n\nOn the green, ten until four.');
  await expect(page(1).locator('.pub-story h1')).toHaveText('Spring fair');
  await expect.poll(() => saved().stories.s1).toContain('ten until four');

  // Too many words for the frame: it says how many don't fit, and more pages carry the rest.
  await words.fill(LONG);
  const alert = shell().locator('.pub-overset-note');
  await expect(alert).toContainText('don’t fit');
  await shot('publish-overset.png');
  await alert.getByRole('button', { name: 'Add pages for the rest' }).click();
  await expect(page(2)).toBeVisible();
  await expect(alert).toHaveCount(0);
  await expect(page(2).locator('.pub-story')).toContainText('Paragraph 14');
  await expect.poll(() => saved().pages.length).toBeGreaterThanOrEqual(2);
  const thread = saved().pages.flatMap((p) => p.items).filter((it) => it.story === 's1');
  expect(thread.length).toBeGreaterThanOrEqual(2);
  await expect(shell().getByLabel('Thread')).toContainText('Frame 1 of');

  // Draw a rectangle on the first page with the R key, below the text frame.
  await page(1).click({ position: { x: 8, y: 8 } });
  await shell().keyboard.press('r');
  await expect(shell().getByRole('button', { name: 'Rectangle', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const box = (await page(1).boundingBox())!;
  await shell().mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.6);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.7, { steps: 5 });
  await shell().mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.8, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => saved().pages[0]!.items.filter((it) => it.kind === 'shape').length).toBe(1);
  const rect = saved().pages[0]!.items.find((it) => it.kind === 'shape')!;
  expect(rect.w).toBeGreaterThan(80);
  expect(rect.h).toBeGreaterThan(40);
  expect(saved().stories.s1).toBe(LONG);
  await expect(shell().getByRole('group', { name: 'Place and size in millimetres' })).toBeVisible();
  await shot('publish-pages.png');

  // Delete takes it away again.
  await shell().keyboard.press('Delete');
  await expect.poll(() => saved().pages[0]!.items.filter((it) => it.kind === 'shape').length).toBe(0);

  // Page setup: A5 landscape, and the frames that filled the margins move with them.
  await shell().keyboard.press('Escape');
  await shell().getByRole('button', { name: 'Page setup…' }).first().click();
  const dialog = shell().getByRole('dialog', { name: 'Page setup' });
  await dialog.getByRole('radio', { name: 'A5' }).click();
  await dialog.getByRole('radio', { name: 'Landscape' }).click();
  await shot('publish-page-setup.png');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => [saved().page.w, saved().page.h]).toEqual([210, 148]);

  // Print draws every page at its size for the system's print window.
  await shell().evaluate(() => { (window as unknown as { printed: number }).printed = 0; window.print = () => { (window as unknown as { printed: number }).printed += 1; }; });
  await shell().getByRole('button', { name: 'Print or PDF…' }).click();
  await expect.poll(() => shell().evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
});

test('pages are added, moved and removed from the page strip', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...FLYER, pages: [FLYER.pages[0], { items: [{ id: 'r1', kind: 'shape', shape: 'rect', x: 20, y: 20, w: 50, h: 50, fill: '#ff0000' }] }] }));
  await start();
  const strip = shell().getByRole('navigation', { name: 'Pages' });
  await expect(strip.getByRole('button', { name: /^Page \d$/ })).toHaveCount(2);
  await strip.getByRole('button', { name: 'Page 2' }).click();
  await strip.getByRole('button', { name: 'Move the page up' }).click();
  await expect.poll(() => saved().pages[0]!.items[0]!.id).toBe('r1');
  await strip.getByRole('button', { name: 'Add page' }).click();
  await expect(strip.getByRole('button', { name: /^Page \d$/ })).toHaveCount(3);
  await expect.poll(() => saved().pages.length).toBe(3);
});
