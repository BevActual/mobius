import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { barShare, launch, resizeWindow, startFixture, type Fixture, type Launched, removeTestData } from '../harness';
import { startModel, type ModelFixture } from '../model-fixture';

/** "Use in…" (docs/design/handing-over.md): work goes from one app into another through one menu, whichever two they are. */
let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture;
let userData: string;
const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==';
const at = (...p: string[]) => path.join(userData, 'workspace', ...p);
const put = (to: string, what: string | Buffer) => { fs.mkdirSync(path.dirname(at(to)), { recursive: true }); fs.writeFileSync(at(to), what); };
const read = (file: string) => { try { return fs.readFileSync(at(file), 'utf8'); } catch { return ''; } };
test.beforeEach(async () => {
  fixture = await startFixture();
  model = await startModel([]);
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-use-in-'));
  put('circuits/Bench/Lamp.json', JSON.stringify({ version: 1, parts: [{ id: 'V1', kind: 'supply', at: [4, 8] }, { id: 'R1', kind: 'resistor', at: [10, 4] }], joints: [], wires: [] }));
  put('docs/Work/Report.md', 'It works.\n');
  put('slides/Work/Review.md', '# Review\n');
  put('notes/Work/Bench log.md', '# Bench log\n\nTried it today.\n');
  put('boards/Work/Ideas.json', JSON.stringify({ version: 1, items: [] }));
  put('photos/Trip/Red.png', Buffer.from(DOT, 'base64'));
});
test.afterEach(async () => {
  await mobius?.close();
  mobius = undefined;
  await model.close();
  await fixture.close();
  removeTestData(userData);
});
const shell = () => mobius!.shell;
const where = (): Locator => shell().getByRole('dialog', { name: /^Use / });
async function start(): Promise<void> {
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await resizeWindow(mobius.app, 1440, 900);
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' }).first()).toBeVisible({ timeout: 15_000 });
}
async function openFound(name: string, app: string): Promise<void> {
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill(name);
  await shell().getByRole('option', { name: new RegExp(`^${name}.*${app}`) }).first().click();
}
const useLamp = async () => {
  await openFound('Lamp', 'Circuits');
  await barShare(shell()).click();
  await shell().getByRole('menuitem', { name: /^Use in…/ }).click();
  await expect(where()).toBeVisible();
};
const shot = async (name: string) => { if (process.env.MOBIUS_SCREENS) { await shell().waitForTimeout(500); await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, `use-in-${name}.png`) }); } };

test('a circuit’s picture goes at the end of a document, which opens, and Ctrl+Z takes it out', async () => {
  await start();
  await useLamp();
  await shot('where');
  await where().getByRole('button', { name: /^Report/ }).click();
  const page = shell().getByRole('textbox', { name: 'Document text' });
  await expect(page.locator('img')).toHaveCount(1);
  await expect.poll(() => read('docs/Work/Report.md')).toMatch(/^It works\.\n\n!\[[^\]]*\]\(.*Lamp\.png\)/);
  await shot('document');
  await page.press('Control+z');
  await expect(page.locator('img')).toHaveCount(0);
  await expect(page).toContainText('It works.');
});

test('it goes on a slide of its own after the one shown, and on a whiteboard, and at the end of a note', async () => {
  await start();
  await useLamp();
  await where().getByRole('searchbox', { name: 'Search for where' }).fill('revi');
  await shell().keyboard.press('Enter');
  await expect.poll(() => read('slides/Work/Review.md')).toMatch(/^##? Review\n[\s\S]*---[\s\S]*Lamp\.png/);
  await shot('slide');
  await useLamp();
  await where().getByRole('button', { name: /^Ideas/ }).click();
  await expect.poll(() => (JSON.parse(read('boards/Work/Ideas.json') || '{}') as { items?: { type: string }[] }).items?.map((i) => i.type)).toEqual(['image']);
  await useLamp();
  await where().getByRole('button', { name: /^Bench log/ }).click();
  await expect.poll(() => read('notes/Work/Bench log.md')).toMatch(/Tried it today\.\n\n!\[[^\]]*\]\(.*Lamp\.png\)/);
});

test('something new is made for it, named after it', async () => {
  await start();
  await useLamp();
  await where().getByRole('button', { name: 'A new deck' }).click();
  await expect.poll(() => read('slides/Work/Lamp.md')).toContain('Lamp.png');
  await useLamp();
  await where().getByRole('button', { name: 'A new document' }).click();
  await expect.poll(() => read('docs/Work/Lamp.md')).toContain('Lamp.png');
  await expect(shell().getByRole('textbox', { name: 'Document text' }).locator('img')).toHaveCount(1);
});

test('a photo goes from its card on the Desk', async () => {
  await start();
  await openFound('Red', 'Photo');
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Try the Desk');
  await shell().getByRole('option', { name: /^Try the Desk/ }).click();
  const desk = shell().getByRole('region', { name: 'The Desk' });
  await desk.getByRole('radio', { name: 'Open' }).click();
  await desk.getByRole('button', { name: /^More for Red/ }).click();
  await shell().getByRole('menuitem', { name: 'Use in…' }).click();
  await where().getByRole('button', { name: /^Report/ }).click();
  await expect.poll(() => read('docs/Work/Report.md')).toMatch(/Red\.(png|jpg)\)/);
});
