import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData, deskFrom, resizeWindow, runTool } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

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

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
  mobius = await launch(fixture.origin + '/', { userData, stored: { 'mobius.inspector.kept.publish.inspector': '1' }, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Page layout');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Flyer', exact: true }).click();
  await expect(page(1)).toBeVisible();
}

/** The exact sizes are behind Place and size, open or not as it was left. */
const sizes = async () => { const all = shell().locator('.pub-rest'); if (!(await all.evaluate((d: HTMLDetailsElement) => d.open))) await all.locator('summary').click(); };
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
  await expect(shell().getByLabel('Thread', { exact: true })).toContainText('Frame 1 of');

  // Draw a rectangle on the first page with the R key, below the text frame.
  await page(1).click({ position: { x: 8, y: 8 } });
  await shell().keyboard.press('r');
  await expect(view().getByRole('status').filter({ hasText: 'draw the rectangle' })).toBeVisible();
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
  await sizes();
  await expect(shell().getByRole('group', { name: 'Place and size in millimeters' })).toBeVisible();
  await shot('publish-pages.png');

  // Delete takes it away again.
  await page(1).getByRole('button', { name: 'Shape' }).click();
  await shell().keyboard.press('Delete');
  await expect.poll(() => saved().pages[0]!.items.filter((it) => it.kind === 'shape').length).toBe(0);

  // Page setup: A5 landscape, and the frames that filled the margins move with them.
  await shell().keyboard.press('Escape');
  await runTool(shell(), 'Page setup…');
  const dialog = shell().getByRole('dialog', { name: 'Page setup' });
  await dialog.getByRole('radio', { name: 'A5' }).click();
  await dialog.getByRole('radio', { name: 'Landscape' }).click();
  await shot('publish-page-setup.png');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => [saved().page.w, saved().page.h]).toEqual([210, 148]);

  // Print draws every page at its size for the system's print window.
  await shell().evaluate(() => { (window as unknown as { printed: number }).printed = 0; window.print = () => { (window as unknown as { printed: number }).printed += 1; }; });
  await runTool(shell(), 'Print or PDF…');
  const printed = () => shell().evaluate(() => (window as unknown as { printed: number }).printed);
  // On A5 the long story can run past the pages made for A4, by how the computer's fonts measure it: then the check
  // before printing asks first (its own test is below), and Print anyway goes on.
  const check = shell().getByRole('dialog', { name: 'Before you print' });
  await expect.poll(async () => (await check.isVisible()) || (await printed()) === 1).toBe(true);
  if (await check.isVisible()) await check.getByRole('button', { name: 'Print anyway' }).click();
  await expect.poll(printed).toBe(1);
});

test('pages are added, moved and removed from the page strip', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...FLYER, pages: [FLYER.pages[0], { items: [{ id: 'r1', kind: 'shape', shape: 'rect', x: 20, y: 20, w: 50, h: 50, fill: '#ff0000' }] }] }));
  await start();
  const strip = shell().getByRole('navigation', { name: 'Pages' });
  await expect(strip.getByRole('button', { name: /^Page \d$/ })).toHaveCount(2);
  await strip.getByRole('button', { name: 'Page 2' }).click();
  await strip.getByRole('button', { name: 'Page 2' }).press('Alt+ArrowLeft');
  await expect.poll(() => saved().pages[0]!.items[0]!.id).toBe('r1');
  // Its menu moves it too.
  await strip.getByRole('button', { name: 'Page 1' }).click({ button: 'right' });
  await shell().getByRole('menuitem', { name: /^Move (down|right|later)/ }).click();
  await expect.poll(() => saved().pages[1]!.items[0]!.id).toBe('r1');
  await strip.getByRole('button', { name: 'Add page' }).click();
  await expect(strip.getByRole('button', { name: /^Page \d$/ })).toHaveCount(3);
  await expect.poll(() => saved().pages.length).toBe(3);
});

