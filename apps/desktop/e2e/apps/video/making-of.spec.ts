import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, removeTestData, startFixture, type Fixture, type Launched } from '../../harness';

let fixture: Fixture;
let mobius: Launched | undefined;
let userData: string;
const DAY = 24 * 3_600_000, START = Date.parse('2026-03-02T17:00:00Z');
const at = (day: number) => START + day * DAY;

/** A file as it stood on each day, as its app keeps it: the versions beside it, and the file as it is now. */
function grew(file: string, ...points: [day: number, content: string][]): void {
  const [top, ...rest] = file.split('/'), full = path.join(userData, 'workspace', file), ext = path.extname(file);
  const versions = path.join(userData, 'workspace', top!, '.versions', rest.join('/').slice(0, -ext.length));
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.mkdirSync(versions, { recursive: true });
  for (const [day, content] of points.slice(0, -1)) fs.writeFileSync(path.join(versions, `${at(day)}${ext}`), content);
  const [day, content] = points.at(-1)!;
  fs.writeFileSync(full, content);
  fs.utimesSync(full, new Date(at(day)), new Date(at(day)));
}

const sticky = (id: string, text: string, x: number, y: number, color: string) => ({ id, type: 'sticky', x, y, w: 180, h: 180, color, text });
const text = (id: string, y: number, h: number, words: string, size: number, weight: number, color: string) => ({ id, type: 'text', name: words, x: 60, y, w: 700, h, text: words, size, weight, color });
const box = (id: string, x: number, y: number, w: number, h: number, fill: string, radius = 0) => ({ id, type: 'rect', name: id, x, y, w, h, fill, radius });

function sunroom(): void {
  grew('notes/Home/Sunroom ideas.md',
    [0, '# Sunroom ideas\n\nThe back porch gets sun until seven in the evening and nobody uses it.\n'],
    [1, '# Sunroom ideas\n\nThe back porch gets sun until seven in the evening and nobody uses it.\n\n- Glass on three sides\n- A long bench under the windows\n'],
    [3, '# Sunroom ideas\n\nThe back porch gets sun until seven in the evening and we want to live in it.\n\n- Glass on three sides\n- A long bench under the windows, with room for books\n- Warm floor for winter\n- Plants. So many plants.\n']);
  grew('sheets/Sunroom/Costs.csv',
    [4, 'Item,Quote,Paid\nWindows,"$18,000",\nFloor,"$6,500",\n'],
    [9, 'Item,Quote,Paid\nWindows,"$16,400","$4,100"\nFloor,"$6,500",\nHeating,"$3,200",\nBench,"$1,900",\n'],
    [20, 'Item,Quote,Paid\nWindows,"$16,400","$16,400"\nFloor,"$5,900","$5,900"\nHeating,"$3,200","$1,600"\nBench,"$1,900","$1,900"\nPaint,$640,$640\n']);
  grew('boards/Home/Mood.json',
    [6, JSON.stringify({ version: 1, items: [sticky('a', 'Morning coffee', 0, 0, 'yellow'), sticky('b', 'Oak and linen', 220, 0, 'green'), sticky('c', 'Lemon tree by the door', 440, 0, 'pink'), sticky('d', 'Books within reach', 0, 220, 'blue'), sticky('e', 'No overhead lights', 220, 220, 'yellow'), sticky('f', 'Rain on glass', 440, 220, 'blue')] })]);
  const layers = [box('Sky', 0, 0, 820, 420, '#bfe0f2'), box('Sun', 590, 70, 130, 130, '#ffd36b', 65), box('Hill', 0, 330, 820, 90, '#7fae7a'), box('Glass', 80, 150, 460, 230, '#e9f6fb', 10), box('Post 1', 226, 150, 10, 230, '#6b4b33'), box('Post 2', 384, 150, 10, 230, '#6b4b33'), box('Roof', 60, 126, 500, 30, '#6b4b33', 6), box('Bench', 100, 340, 420, 26, '#c98f56', 6), text('Title', 460, 60, 'Come and see the sunroom', 44, 700, '#2b2119'), text('Line', 524, 34, 'Open house, Saturday from four', 24, 400, '#6b5c4f')];
  grew('designs/Home/Invitation.json', [14, JSON.stringify({ version: 1, styles: [], frames: [{ id: 'f1', name: 'Invitation', x: 0, y: 0, w: 820, h: 600, fill: '#fff8ee', children: layers }] })]);
  grew('docs/Home/The plan.md',
    [5, '# The plan\n\n## What we are building\n\nA glass room on the back porch, twelve feet by sixteen, open to the kitchen.\n'],
    [12, '# The plan\n\n## What we are building\n\nA glass room on the back porch, twelve feet by sixteen, open to the kitchen.\n\n## Order of work\n\n1. Take down the old railing\n2. Lay the floor\n3. Windows in\n'],
    [28, '# The plan\n\n## What we are building\n\nA glass room on the back porch, fourteen feet by sixteen, open to the kitchen and the garden.\n\n## Order of work\n\n1. Take down the old railing\n2. Lay the floor, with heating under it\n3. Windows in\n4. Build the bench\n5. Paint\n\nDone by the first week of April. The lemon tree moves in last.\n']);
  grew('slides/Home/Open house.md', [33, '<!-- theme: {"palette":"ocean","heading":"serif"} -->\n\n<!-- style: warm -->\n### Open house\n# The sunroom\n\n---\n\n## Five weeks\n- One porch\n- Twenty-two panes of glass\n- One very long bench\n\n---\n\n## What we learned\n- Heat the floor first\n- Order glass early\n\n---\n\n<!-- style: dark -->\n# Come and sit down\n']);
  const ref = (app: string, name: string) => ({ id: `i-${name}`, app, ref: JSON.stringify({ app, path: name }), label: path.basename(name, path.extname(name)) });
  fs.writeFileSync(path.join(userData, 'projects.json'), JSON.stringify([{ id: 'p1', name: 'Sunroom', rules: {}, threads: [], items: [
    ref('notes', 'Home/Sunroom ideas.md'), { id: 'i-costs', app: 'sheets', ref: JSON.stringify({ app: 'sheets', workbook: 'Sunroom', sheet: 'Costs' }), label: 'Costs' }, ref('board', 'Home/Mood.json'),
    ref('design', 'Home/Invitation.json'), ref('docs', 'Home/The plan.md'), ref('slides', 'Home/Open house.md')] }, { id: 'p2', name: 'Garden', rules: {}, threads: [] }]));
}

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-making-'));
  sunroom();
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await fixture.close();
  removeTestData(userData);
});

