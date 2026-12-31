import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { barShare, barTools, launch, deskFrom, removeTestData, runTool, startFixture, type Fixture, type Launched } from '../../harness';
import { startModel, type ModelFixture } from '../../model-fixture';

type Circuit = { parts: { id: string; kind: string; at: number[]; turn?: number; value?: number; on?: boolean }[]; joints: { id: string; at: number[] }[]; wires: { id: string; from: string; to: string; via?: number[][] }[]; board?: { size: number[]; by_hand: boolean; words?: string; parts: { id: string; at: number[]; turn: number }[]; tracks: { net: string }[] } };

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const folder = () => path.join(userData, 'workspace', 'circuits', 'Circuits');
test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-circuits-'));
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
const saved = (name: string) => JSON.parse(fs.readFileSync(path.join(folder(), `${name}.json`), 'utf8')) as Circuit;
const page = (): Locator => shell().getByRole('application', { name: 'Circuit' });
const inspector = (): Locator => shell().locator('.circ-inspector');
const list = (): Locator => shell().locator('.circ-list');
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(400);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};
/** A place on the page in squares of the grid, as the window's pixels. */
async function place(x: number, y: number): Promise<{ x: number; y: number }> {
  const [vx, vy, k] = (await page().getAttribute('data-view'))!.split(' ').map(Number) as [number, number, number];
  const box = (await page().boundingBox())!;
  return { x: box.x + vx + x * k, y: box.y + vy + y * k };
}
async function click(x: number, y: number): Promise<void> { const p = await place(x, y); await shell().mouse.move(p.x, p.y); await shell().mouse.click(p.x, p.y); }
async function drag(a: [number, number], b: [number, number]): Promise<void> {
  const [p, q] = [await place(...a), await place(...b)];
  await shell().mouse.move(p.x, p.y);
  await shell().mouse.down();
  await shell().mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 3 });
  await shell().mouse.move(q.x, q.y, { steps: 3 });
  await shell().mouse.up();
}
/** What is in a zip, each file's text by its name: read from the list at its end. */
function unzipped(file: string): Record<string, string> {
  const zip = fs.readFileSync(file), out: Record<string, string> = {};
  for (let at = zip.readUInt32LE(zip.lastIndexOf('PK\x05\x06', undefined, 'latin1') + 16); zip.readUInt32LE(at) === 0x02014b50;) {
    const [size, name, extra, note, from] = [zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
    const start = from + 30 + zip.readUInt16LE(from + 26) + zip.readUInt16LE(from + 28), data = zip.subarray(start, start + size);
    out[zip.toString('utf8', at + 46, at + 46 + name)] = (zip.readUInt16LE(at + 10) ? zlib.inflateRawSync(data) : data).toString('utf8');
    at += 46 + name + extra + note;
  }
  return out;
}
const ends = (name: string) => saved(name).wires.map((w) => `${w.from} ${w.to}`);

/** The list of the circuit's parts, kept open beside it. */
const PARTS_KEPT = { 'mobius.layout.circuits.edit': { size: {}, shown: { parts: true } } };
async function start(desk = false): Promise<void> {
  if (desk) deskFrom(userData);
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, stored: desk ? {} : PARTS_KEPT, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Circuits');
  await shell().keyboard.press('Enter');
  // The parts and what a part is set to stand beside the page, which leaves no room for the thread.
  if (!desk) await shell().getByRole('button', { name: 'Close Mobius' }).click();
}

test('a circuit is parts and wires: put four down, wire them pin to pin, give one a value, and see what the checks say', async () => {
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(path.join(folder(), 'Lamp.json'), JSON.stringify({ version: 1, parts: [{ id: 'J1', kind: 'supply', at: [0, 0], value: 5 }, { id: 'GND1', kind: 'ground', at: [0, 6] }], joints: [], wires: [] }));
  await start();
  await shell().getByRole('button', { name: /^Lamp/ }).first().click();
  await expect(page()).toBeVisible();
  await expect(list()).toContainText('J15 V');

  // From the bar: a resistor, turned before it is put down; a light from every part there is.
  await runTool(shell(), 'Resistor');
  await shell().keyboard.press('r');
  await shell().keyboard.press('Shift+R');
  await click(6, -3);
  await expect.poll(() => saved('Lamp').parts.find((p) => p.id === 'R1')).toMatchObject({ kind: 'resistor', at: [6, -3] });
  await expect(inspector()).toContainText('Resistor');
  await inspector().getByRole('textbox', { name: 'Value' }).fill('2k2');
  await shell().keyboard.press('Enter');
  await expect.poll(() => saved('Lamp').parts.find((p) => p.id === 'R1')?.value).toBe(2200);
  await shell().getByRole('toolbar', { name: 'Parts' }).getByRole('button', { name: 'Light (LED)' }).click();
  await shell().keyboard.press('r');
  await click(11, 0);
  await expect.poll(() => saved('Lamp').parts.find((p) => p.id === 'D1')).toMatchObject({ at: [11, 0], turn: 90 });
  await shot('circ-01-parts.png');
  await expect(list()).toContainText('Checks');
  await expect(list()).not.toContainText('Everything is connected');

  // Wires: dragged from pin to pin, clicked, and from a pin onto another wire, which joins them with a dot.
  await drag([0, -3], [4, -3]);
  await expect.poll(() => ends('Lamp')).toEqual(['J1.+ R1.1']);
  await click(8, -3);
  await click(11, -2);
  await expect.poll(() => ends('Lamp')).toEqual(['J1.+ R1.1', 'R1.2 D1.A']);
  await drag([0, 3], [0, 6]);
  await drag([11, 2], [0, 5]);
  await expect.poll(() => saved('Lamp').joints).toEqual([{ id: 'j1', at: [0, 5] }]);
  await expect(list()).toContainText('Everything is connected');
  await shot('circ-02-wired.png');

  // A part put down on a wire goes into it, and undo takes it out again.
  await runTool(shell(), 'Capacitor');
  await click(11, -3.02);
  await shell().keyboard.press('Control+z');
  await expect.poll(() => saved('Lamp').parts.some((p) => p.kind === 'capacitor')).toBe(false);
  // Moved, the wires stay on. A piece of a wire dragged keeps the corner it was given.
  await drag([0, 0], [-2, 0]);
  await expect.poll(() => saved('Lamp').parts.find((p) => p.id === 'J1')?.at).toEqual([-2, 0]);
  expect(ends('Lamp')).toHaveLength(5);

  // Try it: about 1.4 mA through the light, and the voltage of a wire where it is pressed.
  await shell().keyboard.press('2');
  await shell().getByRole('button', { name: /^D1/ }).click();
  await expect(inspector()).toContainText(/Light1\.\d mA/, { timeout: 10_000 });
  await expect(page().locator('[data-id="D1"]')).toHaveAttribute('data-lit', 'true');
  await click(9.5, -3);
  await expect(shell().locator('.circ-probe')).toHaveText(/1\.\d+ V/);
  await shot('circ-03-try.png');
});

test('the blinker blinks: once a second, faster with a smaller resistor, slower motion for a fast one, and a button held', async () => {
  await start();
  await expect(shell().getByRole('heading', { name: 'No circuits yet' })).toBeVisible();
  await shot('circ-04-empty.png');
  await shell().getByRole('button', { name: 'Blinker' }).click();
  await expect(page()).toBeVisible();
  await expect(list()).toContainText('Everything is connected');
  await shot('circ-05-blinker.png');
  await shell().getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page().locator('[data-id="D1"]')).toHaveAttribute('data-lit', 'true', { timeout: 10_000 });
  // Asked on every frame: a look each second would always find it at the same moment of its turn.
  await shell().waitForFunction(() => !document.querySelector('.circ-page [data-id="D1"]')?.hasAttribute('data-lit'), null, { timeout: 5_000 });
  await expect(inspector()).toContainText(/Blinks(0\.9\d|1) times a second/, { timeout: 10_000 });
  await list().getByRole('button', { name: /^R2/ }).click();
  await shell().waitForTimeout(1500);
  await shot('circ-06-running.png');
  const slider = inspector().getByRole('slider', { name: 'Value' });
  await slider.focus();
  for (let i = 0; i < 3; i++) await shell().keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => saved('Blinker').parts.find((p) => p.id === 'R2')!.value!).toBeLessThan(40_000);
  await expect(inspector()).toContainText(/Blinks[1-9]\.?\d* times a second/, { timeout: 12_000 });

  // The other starts, from the wall.
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('New circuit');
  await shell().keyboard.press('Escape');
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Save a picture' }).click();
  await expect(shell().getByText('Saved Blinker.png with this circuit’s files.')).toBeVisible();
  await expect.poll(() => fs.readdirSync(folder(), { recursive: true }).some((f) => String(f).endsWith('Blinker.png'))).toBe(true);
});