test('a master puts a page number on every page, mirrored on facing pages, and text styles change every story', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...FLYER, page: { ...FLYER.page, facing: true }, pages: [FLYER.pages[0], { items: [] }, { items: [] }], stories: { s1: '# Spring fair\n\nOn the green.' } }));
  await start();
  // No master yet: the page's part of the inspector offers one.
  await page(1).click({ position: { x: 8, y: 8 } });
  await shell().getByRole('group', { name: 'This page' }).getByRole('button', { name: 'New master' }).click();
  const bar = shell().getByRole('group', { name: 'Changing a master' });
  await expect(bar).toBeVisible();
  await expect(view().getByRole('region', { name: 'Master: Body' })).toBeVisible();
  await bar.getByRole('textbox', { name: 'Master name' }).fill('Inside');
  await shell().getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('menuitem', { name: 'Page number' }).click();
  await expect.poll(() => (saved() as Pub & { masters?: { name: string; items: Item[] }[] }).masters?.[0]).toMatchObject({ name: 'Inside', items: [{ kind: 'number' }] });
  // Move it to the outside corner.
  await sizes();
  await shell().getByRole('spinbutton', { name: 'X' }).fill('180');
  await shot('publish-master.png');
  await bar.getByRole('button', { name: 'Done' }).click();
  // Every page uses the first master, its number on each, mirrored on the left-hand page.
  await expect(page(2).locator('.pub-number')).toHaveText('2');
  await expect(page(3).locator('.pub-number')).toHaveText('3');
  const right = await page(3).locator('[data-from-master]').evaluate((el) => (el as HTMLElement).style.left);
  const left = await page(2).locator('[data-from-master]').evaluate((el) => (el as HTMLElement).style.left);
  expect(parseFloat(right)).toBeGreaterThan(600);
  expect(parseFloat(left)).toBeLessThan(150);
  expect(saved().pages.every((pg) => (pg as { master?: string }).master === 'A')).toBe(true);

  // Text styles: the title in red, centred, in every story.
  await runTool(shell(), 'Text styles…');
  const dialog = shell().getByRole('dialog', { name: 'Text styles' });
  await dialog.getByRole('radio', { name: 'Title' }).click();
  await dialog.getByRole('radio', { name: 'Center' }).click();
  await dialog.getByRole('spinbutton', { name: 'Size (pt)' }).fill('32');
  await shot('publish-text-styles.png');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => (saved() as Pub & { styles?: unknown }).styles).toEqual({ h1: { align: 'center', size: 32 } });
  await expect(page(1).locator('.pub-story h1')).toHaveCSS('text-align', 'center');
  await expect(page(1).locator('.pub-story h1')).toHaveCSS('font-size', '42.6667px');

  // The baseline grid shows on the pages.
  await runTool(shell(), 'Baseline grid');
  await expect(page(1).locator('.pub-grid')).toBeVisible();
});

const DOT_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('the check before printing lists what would print wrong and shows each one; Print anyway prints', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'publish', 'Club', 'Flyer files'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'publish', 'Club', 'Flyer files', 'dot.png'), Buffer.from(DOT_PNG, 'base64'));
  fs.writeFileSync(file(), JSON.stringify({ ...FLYER, pages: [{ items: [
    ...FLYER.pages[0]!.items,
    { id: 'p1', kind: 'picture', x: 15, y: 100, w: 80, h: 60, src: 'Flyer%20files/dot.png' },
    { id: 'p2', kind: 'picture', x: 100, y: 100, w: 80, h: 60 },
  ] }], stories: { s1: LONG } }));
  await start();
  await shell().evaluate(() => { (window as unknown as { printed: number }).printed = 0; window.print = () => { (window as unknown as { printed: number }).printed += 1; }; });
  await runTool(shell(), 'Print or PDF…');
  const dialog = shell().getByRole('dialog', { name: 'Before you print' });
  const list = dialog.getByRole('list', { name: 'What would print wrong' });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await expect(list).toContainText('words don’t fit in the text on page 1');
  await expect(list).toContainText('prints at 0 dots an inch');
  await expect(list).toContainText('has no picture');
  await shot('publish-check.png');
  // Show takes you to it, chosen.
  await list.getByRole('button', { name: /has no picture/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page(1).locator('[data-item="p2"]')).toHaveAttribute('data-selected', 'true');
  expect(await shell().evaluate(() => (window as unknown as { printed: number }).printed)).toBe(0);
  await runTool(shell(), 'Print or PDF…');
  await dialog.getByRole('button', { name: 'Print anyway' }).click();
  await expect.poll(() => shell().evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
});

