import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { fieldsOn, fieldsText, fillFields, type FormField, type RawText, type RawWidget } from './pdf-fill';

/** A small form: words with a field after each, a checkbox, a radio group and a dropdown. */
async function form(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  const f = doc.getForm();
  page.drawText('Full name', { x: 50, y: 700, size: 12, font });
  f.createTextField('name').addToPage(page, { x: 150, y: 694, width: 200, height: 20 });
  page.drawText('Postcode', { x: 50, y: 660, size: 12, font });
  const post = f.createTextField('postcode');
  post.setMaxLength(8);
  post.addToPage(page, { x: 150, y: 654, width: 100, height: 20 });
  page.drawText('Has pets', { x: 50, y: 620, size: 12, font });
  f.createCheckBox('pets').addToPage(page, { x: 150, y: 616, width: 16, height: 16 });
  page.drawText('Pay by', { x: 50, y: 580, size: 12, font });
  const pay = f.createRadioGroup('pay');
  pay.addOptionToPage('Card', page, { x: 150, y: 576, width: 16, height: 16 });
  pay.addOptionToPage('Transfer', page, { x: 200, y: 576, width: 16, height: 16 });
  page.drawText('Rooms', { x: 50, y: 540, size: 12, font });
  const rooms = f.createDropdown('rooms');
  rooms.addOptions(['1', '2', '3']);
  rooms.addToPage(page, { x: 150, y: 534, width: 80, height: 20 });
  return doc.save();
}
async function fields(bytes: Uint8Array): Promise<FormField[]> {
  const task = getDocument({ data: bytes.slice(), useWorkerFetch: false });
  const doc = await task.promise;
  const page = await doc.getPage(1);
  const got = fieldsOn(1, (await page.getAnnotations()) as RawWidget[], (await page.getTextContent()).items as RawText[]);
  await task.destroy();
  return got;
}

describe('Mobius fills in a PDF form', () => {
  it('reads each field with the words beside it', async () => {
    const got = await fields(await form());
    expect(got.map((f) => [f.name, f.kind, f.label, f.choices ?? null])).toEqual([
      ['name', 'text', 'Full name', null],
      ['postcode', 'text', 'Postcode', null],
      ['pets', 'check', 'Has pets', null],
      ['pay', 'radio', 'Pay by', ['Card', 'Transfer']],
      ['rooms', 'choice', 'Rooms', ['1', '2', '3']],
    ]);
    expect(fieldsText(got)).toContain('- "pay" on page 1, beside "Pay by": one of: "Card", "Transfer"');
  });
  it('puts the answers in, leaving out what does not fit, and they read back', async () => {
    const out = await fillFields(await form(), { name: 'Ana Ribeiro', postcode: 'TOO LONG POSTCODE', pets: true, pay: 'transfer', rooms: '4', ghost: 'x' });
    expect(out.filled).toEqual(['name', 'pets', 'pay']);
    expect(out.skipped.map((s) => s.name)).toEqual(['postcode', 'rooms', 'ghost']);
    const back = await fields(out.bytes);
    expect(back.map((f) => [f.name, f.value])).toEqual([['name', 'Ana Ribeiro'], ['postcode', ''], ['pets', true], ['pay', 'Transfer'], ['rooms', '']]);
  });
});
