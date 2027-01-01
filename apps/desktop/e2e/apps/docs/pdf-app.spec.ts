import { expect, test, type Locator } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, PDFHexString, PDFName, PDFNull, StandardFonts, type PDFRef } from 'pdf-lib';
import { launch, removeTestData, runTool, standInForPrint, startFixture, type Fixture, type Launched } from '../../harness';
import { callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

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

async function start(replies: ModelReply[] = []): Promise<void> {
  model = await startModel(replies);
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
  await app().locator('.pdf-scroll').click({ position: { x: 14, y: 5 } });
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
  await runTool(shell(), 'Text');
  const page1 = app().locator('.page[data-page-number="1"]');
  await page1.scrollIntoViewIfNeeded();
  await page1.click({ position: { x: 200, y: 300 } });
  await shell().keyboard.type('Checked by Ana');
  await shell().keyboard.press('Escape');
  // Pressed again, the tool is put away.
  await runTool(shell(), 'Text');
  await expect.poll(async () => {
    const annots = (await kept()).getPage(0).node.Annots();
    if (!annots) return [];
    return Array.from({ length: annots.size() }, (_, i) => String((annots.lookup(i) as unknown as { get(n: PDFName): unknown }).get(PDFName.of('Subtype'))));
  }, { timeout: 10_000 }).toContain('/FreeText');
  await shot('pdf-marked.png');
});

/** The lease with its own contents: Parties (page 1), Terms (page 2) with Rent under it, and Signatures (page 3). */
async function leaseWithContents(): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await lease());
  const ctx = doc.context;
  const pages = doc.getPages().map((p) => p.ref);
  const root = ctx.nextRef();
  const make = (title: string, page: number, parent: PDFRef) => ({ ref: ctx.nextRef(), title, page, parent });
  const parties = make('Parties', 0, root), terms = make('Terms', 1, root), rent = make('Rent', 1, terms.ref), sign = make('Signatures', 2, root);
  const put = (it: ReturnType<typeof make>, extra: Record<string, unknown>) => ctx.assign(it.ref, ctx.obj({ Title: PDFHexString.fromText(it.title), Parent: it.parent, Dest: [pages[it.page]!, 'XYZ', PDFNull, PDFNull, PDFNull], ...extra } as never));
  put(parties, { Next: terms.ref });
  put(terms, { Prev: parties.ref, Next: sign.ref, First: rent.ref, Last: rent.ref, Count: 1 });
  put(rent, {});
  put(sign, { Prev: terms.ref });
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: parties.ref, Last: sign.ref, Count: 4 }));
  doc.catalog.set(PDFName.of('Outlines'), root);
  return doc.save();
}

test('Contents lists the PDF’s own outline, goes to a part when chosen, and marks the part being read', async () => {
  fs.writeFileSync(leaseFile(), await leaseWithContents());
  await start();
  await shell().getByRole('button', { name: 'Contents', exact: true }).click();
  const contents = app().getByRole('navigation', { name: 'Contents' });
  await expect(contents.getByRole('button')).toHaveText(['Parties1', 'Terms2', 'Rent2', 'Signatures3']);
  await expect(contents.getByRole('button', { name: /^Parties/ })).toHaveAttribute('aria-current', 'location');
  await contents.getByRole('button', { name: /^Signatures/ }).click();
  await expect(status()).toContainText('Page 3 of 3');
  await expect(contents.getByRole('button', { name: /^Signatures/ })).toHaveAttribute('aria-current', 'location');
  await shot('pdf-contents.png');
  await contents.getByRole('button', { name: /^Rent/ }).click();
  await expect(status()).toContainText('Page 2 of 3');
  await expect(contents.getByRole('button', { name: /^Rent/ })).toHaveAttribute('aria-current', 'location');
  // On the Desk its card says so, with that page for its picture.
  await shell().keyboard.press('Alt+Home');
  const lease = shell().getByRole('region', { name: 'Carry on' }).locator('.dk-thing').filter({ hasText: 'Lease' });
  await expect(lease.locator('.dk-stop')).toHaveText('Page 2 of 3');
  await expect(lease.locator('img[src^="data:image"]')).toBeVisible();
  await shot('pdf-stop.png');
  // Opened again, it is on the page it was left on.
  await shell().reload();
  await shell().keyboard.press('Control+k');
  await shell().getByRole('combobox', { name: 'Find apps, pages and commands' }).fill('Lease');
  await shell().getByRole('option', { name: /^Lease/ }).first().click();
  await expect(status()).toContainText('Page 2 of 3', { timeout: 15_000 });
});