test('a doc is laid out as a new publication: its title, its words in columns, its pictures on pages, page numbers', async () => {
  const docs = path.join(userData, 'workspace', 'docs', 'Club');
  fs.mkdirSync(path.join(docs, 'Fair files'), { recursive: true });
  fs.writeFileSync(path.join(docs, 'Fair files', 'green.png'), Buffer.from(DOT_PNG, 'base64'));
  fs.writeFileSync(path.join(docs, 'Fair.md'), `# The spring fair\n\n${LONG.replace('# Spring fair\n\n', '')}\n\n![The green](Fair%20files/green.png)\n`);
  await start();
  await shell().getByRole('button', { name: 'File: Flyer' }).click();
  await shell().getByRole('menuitem', { name: 'Lay out a doc…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Lay out a doc' });
  await dialog.getByRole('option', { name: /spring fair/ }).click();
  await shot('publish-lay-out.png');
  await dialog.getByRole('button', { name: 'Lay out' }).click();
  await expect(shell().getByRole('region', { name: 'Publication: The spring fair' })).toBeVisible();
  const laid = path.join(userData, 'workspace', 'publish', 'Club', 'The spring fair.json');
  await expect.poll(() => fs.existsSync(laid) && (JSON.parse(fs.readFileSync(laid, 'utf8')) as Pub).stories.s2, { timeout: 10_000 }).toContain('Paragraph 14');
  const pub = JSON.parse(fs.readFileSync(laid, 'utf8')) as Pub & { masters: { items: Item[] }[] };
  expect(pub.stories.s2).toContain('Paragraph 14');
  expect(pub.masters[0]!.items[0]!.kind).toBe('number');
  const pictures = pub.pages.flatMap((pg) => pg.items).filter((it) => it.kind === 'picture') as (Item & { src?: string })[];
  expect(pictures).toHaveLength(1);
  expect(fs.existsSync(path.join(userData, 'workspace', 'publish', 'Club', 'The spring fair files', 'green.png'))).toBe(true);
  const sheet = shell().getByRole('region', { name: 'Publication: The spring fair' });
  await expect(sheet.getByRole('region', { name: 'Page 1', exact: true }).locator('.pub-story h1')).toHaveText('The spring fair');
  await expect(sheet.locator('.pub-overset')).toHaveCount(0);
  await expect(sheet.getByRole('region', { name: 'Page 2', exact: true }).locator('.pub-number')).toHaveText('2');
  await shot('publish-laid-out.png');
});

test('Fit the copy asks Mobius to rewrite the story to fit its frames', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...FLYER, stories: { s1: LONG } }));
  await start([says(['I cut it to fit.'])]);
  await page(1).getByRole('button', { name: /^Text frame/ }).click();
  await shell().locator('.pub-overset-note').getByRole('button', { name: 'Fit the copy with Mobius' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).toContainText('I cut it to fit.');
  const asked = JSON.stringify(model!.requests[0]!.messages);
  expect(asked).toMatch(/Fit the copy: in this publication, story \\"s1\\" has \d+ words/);
  expect(asked).toContain('Paragraph 14');
});

