import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, startFixture, type Fixture, type Launched, removeTestData, resizeWindow, runTool } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

type Pt = [number, number] | [number, number, string];
type Face = { family?: string; glyphs: { name: string; chars?: string; advance: number; contours: Pt[][]; components?: { glyph: string; x: number; y: number }[] }[]; kerning: { left: string; right: string; value: number }[] };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
let ufoCopy: string;
const folder = () => path.join(userData, 'workspace', 'type', 'Fonts');
const faceFile = () => path.join(folder(), 'Harbour.json');
const beside = () => path.join(folder(), 'Harbour files');
const FACE = `{
  "version": 1,
  "family": "Harbour Sans",
  "unitsPerEm": 1000,
  "ascender": 800,
  "descender": -200,
  "xHeight": 500,
  "capHeight": 700,
  "glyphs": [
    {"name":"space","chars":" ","advance":260,"contours":[]},
    {"name":"H","chars":"H","advance":700,"contours":[[[80,0],[170,0],[170,310],[530,310],[530,0],[620,0],[620,700],[530,700],[530,390],[170,390],[170,700],[80,700]]]},
    {"name":"O","chars":"O","advance":760,"contours":[[[380,-10,"s"],[546,-10,"o"],[680,151,"o"],[680,350,"s"],[680,549,"o"],[546,710,"o"],[380,710,"s"],[214,710,"o"],[80,549,"o"],[80,350,"s"],[80,151,"o"],[214,-10,"o"]],[[380,75,"s"],[264,75,"o"],[170,198,"o"],[170,350,"s"],[170,502,"o"],[264,625,"o"],[380,625,"s"],[496,625,"o"],[590,502,"o"],[590,350,"s"],[590,198,"o"],[496,75,"o"]]]}
  ],
  "kerning": []
}
`;

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-type-'));
  ufoCopy = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-type-ufo-'));
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(faceFile(), FACE);
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model?.close();
  model = undefined;
  await fixture.close();
  removeTestData(userData);
  fs.rmSync(ufoCopy, { recursive: true, force: true });
});

const shell = () => mobius!.shell;
const face = () => JSON.parse(fs.readFileSync(faceFile(), 'utf8')) as Face;
const view = (): Locator => shell().getByRole('region', { name: 'Type: Harbour' });
/** The tools at the foot of the letter, and what stands beside it. */
const tools = () => view().getByRole('toolbar', { name: 'Draw' });
const side = () => shell().getByRole('complementary', { name: 'Inspector' });
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(env: Record<string, string> = {}): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model', ...env } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  // Wide enough for what stands beside a letter and Mobius both.
  await resizeWindow(mobius.app, 1440, 900);
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Type');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Harbour', exact: true }).click();
  await expect(view()).toBeVisible();
}

/** Where a point in font units is on screen, in the glyph being drawn. */
async function onScreen(x: number, y: number): Promise<[number, number]> {
  return view().getByRole('application').evaluate((svg: SVGSVGElement, [fx, fy]) => {
    const p = new DOMPoint(fx, -fy).matrixTransform(svg.getScreenCTM()!);
    return [p.x, p.y] as [number, number];
  }, [x, y] as [number, number]);
}

