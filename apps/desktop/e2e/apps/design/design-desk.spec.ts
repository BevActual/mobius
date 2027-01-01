import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deskFrom, launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../../harness';

/** Design and Type with the Desk on: the tools at the foot, settings beside what is chosen, the lists under the name. */
interface Layer { id: string; name: string; x: number; y: number; w: number; h: number; [key: string]: unknown }
const text = (id: string, x: number, y: number, words: string, size: number, more: object = {}): Layer => ({ id, type: 'text', name: words, x, y, w: 330 - (x - 30), h: Math.round(size * 1.3), text: words, size, weight: 400, color: 'style:Ink', ...more });
const day = (id: string, y: number, at: string, what: string, where: string): Layer[] => [text(`${id}a`, 30, y + 8, at, 14, { w: 60, color: 'style:Muted' }), text(`${id}b`, 98, y, what, 16, { w: 260, weight: 600 }), text(`${id}c`, 98, y + 24, where, 14, { w: 260, color: 'style:Muted' }),
  { id: `${id}d`, type: 'rect', name: 'Line', x: 30, y: y + 56, w: 330, h: 1, fill: '#e5e5ea', radius: 0 }];
const TRIP = {
  version: 1,
  styles: [{ name: 'Ink', color: '#1d1d1f' }, { name: 'Muted', color: '#6e6e73' }, { name: 'Coral', color: '#e8592b' }],
  frames: [
    { id: 'f1', name: 'Home', x: 0, y: 0, w: 390, h: 760, fill: '#ffffff', radius: 44, children: [
      { id: 'photo', type: 'rect', name: 'Photo', x: 0, y: 0, w: 390, h: 330, fill: '#7a8ea6', radius: 0, gradient: { angle: 180, from: '#5d7391', to: '#e9a86a' } },
      text('t1', 30, 200, 'Three days in the Alps', 34, { w: 280, h: 90, weight: 700, color: '#ffffff' }),
      text('t2', 30, 356, 'Today', 20, { weight: 600 }),
      ...day('d1', 400, '7:10', 'Train from the station', 'Platform 4'), ...day('d2', 474, '12:30', 'Lunch at the lake', 'Table for 14'), ...day('d3', 548, '16:00', 'Walk to the hut', 'Bring a jacket'),
      { id: 'button', type: 'rect', name: 'Button', x: 30, y: 672, w: 330, h: 52, fill: 'style:Coral', radius: 26, link: 'f2' },
      text('label', 30, 687, 'See the map', 16, { align: 'center', weight: 600, color: '#ffffff' }),
    ] },
    { id: 'f2', name: 'Day one', x: 430, y: 0, w: 390, h: 760, fill: '#f5f0e8', radius: 44, children: [
      text('m1', 30, 60, 'Day one', 34, { weight: 700 }), text('m2', 30, 108, 'Up by cable car, down on foot', 16, { color: 'style:Muted' }),
      { id: 'map', type: 'rect', name: 'Map', x: 30, y: 150, w: 330, h: 250, fill: '#cddabd', radius: 28 },
      { id: 'spot', type: 'ellipse', name: 'Spot', x: 280, y: 190, w: 24, h: 24, fill: 'style:Coral' },
    ] },
    { id: 'f3', name: 'Who’s coming', x: 860, y: 0, w: 390, h: 760, fill: '#ffffff', radius: 44, children: [
      text('w1', 30, 60, '14 of us', 34, { weight: 700 }),
      ...['Priya', 'Tom', 'Lena', 'Mei', 'Sam'].flatMap((n, i): Layer[] => [{ id: `p${i}`, type: 'ellipse', name: `${n}’s picture`, x: 30, y: 130 + i * 72, w: 48, h: 48, fill: ['#e5e0d5', '#d6e4fd', '#fdd8de', '#f2daf3', '#d7f0d0'][i] }, text(`q${i}`, 98, 143 + i * 72, n, 16, { w: 200, weight: 600 })]),
    ] },
  ],
};