test('a publication starts from a template, and prints with crop marks when asked', async () => {
  await start();
  await shell().getByRole('button', { name: 'File: Flyer' }).click();
  await shell().getByRole('menuitem', { name: 'New from a template…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Start from a template' });
  await expect(dialog.getByRole('listitem')).toHaveCount(5);
  await shot('publish-templates.png');
  await dialog.getByRole('listitem', { name: 'Newsletter' }).click();
  const sheet = shell().getByRole('region', { name: 'Publication: Newsletter' });
  await expect(sheet.getByRole('region', { name: 'Page 2', exact: true })).toBeVisible();
  const made = path.join(userData, 'workspace', 'publish', 'Club', 'Newsletter.json');
  await expect.poll(() => fs.existsSync(made) && (JSON.parse(fs.readFileSync(made, 'utf8')) as Pub).pages.length).toBe(2);
  await expect(sheet.getByRole('region', { name: 'Page 1', exact: true }).locator('.pub-story h1')).toHaveText('The Mill Lane News');
  await expect(sheet.getByRole('region', { name: 'Page 2', exact: true }).locator('.pub-number')).toHaveText('2');
  await shot('publish-newsletter.png');

  // Crop marks: the page on a bigger sheet, with marks at its corners.
  await runTool(shell(), 'Page setup…');
  const setup = shell().getByRole('dialog', { name: 'Page setup' });
  await setup.getByRole('switch', { name: /Crop marks when printing/ }).click();
  await setup.getByRole('button', { name: 'Done' }).click();
  await expect.poll(() => (JSON.parse(fs.readFileSync(made, 'utf8')) as { page: { marks?: boolean } }).page.marks).toBe(true);
  await shell().evaluate(() => {
    const w = window as unknown as { marks: number; size: string };
    window.print = () => { w.marks = document.querySelectorAll('.pub-print-marks line').length; w.size = document.querySelector('.pub-print style')?.textContent ?? ''; };
  });
  await runTool(shell(), 'Print or PDF…');
  // The template's picture frame is still empty, so the check stops first.
  await shell().getByRole('dialog', { name: 'Before you print' }).getByRole('button', { name: 'Print anyway' }).click();
  await expect.poll(() => shell().evaluate(() => (window as unknown as { marks?: number }).marks)).toBe(2 * 8);
  expect(await shell().evaluate(() => (window as unknown as { size: string }).size)).toContain('size: 234mm 321mm');
});

test('Mobius checks a publication it wrote: words that do not fit, a missing picture and a frame with no story', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...FLYER, pages: [{ items: [...FLYER.pages[0]!.items,
    { id: 'p1', kind: 'picture', x: 15, y: 80, w: 180, h: 100, src: 'Flyer files/green.jpg', fit: 'fill' },
    { id: 't2', kind: 'text', x: 15, y: 200, w: 180, h: 20 }] }], stories: { s1: LONG } }));
  await start([
    callsTool('publish-check', { path: 'publish/Club/Flyer.json' }),
    says(['The words run over the frame, the picture is missing and one frame is empty.']),
  ]);
  // The app measures the same overset the check estimates.
  await page(1).getByRole('button', { name: /^Text frame/ }).first().click();
  await expect(shell().locator('.pub-overset-note')).toContainText('don’t fit');
  await shell().getByRole('textbox', { name: 'Message Mobius' }).fill('Check the flyer before I print it.');
  await shell().keyboard.press('Enter');
  await expect(shell().getByRole('group', { name: 'Approval needed: publish.check' })).toContainText('Mobius wants to check the publication “Flyer”.');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(shell().getByRole('log', { name: 'Conversation' }).locator('.msg.assistant').last()).toContainText('one frame is empty');
  const tools = (model!.requests[1]!.messages as Array<{ role: string; content: string }>).filter((m) => m.role === 'tool');
  const text = tools.at(-1)!.content;
  const check = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as { stories_fill: Record<string, string>; notes: string[] };
  expect(Number(/about (\d+)%/.exec(check.stories_fill.s1!)![1])).toBeGreaterThan(100);
  const notes = check.notes.join(' ');
  expect(notes).toContain('Story s1 likely needs about');
  expect(notes).toContain('picture p1 shows Flyer files/green.jpg, which is not');
  expect(notes).toContain('text frame t2 has no story');
});

