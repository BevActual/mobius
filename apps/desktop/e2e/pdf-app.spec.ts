import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { launch, startFixture, type Fixture, type Launched, removeTestData } from './harness';
import { startModel, type ModelFixture } from './model-fixture';

let fixture: Fixture;
let mobius: Launched | undefined;
let model: ModelFixture | undefined;
let userData: string;
const folder = () => path.join(userData, 'workspace', 'pdf', 'Papers');
const leaseFile = () => path.join(folder(), 'Lease.pdf');

/** A three-page lease: words on each page, a "tenant" field to fill in on the last. */
async function lease(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 3; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Lease agreement page ${i}`, { x: 60, y: 760, size: 20, font });
    page.drawText(i === 2 ? 'The rent is due on the first day of each month.' : 'Harbour Street flat, two rooms.', { x: 60, y: 720, size: 14, font });
  }
  const field = doc.getForm().createTextField('tenant');
  field.addToPage(doc.getPage(2), { x: 60, y: 600, width: 300, height: 28 });
  return doc.save();
}
const kept = async () => PDFDocument.load(fs.readFileSync(leaseFile()));

test.beforeEach(async () => {
  fixture = await startFixture();
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mobius-pdf-'));
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(leaseFile(), await lease());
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
const app = (): Locator => shell().locator('.pdf-app');
const status = (): Locator => app().locator('.pdf-status');
const shot = async (name: string) => {
  if (!process.env.MOBIUS_SCREENS) return;
  await shell().waitForTimeout(500);
  await shell().screenshot({ path: path.join(process.env.MOBIUS_SCREENS, name) });
};

async function start(): Promise<void> {
  model = await startModel([]);
  mobius = await launch(fixture.origin + '/', { userData, env: { MOBIUS_AGENT_URL: model.url, MOBIUS_AGENT_MODEL: 'fake-model' } });
  await expect(shell().getByRole('textbox', { name: 'Message Mobius' })).toBeEnabled({ timeout: 15_000 });
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('PDF');
  await shell().keyboard.press('Enter');
  await shell().getByRole('button', { name: 'Lease', exact: true }).click();
  await expect(status()).toContainText('Page 1 of 3', { timeout: 15_000 });
  await expect(app().locator('.page[data-page-number="1"] .textLayer')).toContainText('Lease agreement page 1');
}

test('a PDF opens on its pages, finds words, and a filled-in field and a text note are kept in the file', async () => {
  await start();
  await shot('pdf-read.png');

  // Find: Ctrl+F, the words, and where they are.
  await app().locator('.pdf-scroll').click({ position: { x: 5, y: 5 } });
  await shell().keyboard.press('Control+f');
  await shell().getByRole('textbox', { name: 'Find in this PDF' }).fill('rent');
  await shell().keyboard.press('Enter');
  await expect(app().locator('.pdf-found')).toHaveText('1 of 1');
  await shell().keyboard.press('Escape');

  // The form's field is filled in on page 3 and kept in the PDF.
  const field = app().locator('.page[data-page-number="3"] .annotationLayer input');
  await field.scrollIntoViewIfNeeded();
  await field.fill('Ana Ribeiro');
  await field.press('Tab');
  await expect(status().locator('.pdf-saved')).toHaveText('Kept', { timeout: 10_000 });
  await expect.poll(async () => (await kept()).getForm().getTextField('tenant').getText()).toBe('Ana Ribeiro');

  // Text: a click on the page, words typed, and it is a FreeText annotation in the file.
  await shell().getByRole('group', { name: 'Mark up' }).getByRole('button', { name: 'Text' }).click();
  const page1 = app().locator('.page[data-page-number="1"]');
  await page1.scrollIntoViewIfNeeded();
  await page1.click({ position: { x: 200, y: 300 } });
  await shell().keyboard.type('Checked by Ana');
  await shell().keyboard.press('Escape');
  await shell().getByRole('group', { name: 'Mark up' }).getByRole('button', { name: 'Select' }).click();
  await expect.poll(async () => {
    const annots = (await kept()).getPage(0).node.Annots();
    if (!annots) return [];
    return Array.from({ length: annots.size() }, (_, i) => String((annots.lookup(i) as unknown as { get(n: PDFName): unknown }).get(PDFName.of('Subtype'))));
  }, { timeout: 10_000 }).toContain('/FreeText');
  await shot('pdf-marked.png');
});

test('pages are turned, taken out and put back with Undo, and a signature is drawn where it is clicked', async () => {
  await start();
  await shell().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Pages' }).click();
  const grid = app().getByRole('listbox', { name: 'Pages' });
  await expect(grid.getByRole('option')).toHaveCount(3);
  await grid.getByRole('option', { name: 'Page 3' }).click();
  await shell().getByRole('group', { name: 'Pages' }).getByRole('button', { name: 'Rotate right' }).click();
  await expect.poll(async () => (await kept()).getPage(2).getRotation().angle).toBe(90);
  await grid.getByRole('option', { name: 'Page 1' }).click();
  await shell().getByRole('group', { name: 'Pages' }).getByRole('button', { name: 'Delete pages' }).click();
  await expect(grid.getByRole('option')).toHaveCount(2);
  await expect.poll(async () => (await kept()).getPageCount()).toBe(2);
  await shot('pdf-pages.png');
  await shell().getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(grid.getByRole('option')).toHaveCount(3);
  await expect.poll(async () => (await kept()).getPageCount()).toBe(3);
  // The form survived having its pages moved about.
  expect((await kept()).getForm().getFields().map((f) => f.getName())).toEqual(['tenant']);

  // Sign: typed once, then a click on the page puts it there.
  await shell().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Read' }).click();
  await expect(app().locator('.page[data-page-number="1"] .textLayer')).toContainText('Lease agreement page 1');
  await shell().getByRole('group', { name: 'Mark up' }).getByRole('button', { name: 'Sign…' }).click();
  const dialog = shell().getByRole('dialog', { name: 'Your signature' });
  await dialog.getByRole('radio', { name: 'Type' }).click();
  await dialog.getByRole('textbox', { name: 'Type your name' }).fill('Ana Ribeiro');
  await dialog.getByRole('button', { name: 'Use this signature' }).click();
  await expect(status()).toContainText('Click where the signature goes.');
  const size = fs.statSync(leaseFile()).size;
  await app().locator('.page[data-page-number="1"]').click({ position: { x: 300, y: 500 } });
  await expect(status()).toContainText('Signed on page 1.');
  await expect.poll(() => fs.statSync(leaseFile()).size).toBeGreaterThan(size);
  const xobjects = (await kept()).getPage(0).node.Resources()?.lookup(PDFName.of('XObject'));
  expect(xobjects).toBeTruthy();
  await shot('pdf-signed.png');
});

test('a PDF brought in from the computer opens, and a page from it goes into another', async () => {
  await start();
  const other = await PDFDocument.create();
  other.addPage([300, 300]).drawText('Appendix', { x: 20, y: 250, size: 18 });
  const file = path.join(userData, 'Appendix.pdf');
  fs.writeFileSync(file, await other.save());
  await shell().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Pages' }).click();
  const grid = app().getByRole('listbox', { name: 'Pages' });
  await grid.getByRole('option', { name: 'Page 1' }).click();
  const chooser = shell().waitForEvent('filechooser');
  await shell().getByRole('button', { name: 'Put in pages from another PDF' }).click();
  await shell().getByRole('menuitem', { name: 'A PDF on this computer…' }).click();
  await (await chooser).setFiles(file);
  await expect(grid.getByRole('option')).toHaveCount(4);
  await expect.poll(async () => (await kept()).getPages().map((p) => Math.round(p.getWidth()))).toEqual([595, 300, 595, 595]);
});