let fixture: Fixture, mobius: Launched | undefined, userData: string;
const file = () => path.join(userData, 'workspace', 'designs', 'Trips', 'Alps trip.json');
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-design-desk-'));
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(TRIP));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
  removeTestData(userData);
});
const shell = () => mobius!.shell;
const canvas = (): Locator => shell().getByRole('application', { name: 'Canvas' });
const foot = (): Locator => shell().getByRole('toolbar', { name: 'Draw' });
const card = (): Locator => shell().getByRole('complementary', { name: 'Inspector' });
const layer = (id: string): Record<string, unknown> => { try { return (JSON.parse(fs.readFileSync(file(), 'utf8')) as typeof TRIP).frames.flatMap((f) => f.children).find((c) => c.id === id) ?? {}; } catch { return {}; } };
const home = () => { try { return (JSON.parse(fs.readFileSync(file(), 'utf8')) as typeof TRIP).frames[0]!; } catch { return { children: [] as Layer[] }; } };
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(400); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) }); } };
const nameMenu = async (row: string | RegExp) => { await shell().getByRole('button', { name: 'File: Alps trip' }).click(); await shell().getByRole('menuitem', { name: row }).or(shell().getByRole('menuitemcheckbox', { name: row })).first().click(); };
async function open(name: string): Promise<void> {
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData });
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
  await shell().getByRole('option', { name: new RegExp(`^${name}`) }).first().click();
  // Mobius starts at the side: put away, the work has the whole window.
  await shell().getByRole('button', { name: 'Close Mobius' }).click();
  if (name !== 'Alps trip') return;
  await expect.poll(async () => (await canvas().boundingBox())!.width).toBeGreaterThan(1400);
  await nameMenu(/^Zoom to fit/);
}

test('nothing stands at the sides; what is chosen has the settings that matter first beside it, and all of them a press away', async () => {
  await open('Alps trip');
  await expect(canvas()).toBeVisible();
  await expect(card()).toBeHidden();
  await expect(shell().getByRole('region', { name: 'Layers' })).toHaveCount(0);
  await expect(shell().getByRole('radiogroup', { name: 'Work on' })).toHaveCount(0);
  await canvas().getByLabel('Rectangle Button').click({ position: { x: 24, y: 4 } });
  await expect(card().getByRole('heading', { name: 'Button' })).toBeVisible();
  await expect(card().getByLabel('When pressed')).toHaveValue('f2');
  await expect(card().getByLabel('Fill style')).toHaveValue('style:Coral');
  await shot('design-desk.png');
  if (process.env.MOBIUS_SCREENS) {
    await shell().emulateMedia({ colorScheme: 'dark' });
    await shot('design-desk-dark.png');
    await shell().emulateMedia({ colorScheme: null });
    for (const [w, h] of [[1000, 700], [720, 640]] as const) { await resizeWindow(mobius!.app, w, h); await shot(`design-desk-${w}.png`); }
    await resizeWindow(mobius!.app, 1440, 900);
  }
  // A slider's whole slide is one step of Undo, and the card's shadow is kept.
  const height = card().getByRole('slider', { name: 'Height' });
  await height.focus();
  await shell().keyboard.press('ArrowRight');
  await shell().keyboard.press('ArrowRight');
  await expect.poll(() => layer('button').h).toBe(54);
  await card().getByLabel('Shadow').selectOption('soft');
  await expect.poll(() => JSON.stringify(layer('button').shadow ?? null)).toContain('12');
  await card().getByRole('button', { name: 'All settings' }).click();
  await expect(card().getByLabel('X', { exact: true })).toBeVisible();
  await shot('design-desk-all.png');
  await card().getByRole('button', { name: 'Fewer settings' }).click();
  await expect(card().getByLabel('When pressed')).toBeVisible();
  await canvas().focus();
  await shell().keyboard.press('Escape');
  await expect(card()).toBeHidden();
});