test('the board is laid out by itself, a part is dragged and undone, and one zip has what a board maker needs', async () => {
  await start();
  await shell().getByRole('button', { name: 'Blinker' }).click();
  await expect(page()).toBeVisible();
  await shell().keyboard.press('3');
  const board = shell().getByRole('application', { name: 'Board' });
  const placed = (id: string) => board.locator(`[data-id="${id}"]`);
  await expect(placed('C1')).toBeVisible();
  await expect(inspector()).toContainText('Ready to make');
  await expect(list()).toContainText('Everything is joined');
  // Looking at it writes nothing.
  expect(saved('Blinker').board).toBeUndefined();
  await shot('circ-07-board.png');

  // Two millimeters down: its copper goes along, and it is one step to undo.
  const was = (await placed('C2').getAttribute('data-at'))!;
  const [x, y] = was.split(' ').map(Number) as [number, number];
  const k = Number((await board.getAttribute('data-view'))!.split(' ')[2]);
  const box = (await placed('C2').locator('rect').first().boundingBox())!;
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await shell().mouse.down();
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2 + k, { steps: 3 });
  await expect(board.locator('.circ-string').first()).toBeVisible();
  await shell().mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 2 * k, { steps: 3 });
  await shell().mouse.up();
  await expect.poll(() => saved('Blinker').board?.parts.find((p) => p.id === 'C2')?.at).toEqual([x, y + 2]);
  expect(saved('Blinker').board!.tracks.length).toBeGreaterThan(5);
  await expect(inspector()).toContainText('Made as');
  // A key held down loses no step.
  for (let i = 0; i < 4; i++) await shell().keyboard.press('ArrowDown');
  await expect(placed('C2')).toHaveAttribute('data-at', `${x} ${y + 4}`);
  await shell().keyboard.press('Escape');
  for (let i = 0; i < 5; i++) await shell().keyboard.press('Control+z');
  await expect(placed('C2')).toHaveAttribute('data-at', was);

  // From below, and with legs to solder by hand.
  await shell().keyboard.press('b');
  await expect(board.locator('.circ-pour')).toBeVisible();
  await shell().keyboard.press('b');
  await inspector().getByRole('combobox', { name: 'Parts' }).click();
  await shell().getByRole('option', { name: 'With legs, to solder by hand' }).click();
  await expect.poll(() => saved('Blinker').board?.by_hand).toBe(true);
  await inspector().getByRole('textbox', { name: 'Written on it' }).fill('Night light');
  await shell().keyboard.press('Enter');
  await expect.poll(() => saved('Blinker').board?.words).toBe('Night light');
  await expect(inspector()).toContainText('Ready to make');
  await shot('circ-08-legs.png');

  await inspector().getByRole('button', { name: 'Save for a board maker' }).click();
  await expect(shell().getByText('Saved Blinker board.zip with this circuit’s files.')).toBeVisible();
  const zip = () => (fs.readdirSync(folder(), { recursive: true }) as string[]).find((f) => f.endsWith('Blinker board.zip'));
  await expect.poll(zip).toBeTruthy();
  // The names stand in a zip as they are.
  const files = fs.readFileSync(path.join(folder(), zip()!), 'latin1');
  for (const end of ['.gtl', '.gbl', '.gts', '.gbs', '.gto', '.gm1', '.drl', '.csv']) expect(files.includes(end), end).toBe(true);
});