test('a PDF with no outline says Contents has nothing to list', async () => {
  await start();
  await shell().getByRole('button', { name: 'Contents', exact: true }).click();
  await expect(app().getByRole('navigation', { name: 'Contents' })).toContainText('This PDF has no contents list.');
});

test('a comment is put on a page, answered, marked done and deleted, all kept in the file as PDF notes', async () => {
  await start();
  const textNotes = async () => {
    const doc = await kept();
    const out: { contents: string; irt: boolean; state: string | null }[] = [];
    for (const page of doc.getPages()) {
      const annots = page.node.Annots();
      for (let i = 0; i < (annots?.size() ?? 0); i++) {
        const a = annots!.lookup(i) as unknown as { get(n: PDFName): unknown; lookup(n: PDFName): { decodeText?(): string } | undefined };
        if (String(a.get(PDFName.of('Subtype'))) !== '/Text') continue;
        const state = a.get(PDFName.of('State'));
        out.push({ contents: a.lookup(PDFName.of('Contents'))?.decodeText?.() ?? '', irt: a.get(PDFName.of('IRT')) !== undefined, state: state ? String(state) : null });
      }
    }
    return out;
  };
  await runTool(shell(), 'Comments and marks');
  const list = app().getByRole('complementary', { name: 'Comments and marks' });
  await expect(list).toContainText('No comments or marks yet');
  await list.getByRole('textbox', { name: 'Your name' }).fill('Ana');

  // Comment: a click on page 2, words, Enter.
  await runTool(shell(), 'Comment');
  await expect(status()).toContainText('Click where the comment goes.');
  const page2 = app().locator('.page[data-page-number="2"]');
  await page2.scrollIntoViewIfNeeded();
  await page2.click({ position: { x: 420, y: 120 } });
  const box = shell().getByRole('dialog', { name: 'New comment' });
  await box.getByRole('textbox', { name: 'Comment' }).fill('Is the first day a working day?');
  await shell().keyboard.press('Enter');
  await expect(status()).toContainText('Comment added on page 2.');
  const item = list.getByRole('listitem', { name: 'Comment: Is the first day a working day?' });
  await expect(item).toContainText('Ana');
  await expect(list.getByRole('region', { name: 'Page 2' })).toBeVisible();
  await expect.poll(textNotes).toEqual([{ contents: 'Is the first day a working day?', irt: false, state: null }]);

  // Reply and Done.
  await item.getByRole('button', { name: 'Reply' }).click();
  await item.getByRole('textbox', { name: 'Reply' }).fill('Yes, or the next one');
  await item.getByRole('button', { name: 'Reply' }).click();
  await expect(item.locator('.pdf-replies')).toContainText('Yes, or the next one');
  await item.getByRole('button', { name: 'Mark done' }).click();
  await expect(item.getByRole('button', { name: 'Done ✓' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await textNotes()).map((n) => [n.irt, n.state])).toEqual([[false, null], [true, null], [true, '/Completed']]);
  await list.getByRole('radio', { name: /^Open/ }).click();
  await expect(list).toContainText('Every comment is done.');
  await list.getByRole('radio', { name: /^All/ }).click();
  await shot('pdf-comments.png');

  // Delete takes the replies too; Undo brings them back.
  await list.getByRole('listitem', { name: /^Comment/ }).getByRole('button', { name: 'Delete comment' }).click();
  await expect(list).toContainText('No comments or marks yet');
  await expect.poll(textNotes).toEqual([]);
  await shell().getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect(list.getByRole('listitem', { name: /^Comment/ })).toBeVisible();
  await expect.poll(async () => (await textNotes()).length).toBe(3);
});

test('Mobius fills in the form: its answers show dashed, Discard takes them out and Keep keeps them in the file', async () => {
  const fill = callsTool('pdf-fill', { path: 'pdf/Papers/Lease.pdf', values: { tenant: 'Ana Ribeiro' } });
  await start([fill, says(['I filled in the tenant.']), fill, says(['Filled in again.'])]);
  const fillIn = shell().getByRole('button', { name: 'Fill in with Mobius' });
  await fillIn.click();
  await expect(shell().getByRole('group', { name: 'Approval needed: pdf.fill' })).toContainText('fill in the form “Lease”');
  await shell().getByRole('button', { name: 'Allow once' }).click();
  // What Mobius was given: the fields, with what each is.
  const asked = JSON.stringify(model!.requests[0]!.messages);
  expect(asked).toContain('\\"tenant\\" on page 3');
  const bar = app().locator('.pdf-fill-bar');
  await expect(bar).toContainText('Mobius filled in 1 field');
  await app().locator('.page[data-page-number="3"]').scrollIntoViewIfNeeded();
  const field = app().locator('.page[data-page-number="3"] .annotationLayer input[name="tenant"]');
  await expect(field).toHaveValue('Ana Ribeiro');
  await expect(field).toHaveAttribute('data-mobius-fill', '');
  await expect.poll(async () => (await kept()).getForm().getTextField('tenant').getText()).toBe('Ana Ribeiro');
  await shot('pdf-fill.png');
  await bar.getByRole('button', { name: 'Discard' }).click();
  await expect(bar).toHaveCount(0);
  await expect.poll(async () => (await kept()).getForm().getTextField('tenant').getText() ?? '').toBe('');

  await fillIn.click();
  await shell().getByRole('button', { name: 'Allow once' }).click();
  await expect(bar).toContainText('Mobius filled in 1 field');
  await bar.getByRole('button', { name: 'Keep' }).click();
  await expect(bar).toHaveCount(0);
  await expect(app().locator('.page[data-page-number="3"] .annotationLayer input[name="tenant"]')).not.toHaveAttribute('data-mobius-fill');
  expect((await kept()).getForm().getTextField('tenant').getText()).toBe('Ana Ribeiro');
});

test('pages are turned, taken out and put back with Undo, and a signature is drawn where it is clicked', async () => {
  await start();
  await shell().getByRole('radiogroup', { name: 'Show' }).getByRole('radio', { name: 'Pages' }).click();
  const grid = app().getByRole('listbox', { name: 'Pages' });
  await expect(grid.getByRole('option')).toHaveCount(3);
  await grid.getByRole('option', { name: 'Page 3' }).click();
  await runTool(shell(), 'Rotate right');
  await expect.poll(async () => (await kept()).getPage(2).getRotation().angle).toBe(90);
  await grid.getByRole('option', { name: 'Page 1' }).click();
  await runTool(shell(), 'Delete pages');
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
  await runTool(shell(), 'Sign…');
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
  await runTool(shell(), 'Pages from a PDF on this computer…');
  await (await chooser).setFiles(file);
  await expect(grid.getByRole('option')).toHaveCount(4);
  await expect.poll(async () => (await kept()).getPages().map((p) => Math.round(p.getWidth()))).toEqual([595, 300, 595, 595]);
});

test('Ctrl+P prints every page, one to a sheet its own size', async () => {
  await start();
  const pages = await shell().locator('.pdf-app .page').count();
  expect(pages).toBeGreaterThan(0);
  const prints = await standInForPrint(shell());
  await shell().keyboard.press('Control+p');
  const sheet = shell().locator('iframe.print-doc');
  await expect(sheet).toHaveCount(1, { timeout: 20_000 });
  await expect(sheet.contentFrame().locator('img')).toHaveCount(pages);
  await expect.poll(() => sheet.contentFrame().locator('img').first().evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(1000);
  await expect.poll(prints).toBe(1);
});