test('the tools at the foot draw, and Try it plays the design', async () => {
  await open('Alps trip');
  // A press takes the tool; the drag after it draws where it goes.
  const ellipse = foot().getByRole('button', { name: 'Ellipse' }), made = () => home().children.filter((c) => c.name === 'Ellipse').map((c) => ({ x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.w) }));
  await ellipse.click();
  await expect(ellipse).toHaveAttribute('aria-pressed', 'true');
  const map = (await canvas().getByLabel('Rectangle Photo').boundingBox())!, z = map.width / 390;
  await shell().mouse.move(map.x + 40 * z, map.y + 60 * z);
  await shell().mouse.down();
  await shell().mouse.move(map.x + 140 * z, map.y + 160 * z, { steps: 4 });
  await shell().mouse.up();
  await expect(foot().getByRole('button', { name: 'Move' })).toHaveAttribute('aria-pressed', 'true');
  await expect(card().getByRole('heading', { name: 'Ellipse' })).toBeVisible();
  await expect.poll(() => made().length).toBe(1);
  expect(Math.abs(made()[0]!.x - 40) + Math.abs(made()[0]!.y - 60) + Math.abs(made()[0]!.w - 100)).toBeLessThan(8);
  // Pressed twice, it puts one in the middle, and the next one beside that.
  for (const n of [2, 3]) { await ellipse.click(); await ellipse.click(); await expect.poll(() => made().length).toBe(n); }
  expect(made()[2]!.x).toBe(made()[1]!.x + 16);
  await foot().getByRole('button', { name: 'More' }).click();
  await shell().getByRole('menuitemcheckbox', { name: /^Star/ }).or(shell().getByRole('menuitem', { name: /^Star/ })).click();
  await expect(shell().getByText(/to draw a star/)).toBeVisible();
  await expect(foot().getByRole('button', { name: 'More' })).toHaveAttribute('aria-pressed', 'true');
  await canvas().focus();
  await shell().keyboard.press('Escape');
  await shell().getByRole('button', { name: 'Try it' }).click();
  await expect(shell().getByRole('dialog', { name: /^Present/ }).or(shell().getByLabel(/^Present/)).first()).toBeVisible();
});

test('a frame takes a ready size or a width from its card, and its size label is never selected', async () => {
  await open('Alps trip');
  await canvas().getByText('Who’s coming', { exact: true }).click();
  const size = card().getByLabel('Size');
  await expect(size).toHaveValue('');
  await size.selectOption('Slide');
  const frame = () => JSON.parse(fs.readFileSync(file(), 'utf8')).frames[2] as { w: number; h: number };
  await expect.poll(() => [frame().w, frame().h]).toEqual([1920, 1080]);
  await expect.poll(async () => { const f = (await canvas().getByLabel('Frame Who’s coming').boundingBox())!; return f.x + f.width; }).toBeLessThan(1110);
  await shot('design-desk-size.png');
  await card().getByRole('slider', { name: 'Width' }).focus();
  await shell().keyboard.press('ArrowLeft');
  await expect.poll(() => frame().w).toBe(1919);
  const corner = (await canvas().locator('.design-handle[data-handle="se"]').boundingBox())!;
  await shell().mouse.move(corner.x + 3, corner.y + 3);
  await shell().mouse.down();
  await shell().mouse.move(corner.x - 40, corner.y + 30, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => frame().w).toBeLessThan(1900);
  expect(await shell().evaluate(() => String(getSelection()))).toBe('');
});