test('a picture is cropped in its frame: zoomed in, the part that shows moved, kept in the file, and reset', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'publish', 'Club', 'Flyer files'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'publish', 'Club', 'Flyer files', 'dot.png'), Buffer.from(DOT_PNG, 'base64'));
  fs.writeFileSync(file(), JSON.stringify({ ...FLYER, pages: [{ items: [...FLYER.pages[0]!.items, { id: 'p1', kind: 'picture', x: 15, y: 100, w: 80, h: 60, src: 'Flyer%20files/dot.png' }] }] }));
  await start();
  const frame = page(1).locator('[data-item="p1"]');
  await frame.click();
  await expect(frame).toHaveAttribute('data-selected', 'true');
  await sizes();
  const crop = shell().getByRole('group', { name: 'Crop' });
  await shell().getByRole('complementary', { name: 'Inspector' }).getByRole('slider', { name: 'Zoom' }).fill('200');
  await expect.poll(() => (saved().pages[0]!.items[1] as Item & { zoom?: number }).zoom).toBe(2);
  await crop.getByRole('spinbutton', { name: 'Across (%)' }).fill('0');
  await expect.poll(() => (saved().pages[0]!.items[1] as Item & { focus?: { x: number; y: number } }).focus).toEqual({ x: 0, y: 0.5 });
  const img = frame.locator('img.pub-picture');
  await expect(img).toHaveCSS('object-position', '0% 50%');
  await expect(img).toHaveCSS('transform', 'matrix(2, 0, 0, 2, 0, 0)');
  await crop.getByRole('button', { name: 'Reset crop' }).click();
  await expect.poll(() => { const it = saved().pages[0]!.items[1] as Item & { zoom?: number; focus?: unknown }; return [it.zoom, it.focus]; }).toEqual([undefined, undefined]);
  await expect(img).toHaveCSS('transform', 'none');
});

test('a picture is moved by hand in its frame: dragged, zoomed by the wheel and keys, each kept and undone, the frame staying put', async () => {
  // Twice as wide as it is tall, light to dark: there is something to see move.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="#cfe3f5"/><circle cx="200" cy="200" r="120" fill="#f0a13a"/><path d="M400 400 600 120 800 400z" fill="#3b7a57"/></svg>';
  fs.writeFileSync(file(), JSON.stringify({ ...FLYER, pages: [{ items: [...FLYER.pages[0]!.items, { id: 'p1', kind: 'picture', x: 60, y: 100, w: 80, h: 60 }] }] }));
  await start();
  const kept = () => saved().pages[0]!.items[1] as Item & { zoom?: number; focus?: { x: number; y: number } };
  const frame = page(1).locator('[data-item="p1"]');
  // A drawing is put in as a picture, so it is still there when the publication is opened again.
  await frame.click();
  const choosing = shell().waitForEvent('filechooser');
  await shell().getByRole('button', { name: 'Choose a picture…' }).click();
  await (await choosing).setFiles({ name: 'hill.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await expect(frame.locator('img.pub-picture')).toHaveAttribute('src', /^data:image\/png/);
  await expect.poll(() => (kept() as { src?: string }).src).toBe('Flyer%20files/hill.png');
  await frame.dblclick();
  await expect(frame).toHaveAttribute('data-cropping', 'true');
  await expect(frame.locator('.pub-crop-ghost')).toBeVisible();
  // Dragged right by a tenth of the frame: 8 mm of the 40 there are to spare.
  const box = (await frame.boundingBox())!;
  const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await shell().mouse.move(mid.x, mid.y);
  await shell().mouse.down();
  await shell().mouse.move(mid.x + box.width / 10, mid.y, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(() => kept().focus?.x).toBeCloseTo(0.3, 1);
  expect([kept().x, kept().y, kept().w, kept().h]).toEqual([60, 100, 80, 60]);
  // The wheel zooms, and does not scroll the desk.
  const top = await shell().locator('.pub-desk').evaluate((e) => e.scrollTop);
  await shell().mouse.wheel(0, -300);
  await expect.poll(() => kept().zoom ?? 1).toBeGreaterThan(1.5);
  expect(await shell().locator('.pub-desk').evaluate((e) => e.scrollTop)).toBe(top);
  if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, 'publish-crop-drag.png') });
  const zoom = kept().zoom!;
  await shell().keyboard.press('-');
  await expect.poll(() => kept().zoom ?? 1).toBeLessThan(zoom);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => kept().zoom).toBe(zoom);
  // Done: the next drag moves the frame again.
  await shell().keyboard.press('Enter');
  await expect(frame).not.toHaveAttribute('data-cropping', 'true');
  await shell().mouse.down();
  await shell().mouse.move(mid.x, mid.y + 40, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(() => kept().y).toBeGreaterThan(105);
  expect(kept().zoom).toBe(zoom);
  // From the inspector too, and Esc is done.
  await shell().getByRole('complementary', { name: 'Inspector' }).getByRole('button', { name: 'Crop', exact: true }).click();
  await expect(frame).toHaveAttribute('data-cropping', 'true');
  await shell().keyboard.press('Escape');
  await expect(frame).not.toHaveAttribute('data-cropping', 'true');
});