test('a glyph is drawn with the pen, points are nudged, and the test line is set in the font itself', async () => {
  await start();
  await expect(view().getByRole('list', { name: 'Letters' }).getByRole('button', { name: /^Glyph / })).toHaveCount(3);
  await expect(view()).toContainText('2 of 74 letters drawn');
  // The test line is the font compiled from what is drawn: it loads.
  await expect(view().locator('.type-test-line')).toHaveAttribute('data-ready', 'true');
  await shot('01-glyphs.png');

  // A letter not drawn yet is added from its faint tile, then drawn with the pen.
  await view().getByRole('button', { name: 'Add I', exact: true }).click();
  await expect.poll(() => face().glyphs.map((g) => g.name)).toEqual(['space', 'H', 'O', 'I']);
  // It opens with the pen in hand.
  await expect(tools().getByRole('button', { name: 'Pen' })).toHaveAttribute('aria-pressed', 'true');
  for (const [x, y] of [[100, 0], [300, 0], [300, 700], [100, 700], [100, 0]] as const) {
    const [sx, sy] = await onScreen(x, y);
    await shell().mouse.click(sx, sy);
  }
  await expect.poll(() => face().glyphs.find((g) => g.name === 'I')?.contours.length).toBe(1);
  const drawn = face().glyphs.find((g) => g.name === 'I')!.contours[0]!;
  expect(drawn).toHaveLength(4);
  [[100, 0], [300, 0], [300, 700], [100, 700]].forEach(([x, y], i) => {
    expect(Math.abs(drawn[i]![0] - x!)).toBeLessThanOrEqual(2);
    expect(Math.abs(drawn[i]![1] - y!)).toBeLessThanOrEqual(2);
  });
  await shot('02-pen.png');

  // Select a point of H and nudge it ten units left.
  await view().getByRole('button', { name: 'Glyph H', exact: true }).click();
  await tools().getByRole('button', { name: 'Select' }).click();
  const [hx, hy] = await onScreen(80, 0);
  await shell().mouse.click(hx, hy);
  await shell().keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => face().glyphs.find((g) => g.name === 'H')!.contours[0]![0]).toEqual([70, 0]);
  // Undo puts it back.
  await shell().keyboard.press('Control+z');
  await expect.poll(() => face().glyphs.find((g) => g.name === 'H')!.contours[0]![0]).toEqual([80, 0]);
  // The side bearing is set beside the glyph.
  await side().getByRole('spinbutton', { name: 'Right', exact: true }).fill('100');
  await expect.poll(() => face().glyphs.find((g) => g.name === 'H')!.advance).toBe(720);
  await shot('03-select.png');
  // Its space is dragged by the number under it, too.
  const pill = (await view().locator('[data-side="right"] [data-drag]').boundingBox())!;
  await shell().mouse.move(pill.x + pill.width / 2, pill.y + pill.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(pill.x + pill.width / 2 + 40, pill.y + pill.height / 2, { steps: 4 });
  await shell().mouse.up();
  await expect.poll(() => face().glyphs.find((g) => g.name === 'H')!.advance).toBeGreaterThan(730);
  // Back to all the letters, where the words can be typed over.
  await shell().getByRole('button', { name: 'Back to Letters' }).click();
  await view().getByRole('textbox', { name: 'Test line' }).fill('HO HI!');
  await expect(view().locator('.type-test-line')).toHaveText('HO HI!');
  await expect(view()).toContainText('1 letter in this line is still to draw');
});

test('pairs are kerned, the font is exported and installs, and a UFO goes out and comes back in', async () => {
  fs.mkdirSync(path.join(ufoCopy, 'Harbour Sans.ufo'));
  await start({ MOBIUS_TEST_UFO: path.join(ufoCopy, 'Harbour Sans.ufo') });
  await shell().getByRole('radio', { name: 'Spacing' }).click();
  await view().getByRole('button', { name: 'Another pair' }).click();
  await shell().getByRole('textbox', { name: 'Pair to kern' }).fill('HO');
  await shell().getByRole('button', { name: 'Add pair' }).click();
  await expect.poll(() => face().kerning).toEqual([{ left: 'H', right: 'O', value: -40 }]);
  await side().getByRole('spinbutton', { name: 'H then O' }).fill('-60');
  await expect.poll(() => face().kerning[0]?.value).toBe(-60);
  await shot('04-kerning.png');

  // Export writes a TrueType font beside the typeface, and the browser's font checker takes it.
  await runTool(shell(), 'Export font (.ttf)');
  await expect(view().getByRole('status')).toContainText('Harbour Sans.ttf');
  const ttf = fs.readFileSync(path.join(beside(), 'Harbour Sans.ttf'));
  expect(ttf.readUInt32BE(0)).toBe(0x00010000);
  const loads = await shell().evaluate(async (bytes) => { try { await new FontFace('check', new Uint8Array(bytes).buffer).load(); return 'ok'; } catch (e) { return String(e); } }, [...ttf]);
  expect(loads).toBe('ok');

  // UFO out, then that UFO back in as a typeface of its own.
  await runTool(shell(), 'Export UFO');
  await expect(view().getByRole('status')).toContainText('Harbour Sans.ufo');
  const ufo = path.join(beside(), 'Harbour Sans.ufo');
  expect(fs.readdirSync(path.join(ufo, 'glyphs')).sort()).toEqual(['H_.glif', 'O_.glif', 'contents.plist', 'space.glif']);
  fs.cpSync(ufo, path.join(ufoCopy, 'Harbour Sans.ufo'), { recursive: true });
  await runTool(shell(), 'Bring in a UFO…');
  const brought = path.join(folder(), 'Harbour Sans.json');
  // The file is made with the starter in it first, then the UFO's face is saved over it: wait for that, not just the file.
  const glyphsBack = () => (fs.existsSync(brought) ? (JSON.parse(fs.readFileSync(brought, 'utf8')) as Face).glyphs.map((g) => g.name) : []);
  await expect.poll(glyphsBack).toEqual(['space', 'H', 'O']);
  const back = JSON.parse(fs.readFileSync(brought, 'utf8')) as Face;
  expect(back.kerning).toEqual([{ left: 'H', right: 'O', value: -60 }]);
  await expect(shell().getByRole('region', { name: 'Type: Harbour Sans' })).toBeVisible();
});

