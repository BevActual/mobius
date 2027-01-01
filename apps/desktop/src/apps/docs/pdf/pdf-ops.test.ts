import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { arrange, extractPages, insertPdf, movePages, removePages, rotatePages, stampPicture } from './pdf-ops';

/** A PDF whose pages are told apart by their width: page i is 100 + i points wide. A text field sits on the last. */
async function sample(pages = 3, field = true): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([100 + i, 200]);
  if (field) doc.getForm().createTextField('name').addToPage(doc.getPage(pages - 1), { x: 10, y: 10, width: 80, height: 20 });
  return doc.save();
}
const widths = async (bytes: Uint8Array) => (await PDFDocument.load(bytes)).getPages().map((p) => p.getWidth());
// A 1×1 PNG.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

describe('changing the pages of a PDF', () => {
  it('reorders pages, keeping the form field with its page', async () => {
    const out = await arrange(await sample(), [2, 0, 1]);
    expect(await widths(out)).toEqual([102, 100, 101]);
    const form = (await PDFDocument.load(out)).getForm();
    expect(form.getFields().map((f) => f.getName())).toEqual(['name']);
  });
  it('moves chosen pages together before another', () => {
    expect(movePages(5, [3, 1], 0)).toEqual([1, 3, 0, 2, 4]);
    expect(movePages(5, [0], 5)).toEqual([1, 2, 3, 4, 0]);
    expect(movePages(5, [2], 2)).toEqual([0, 1, 2, 3, 4]);
  });
  it('takes pages out, the form field with its page, but never the last one', async () => {
    const out = await removePages(await sample(), 3, new Set([2]));
    expect(await widths(out)).toEqual([100, 101]);
    expect((await PDFDocument.load(out)).getForm().getFields()).toHaveLength(0);
    await expect(removePages(await sample(), 3, new Set([0, 1, 2]))).rejects.toThrow(/at least one page/);
  });
  it('turns pages on top of the turn they had', async () => {
    const once = await rotatePages(await sample(), new Set([1]), 90);
    const twice = await rotatePages(once, new Set([1]), -90 - 90 as -90);
    const doc = await PDFDocument.load(twice);
    expect(doc.getPages().map((p) => p.getRotation().angle)).toEqual([0, 270, 0]);
  });
  it('extracts pages into a new PDF, in page order', async () => {
    expect(await widths(await extractPages(await sample(), [2, 0]))).toEqual([100, 102]);
  });
  it('puts another PDF’s pages in where asked', async () => {
    const other = await sample(2, false);
    expect(await widths(await insertPdf(await sample(), other, 1))).toEqual([100, 100, 101, 101, 102]);
    expect(await widths(await insertPdf(await sample(), other, 99))).toEqual([100, 101, 102, 100, 101]);
  });
  it('draws a signature picture on a page', async () => {
    const before = await sample();
    const out = await stampPicture(before, 0, PNG, { x: 10, y: 20, width: 50 });
    expect(out.length).toBeGreaterThan(before.length);
    expect(await widths(out)).toEqual([100, 101, 102]);
  });
});