test('with the Desk on, the pages are a strip at the foot, a spread fills the desk, and a picture has its settings beside it', async () => {
  fs.mkdirSync(path.join(userData, 'workspace', 'publish', 'Club', 'Flyer files'), { recursive: true });
  fs.writeFileSync(path.join(userData, 'workspace', 'publish', 'Club', 'Flyer files', 'dot.png'), Buffer.from(DOT_PNG, 'base64'));
  fs.writeFileSync(file(), JSON.stringify({ ...FLYER, page: { ...FLYER.page, facing: true }, pages: [
    { items: [...FLYER.pages[0]!.items, { id: 'p1', kind: 'picture', x: 15, y: 100, w: 80, h: 60, src: 'Flyer%20files/dot.png' }] }, { items: [] }, { items: [] }] }));
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Flyer');
  await shell().getByRole('option', { name: /^Flyer/ }).first().click();
  await expect(page(1)).toBeVisible();
  const strip = shell().getByRole('navigation', { name: 'Pages' }), beside = shell().getByRole('complementary', { name: 'Inspector' });
  const kept = () => saved().pages[0]!.items.find((it) => it.id === 'p1') as Item & { zoom?: number; radius?: number };

  // The whole page is in view, over the strip, and nothing stands beside it while nothing is chosen.
  const foot = (await strip.boundingBox())!, first = (await page(1).boundingBox())!;
  expect(first.y).toBeGreaterThan(40);
  expect(first.y + first.height).toBeLessThanOrEqual(foot.y + 1);
  await expect(beside).toBeHidden();
  await shot('publish-desk.png');

  // A picture's settings come with it, clear of its page.
  await page(1).locator('[data-item="p1"]').click();
  await expect(beside.getByRole('heading', { name: 'Picture frame' })).toBeVisible();
  expect((await beside.boundingBox())!.x).toBeGreaterThanOrEqual(first.x + first.width);
  await beside.getByRole('slider', { name: 'Corners' }).fill('6');
  await expect.poll(() => kept().radius).toBe(6);
  await beside.getByRole('slider', { name: 'Zoom' }).fill('200');
  await expect.poll(() => kept().zoom).toBe(2);
  await shot('publish-desk-picture.png');
  await beside.getByRole('button', { name: 'Crop', exact: true }).click();
  await expect(page(1).locator('[data-item="p1"]')).toHaveAttribute('data-cropping', 'true');
  await shell().keyboard.press('Escape');
  // Its caption is a text frame under it, chosen to be written in.
  await beside.getByRole('button', { name: 'Add a caption' }).click();
  await expect(beside.getByRole('heading', { name: 'Text frame' })).toBeVisible();
  await expect.poll(() => saved().pages[0]!.items.at(-1)).toMatchObject({ kind: 'text', x: 15, y: 161.5, w: 80 });

  // The strip goes to the spread, whole, and what was chosen on the page before goes with its settings.
  await strip.getByRole('button', { name: 'Page 3' }).click();
  await expect(beside).toBeHidden();
  await expect(strip.getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'true');
  await expect.poll(async () => Math.abs((await page(3).boundingBox())!.y - first.y)).toBeLessThanOrEqual(2);
  await strip.getByRole('button', { name: 'Page 3' }).press('Alt+ArrowLeft');
  await strip.getByRole('button', { name: 'Page 1' }).click({ button: 'right' });
  await expect(shell().getByRole('menuitem', { name: 'Move right' })).toBeVisible();
  await shell().keyboard.press('Escape');
  await strip.getByRole('button', { name: 'Add page' }).click();
  await expect.poll(() => saved().pages.length).toBe(4);

  // Frames and shapes are drawn from Add, and their keys still work.
  await strip.getByRole('button', { name: 'Page 1' }).click();
  await expect.poll(async () => Math.abs((await page(1).boundingBox())!.y - first.y)).toBeLessThanOrEqual(2);
  await shell().getByRole('button', { name: 'Add', exact: true }).click();
  await shell().getByRole('menuitem', { name: /^Rectangle/ }).click();
  await expect(shell().getByText('Drag on the page to draw the rectangle')).toBeVisible();
  const at = (await page(1).boundingBox())!;
  await shell().mouse.move(at.x + at.width * 0.3, at.y + at.height * 0.7);
  await shell().mouse.down();
  await shell().mouse.move(at.x + at.width * 0.7, at.y + at.height * 0.8, { steps: 5 });
  await shell().mouse.up();
  await expect.poll(() => saved().pages[0]!.items.at(-1)!.kind).toBe('shape');
  await expect(beside.getByRole('heading', { name: 'Shape' })).toBeVisible();

  // The rest is under the name: a master is made and changed there.
  await shell().getByRole('button', { name: 'File: Flyer' }).click();
  await expect(shell().getByRole('menuitem', { name: 'Page setup…' })).toBeVisible();
  await expect(shell().getByRole('menuitem', { name: 'Print or save as PDF…' })).toBeVisible();
  await shell().getByRole('menuitem', { name: 'New master' }).click();
  const bar = shell().getByRole('group', { name: 'Changing a master' });
  await expect(bar).toBeVisible();
  await shot('publish-desk-master.png');
  await bar.getByRole('button', { name: 'Done' }).click();
  await expect(page(1)).toBeVisible();
});