const shell = () => mobius!.shell;
async function open(space: string): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData });
  await shell().evaluate((id) => localStorage.setItem('mobius.work.space', id), space === 'Sunroom' ? 'p1' : 'p2');
  await shell().reload();
  await shell().waitForSelector('html[data-keys-ready]', { state: 'attached' });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Home');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: `More for ${space}` }).click();
  await shell().getByRole('menuitem', { name: 'The making of…' }).click();
}
const screen = async (name: string) => { if (process.env.MOBIUS_SCREENS) await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `making-of-${name}.png`) }); };

test('the making of a space plays from its kept versions, and is kept in Video as shots', async () => {
  test.setTimeout(120_000);
  await open('Sunroom');
  const dialog = shell().getByRole('dialog', { name: 'The making of Sunroom' });
  const film = dialog.getByRole('img', { name: /^Sunroom: / });
  await expect(film).toHaveAccessibleName('Sunroom: Five weeks, from first note to last change');
  for (const app of ['Notes', 'Sheets', 'Whiteboard', 'Design', 'Docs', 'Slides']) await expect(dialog.getByRole('group', { name: 'In it' }).getByRole('button', { name: app })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('radio', { name: '15 seconds' }).click();
  await dialog.getByRole('group', { name: 'In it' }).getByRole('button', { name: 'Slides' }).click();
  await screen('choose');
  await dialog.getByRole('button', { name: 'Make the film' }).click();
  // It plays at once; nothing is written yet.
  await expect(dialog.getByText('of 0:15')).toBeVisible();
  await expect.poll(async () => Number(await film.getAttribute('data-at'))).toBeGreaterThan(0.5);
  expect(fs.existsSync(path.join(userData, 'workspace', 'video'))).toBe(false);
  await dialog.getByRole('button', { name: 'Keep' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Kept in Video, as The making of Sunroom', { timeout: 60_000 });
  const cut = JSON.parse(fs.readFileSync(path.join(userData, 'workspace', 'video', 'The making of Sunroom', 'cut.json'), 'utf8')) as { shots: { clip: string; in: number; out: number }[] };
  expect(cut.shots.length).toBe(6);
  expect(cut.shots[0]!.in).toBe(0);
  expect(cut.shots.at(-1)!.out).toBe(15);
  await dialog.getByRole('button', { name: 'Edit in Video' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(shell().getByRole('region', { name: 'Timeline' })).toBeVisible();
});

test('a space with nothing in it says so and makes no film', async () => {
  await open('Garden');
  const dialog = shell().getByRole('dialog', { name: 'The making of Garden' });
  await expect(dialog.getByRole('status')).toContainText('Nothing here has a history to film yet');
  await expect(dialog.getByRole('button', { name: 'Make the film' })).toBeDisabled();
});