test('accented letters are built from a letter and its accent, follow them, and go out in an .otf', async () => {
  const f = JSON.parse(FACE) as Face;
  f.glyphs.push({ name: 'acute', chars: '\u00b4', advance: 300, contours: [[[100, 0], [200, 0], [250, 150], [150, 150]]] });
  fs.writeFileSync(faceFile(), JSON.stringify(f));
  await start();
  await runTool(shell(), 'Accented letters…');
  const dialog = shell().getByRole('dialog', { name: 'Accented letters' });
  await expect(dialog.getByRole('status')).toHaveText('1 can be made now');
  await expect(dialog.getByLabel('Can be made')).toHaveText('\u00d3');
  // More need the grave, the circumflex and the rest drawn first.
  await expect(dialog).toContainText('once these are drawn');
  await shot('06-accents.png');
  await dialog.getByRole('button', { name: 'Make 1' }).click();
  await expect.poll(() => face().glyphs.find((g) => g.name === 'Oacute')).toMatchObject({ chars: '\u00d3', advance: 760, contours: [], components: [{ glyph: 'O', x: 0, y: 0 }, { glyph: 'acute', x: 205 }] });

  // It is chosen, with its parts listed; moving the accent up is kept in the file.
  const parts = side().getByRole('region', { name: 'Parts' });
  await expect(parts).toContainText('acute');
  await parts.getByRole('spinbutton', { name: 'Up' }).nth(1).fill('740');
  await expect.poll(() => face().glyphs.find((g) => g.name === 'Oacute')?.components?.[1]?.y).toBe(740);
  await shot('07-parts.png');

  // .otf: PostScript outlines, which the browser's font checker takes.
  await runTool(shell(), 'Export font (.otf)');
  await expect(view().getByRole('status')).toContainText('Harbour Sans.otf');
  const otf = fs.readFileSync(path.join(beside(), 'Harbour Sans.otf'));
  expect(otf.toString('latin1', 0, 4)).toBe('OTTO');
  const loads = await shell().evaluate(async (bytes) => { try { await new FontFace('check', new Uint8Array(bytes).buffer).load(); return 'ok'; } catch (e) { return String(e); } }, [...otf]);
  expect(loads).toBe('ok');
});

test('typefaces are listed in Design beside the designs: one opens in place, and a design brings Design back', async () => {
  const designs = path.join(userData, 'workspace', 'designs', 'Fonts');
  fs.mkdirSync(designs, { recursive: true });
  fs.writeFileSync(path.join(designs, 'Poster.json'), '{"version":1,"frames":[]}');
  await start();
  const side = shell().getByRole('complementary', { name: 'Designs' });
  const row = (name: string) => side.getByRole('button', { name, exact: true });
  await expect(row('Harbour')).toHaveAttribute('aria-current', 'page');
  await side.getByRole('button', { name: 'New, something else' }).click();
  await shell().getByRole('menuitem', { name: 'New typeface' }).click();
  await expect.poll(() => fs.readdirSync(path.join(userData, 'workspace', 'type', 'Fonts')).filter((f) => f.endsWith('.json')).length).toBe(2);
  await row('Harbour').click();
  await expect(view()).toBeVisible();
  // A design opens on its canvas; its layers come with Ctrl+\.
  await row('Poster').click();
  await expect(view()).toHaveCount(0);
  await expect(shell().getByRole('application', { name: 'Canvas' })).toBeVisible();
  await shell().keyboard.press('Control+\\');
  await expect(shell().getByRole('navigation', { name: 'Layers', exact: true })).toBeVisible();
});