test('with the Desk on, a small window shows a page at a time, and what is chosen has its tools at the foot', async () => {
  fs.writeFileSync(file(), JSON.stringify({ ...FLYER, page: { ...FLYER.page, facing: true }, pages: [FLYER.pages[0], { items: [] }, { items: [] }] }));
  deskFrom(userData);
  mobius = await launch(fixture.origin + '/', { userData });
  await resizeWindow(mobius.app, 720, 760);
  await expect.poll(() => shell().evaluate(() => window.innerWidth)).toBeLessThanOrEqual(720);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Flyer');
  await shell().getByRole('option', { name: /^Flyer/ }).first().click();
  await expect(page(1)).toBeVisible();
  // Mobius's own panel starts open the first time, over the page here.
  await shell().getByRole('complementary', { name: 'Agent' }).getByRole('button', { name: 'Hide', exact: true }).click();
  const strip = shell().getByRole('navigation', { name: 'Pages' });
  await strip.getByRole('button', { name: 'Page 2' }).click();
  await expect.poll(async () => { const a = await page(2).boundingBox(), b = await page(3).boundingBox(); return a!.y < b!.y; }).toBe(true);
  await strip.getByRole('button', { name: 'Page 1' }).click();
  await page(1).getByRole('button', { name: /^Text frame/ }).click();
  const tools = shell().getByRole('toolbar', { name: 'Text frame' });
  await expect(tools).toBeVisible();
  await shot('publish-desk-small.png');
  await tools.getByRole('button', { name: 'Words' }).click();
  await expect(shell().getByRole('textbox', { name: /Words/ })).toBeVisible();
});