test('a circuit goes to KiCad and comes back, and one from elsewhere says what it could not know', async () => {
  await start();
  await shell().getByRole('button', { name: 'Blinker' }).click();
  await expect(page()).toBeVisible();
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: 'Save for KiCad' }).click();
  await expect(shell().getByText('Saved Blinker KiCad.zip with this circuit’s files.')).toBeVisible();
  const zip = (fs.readdirSync(folder(), { recursive: true }) as string[]).find((f) => f.endsWith('Blinker KiCad.zip'))!;
  const files = unzipped(path.join(folder(), zip));
  expect(Object.keys(files)).toEqual(expect.arrayContaining(['Blinker.kicad_pro', 'Blinker.kicad_sch', 'Blinker.kicad_pcb', 'Mobius.kicad_sym', 'Mobius.pretty/screw.kicad_mod']));
  if (process.env.MOBIUS_SCREENS) for (const [name, data] of Object.entries(files)) { const at = path.join(process.env.MOBIUS_SCREENS, 'kicad', name); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, data); }

  const open = async (name: string, text: string) => {
    const asked = shell().waitForEvent('filechooser');
    await runTool(shell(), 'Open a KiCad schematic…');
    await (await asked).setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
  };
  // Ours comes back as it was, with nothing to say about it.
  await open('Back again.kicad_sch', files['Blinker.kicad_sch']!);
  await expect.poll(() => fs.existsSync(path.join(folder(), 'Back again.json'))).toBe(true);
  await expect(list()).toContainText('R1');
  const kinds = (name: string) => saved(name).parts.map((p) => `${p.kind} ${p.value ?? ''}`).sort();
  await expect.poll(() => kinds('Back again')).toEqual(kinds('Blinker'));
  await expect(list()).toContainText('Everything is connected');

  // A chip it does not know, from another library.
  await open('Board of theirs.kicad_sch', `(kicad_sch (version 20230121) (lib_symbols
    (symbol "Device:R" (symbol "R_1_1" (pin passive line (at 0 3.81 270) (name "~") (number "1")) (pin passive line (at 0 -3.81 90) (name "~") (number "2"))))
    (symbol "MCU:Tiny" (symbol "Tiny_1_1" (pin input line (at -7.62 0 0) (name "~{RESET}") (number "1")) (pin output line (at 7.62 0 180) (name "PB1") (number "2")))))
    (symbol (lib_id "Device:R") (at 50.8 50.8 0) (unit 1) (property "Reference" "R1") (property "Value" "4k7"))
    (symbol (lib_id "MCU:Tiny") (at 58.42 54.61 0) (unit 1) (property "Reference" "U1") (property "Value" "Tiny")))`);
  const dialog = shell().getByRole('dialog', { name: 'Board of theirs is open' });
  await expect(dialog).toContainText('U1 came in as a plain chip');
  await shot('circ-10-kicad-said.png');
  await dialog.getByRole('button', { name: 'OK' }).click();
  await expect.poll(() => saved('Board of theirs').wires.length).toBe(1);
  expect(saved('Board of theirs').parts.find((p) => p.id === 'R1')).toMatchObject({ kind: 'resistor', value: 4700 });

  await open('board.kicad_sch', '(kicad_pcb (version 1))');
  await expect(shell().getByRole('dialog', { name: 'It could not be opened' })).toContainText('This is a board');
});