test('a label on a slide is big enough, whole on the canvas, and T works right after a size is picked', async () => {
  await open('Alps trip');
  await canvas().getByText('Who’s coming', { exact: true }).click();
  await card().getByLabel('Size').selectOption('Slide');
  const label = () => (JSON.parse(fs.readFileSync(file(), 'utf8')).frames[2].children as { type: string; text?: string; size: number; w: number; h: number; autoSize?: string }[]).find((c) => c.text?.startsWith('Before'));
  const slide = canvas().getByLabel('Frame Who’s coming');
  await expect.poll(async () => { const f = (await slide.boundingBox())!; return f.x + f.width; }).toBeLessThan(1110);
  await shell().keyboard.press('t');
  await expect(foot().getByRole('button', { name: 'Text' })).toHaveAttribute('aria-pressed', 'true');
  const at = (await slide.boundingBox())!;
  await shell().mouse.click(at.x + at.width * 0.3, at.y + at.height * 0.7);
  const typing = shell().getByRole('textbox', { name: 'Text of Text' });
  await expect(typing).toBeFocused();
  await shell().keyboard.type('Before: 14% of a core');
  expect(await typing.evaluate((el) => [el.scrollLeft, el.scrollTop, el.scrollHeight - el.clientHeight])).toEqual([0, 0, 0]);
  await shell().keyboard.press('Escape');
  await expect.poll(() => label()).toMatchObject({ size: 36, autoSize: 'width' });
  const drawn = canvas().locator('.design-node', { hasText: 'Before: 14% of a core' });
  const whole = () => drawn.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); const a = r.getBoundingClientRect(), b = el.getBoundingClientRect(); return [r.getClientRects().length, a.right <= b.right + 0.5, a.bottom <= b.bottom + 2]; });
  expect(await whole()).toEqual([1, true, true]);
  await shot('design-desk-label.png');
  // More words than fit beside it wrap inside the slide, all of them in the box.
  await drawn.dblclick();
  await shell().keyboard.type('Before: 14% of a core, all day long, on every computer that had the window open and nothing else to do');
  await shell().keyboard.press('Escape');
  await expect.poll(() => label()?.autoSize).toBe('height');
  await expect.poll(async () => (await drawn.evaluate((el) => el.scrollHeight - el.clientHeight))).toBeLessThanOrEqual(0);
});

test('layers, colors, the website and hand-off open from the name', async () => {
  await open('Alps trip');
  await shell().getByRole('button', { name: 'File: Alps trip' }).click();
  // What can't be done now, with nothing chosen to copy, is not listed.
  await expect(shell().getByRole('menuitem', { name: /^Layers/ })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: /^Copy as React/ })).toHaveCount(0);
  await shot('design-desk-name.png');
  await shell().getByRole('menuitem', { name: /^Layers/ }).click();
  const layers = shell().getByRole('region', { name: 'Layers' }).or(shell().getByRole('dialog', { name: 'Layers' })).first();
  await expect(layers).toBeVisible();
  await layers.getByText('Map', { exact: true }).click();
  await expect(card().getByRole('heading', { name: 'Map' })).toBeVisible();
  await shot('design-desk-layers.png');
  await canvas().focus();
  await shell().keyboard.press('Escape');
  await nameMenu(/^Colors/);
  await expect(card().getByRole('list', { name: 'Color styles' })).toBeVisible();
  await shot('design-desk-colors.png');
  await nameMenu(/^Make it a website/);
  await expect(canvas()).toBeHidden();
  await shot('design-desk-website.png');
  await shell().getByRole('button', { name: 'Back to Design' }).click();
  await expect(canvas()).toBeVisible();
});

test('a letter of a typeface has its tools at its foot and its settings beside it', async () => {
  const font = path.join(userData, 'workspace', 'type', 'Fonts', 'Harbour.json');
  fs.mkdirSync(path.dirname(font), { recursive: true });
  fs.writeFileSync(font, JSON.stringify({ version: 1, family: 'Harbour Sans', unitsPerEm: 1000, ascender: 800, descender: -200, xHeight: 500, capHeight: 700, kerning: [], glyphs: [{ name: 'space', chars: ' ', advance: 260, contours: [] },
    { name: 'H', chars: 'H', advance: 700, contours: [[[80, 0], [170, 0], [170, 310], [530, 310], [530, 0], [620, 0], [620, 700], [530, 700], [530, 390], [170, 390], [170, 700], [80, 700]]] }] }));
  await open('Harbour');
  await shell().getByRole('button', { name: 'Glyph H', exact: true }).click();
  await expect(shell().getByRole('application', { name: 'Drawing H' })).toBeVisible();
  await expect(foot().getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true');
  await expect(card().getByRole('spinbutton', { name: 'Width' })).toHaveValue('700');
  await shot('type-desk.png');
  await foot().getByRole('button', { name: 'Pen' }).click();
  await expect(foot().getByRole('button', { name: 'Pen' })).toHaveAttribute('aria-pressed', 'true');
  await shell().getByRole('button', { name: 'Back to Letters' }).click();
  await expect(shell().getByRole('application', { name: 'Drawing H' })).toBeHidden();
  await expect(card()).toBeHidden();
  await shot('type-desk-letters.png');
});