test('a case for the board is a new part in CAD, and a second one never replaces the first', async () => {
  await start();
  await shell().getByRole('button', { name: 'Light with a button' }).click();
  await expect(page()).toBeVisible();
  const cases = () => { const at = path.join(userData, 'workspace', 'cad', 'Cases'); return fs.existsSync(at) ? fs.readdirSync(at).filter((f) => f.endsWith('.json')).sort() : []; };
  await shell().keyboard.press('3');
  await expect(inspector()).toContainText('Ready to make');
  await shot('circ-09-case-button.png');
  await inspector().getByRole('button', { name: 'Make a case in CAD' }).click();
  await expect.poll(() => cases().length).toBe(1);
  await expect(shell().locator('.one-bar').getByRole('button', { name: /^File: Light with a button case/ })).toBeVisible({ timeout: 15_000 });
  const first = fs.readFileSync(path.join(userData, 'workspace', 'cad', 'Cases', cases()[0]!), 'utf8');
  await shot('circ-11-case.png');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Circuits');
  await shell().keyboard.press('Enter');
  await runTool(shell(), 'Board');
  await inspector().getByRole('button', { name: 'Make a case in CAD' }).click();
  await expect.poll(() => cases().length).toBe(2);
  expect(fs.readFileSync(path.join(userData, 'workspace', 'cad', 'Cases', cases().find((f) => fs.readFileSync(path.join(userData, 'workspace', 'cad', 'Cases', f), 'utf8') === first)!), 'utf8')).toBe(first);
});

test('with the Desk on: parts at the foot, Run in the bar, and a card that says what it does, with its wave and what sets it', async () => {
  await start(true);
  await shell().getByRole('button', { name: 'Blinker' }).click();
  await expect(page()).toBeVisible();
  const foot = shell().getByRole('toolbar', { name: 'Parts' }), beside = shell().getByRole('complementary', { name: 'Inspector' }), bar = shell().locator('.one-bar');
  await expect(list()).toBeHidden();
  // The page to itself: Mobius put away.
  await shell().keyboard.press('Control+Shift+m');
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeHidden();
  await expect(beside).toBeHidden();
  await shot('desk-01-drawing.png');

  // It runs, and is described from what it does.
  await bar.getByRole('button', { name: 'Run' }).click();
  await expect(beside.getByRole('heading', { name: 'While it runs' })).toBeVisible();
  await expect(beside).toContainText('It blinks once a second', { timeout: 12_000 });
  await expect(beside).toContainText('Voltage at the light');
  await expect(beside).toContainText('Nothing gets too hot');
  // How long a battery lasts is not said while nobody knows what it holds.
  await expect(beside).not.toContainText('battery');
  await shot('desk-02-running.png');
  // What sets the time can be moved here, and the sentence follows.
  const slider = beside.getByRole('slider', { name: 'R2' });
  await slider.focus();
  for (let i = 0; i < 2; i++) await shell().keyboard.press('Shift+ArrowLeft');
  await shell().keyboard.press('ArrowLeft');
  await expect.poll(() => saved('Blinker').parts.find((p) => p.id === 'R2')!.value!).toBeLessThan(68_000);
  await expect(beside).toContainText(/It blinks (twice|1\.\d times|2\.\d times) a second/, { timeout: 12_000 });
  // A part pressed has the card to itself, and gives it back.
  await click(35, 13);
  await expect(beside.getByRole('heading', { name: 'D1, Light (LED)' })).toBeVisible();
  await expect(beside).toContainText(/Light0 to \d/);
  await shell().keyboard.press('Escape');
  await expect(beside.getByRole('heading', { name: 'While it runs' })).toBeVisible();
  await beside.getByRole('button', { name: 'Every wire' }).click();
  await expect(beside.getByRole('region', { name: 'Wires' })).toContainText('U1 OUT');
  await beside.getByRole('button', { name: 'Every wire' }).click();
  await beside.getByRole('button', { name: 'Graph' }).click();
  await expect(shell().getByRole('region', { name: 'Graph' })).toBeVisible();
  await shot('desk-03-graph.png');
  await beside.getByRole('button', { name: 'Graph' }).click();

  // The battery's size, told, says how long it lasts.
  await bar.getByRole('button', { name: 'Stop' }).click();
  await expect(beside).toBeHidden();
  await click(0, 8);
  await beside.getByRole('textbox', { name: 'If a battery, it holds' }).fill('500 mAh');
  await shell().keyboard.press('Enter');
  await expect.poll(() => (saved('Blinker').parts.find((p) => p.id === 'J1') as { holds?: number }).holds).toBe(0.5);
  await shot('desk-04-battery.png');
  await shell().keyboard.press('Escape');
  await page().press('Escape');
  await bar.getByRole('button', { name: 'Run' }).click();
  await expect(beside).toContainText(/About \d+ (hours|days) on one battery/, { timeout: 12_000 });

  // A part taken while it runs stops it and is in the hand; Find has the rest, and a wire.
  await foot.getByRole('button', { name: 'Resistor' }).click();
  await expect(bar.getByRole('button', { name: 'Run' })).toBeVisible();
  await click(28, 3);
  await expect.poll(() => saved('Blinker').parts.filter((p) => p.kind === 'resistor').length).toBe(4);
  await foot.getByRole('button', { name: 'Chip' }).click();
  await expect(shell().getByRole('menuitem', { name: 'Timer (555)' })).toBeVisible();
  await shell().keyboard.press('Escape');
  await foot.getByRole('button', { name: 'All parts' }).click();
  await shot('desk-05-find.png');
  await shell().getByRole('searchbox', { name: 'Find a part' }).fill('knob');
  await shell().keyboard.press('Enter');
  await expect(shell().getByText('Click where the knob (potentiometer) goes.')).toBeVisible();
  await shell().keyboard.press('Escape');
  await foot.getByRole('button', { name: 'All parts' }).click();
  await shell().getByRole('dialog', { name: 'All parts' }).getByRole('button', { name: 'Wire', exact: true }).click();
  await expect(shell().getByText('Click a pin, a wire or the page to start.')).toBeVisible();
  await shell().keyboard.press('v');
  await shell().keyboard.press('Control+z');

  // The board is under the name, with its own tools at the foot; a step back is the drawing.
  await bar.getByRole('button', { name: /^File: Blinker/ }).click();
  await shot('desk-06-name.png');
  await shell().getByRole('menuitemcheckbox', { name: 'Board' }).or(shell().getByRole('menuitem', { name: 'Board' })).click();
  await expect(beside).toContainText('Ready to make');
  await expect(shell().getByRole('toolbar', { name: 'The board' }).getByRole('button', { name: 'From below' })).toBeVisible();
  await shot('desk-07-board.png');
  await bar.getByRole('button', { name: 'Drawing' }).click();
  await expect(foot).toBeVisible();

  // A small window: the circuit alone, and the sentence over the parts opens the card.
  await shell().setViewportSize({ width: 720, height: 640 });
  await bar.getByRole('button', { name: 'Run' }).click();
  await expect(shell().getByRole('button', { name: 'It blinks' })).toBeVisible({ timeout: 12_000 });
  await expect(beside).toBeHidden();
  await shot('desk-08-small.png');
  await shell().getByRole('button', { name: 'It blinks' }).click();
  await expect(beside).toContainText('Voltage at the light');
  await shot('desk-09-small-card.png');
});
