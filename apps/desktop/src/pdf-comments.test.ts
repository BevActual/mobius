import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { addComment, marksOn, pdfDate, removeMark, replyTo, setDone, threadsOf, whenWords, type Mark, type RawAnnotation } from './pdf-comments';

async function blank(pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([400, 600]);
  return doc.save();
}
/** Every mark as pdf.js reads it, as the window does. */
async function marks(bytes: Uint8Array): Promise<Mark[]> {
  const task = getDocument({ data: bytes.slice(), useWorkerFetch: false });
  const doc = await task.promise;
  const all: Mark[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    all.push(...marksOn(n, (await page.getAnnotations({ intent: 'any' })) as RawAnnotation[]));
  }
  await task.destroy();
  return all;
}

describe('PDF comments', () => {
  it('adds a comment, a reply and Done, read back as one thread', async () => {
    const t0 = new Date('2026-12-10T09:00:00Z');
    let pdf = await addComment(await blank(), 1, { x: 50, y: 500 }, 'Check this figure', 'Ana', t0);
    const [note] = await marks(pdf);
    expect(note).toMatchObject({ page: 2, kind: 'note', text: 'Check this figure', author: 'Ana', reply: null, date: '2026-12-10T09:00:00.000Z' });
    pdf = await replyTo(pdf, note!.id, 'Fixed', 'Ben', new Date('2026-12-10T10:00:00Z'));
    pdf = await setDone(pdf, note!.id, true, 'Ben', new Date('2026-12-10T10:01:00Z'));
    let threads = threadsOf(await marks(pdf));
    expect(threads).toHaveLength(1);
    expect(threads[0]!.replies.map((r) => [r.author, r.text])).toEqual([['Ben', 'Fixed']]);
    expect(threads[0]!.done).toBe(true);
    pdf = await setDone(pdf, note!.id, false, 'Ana', new Date('2026-12-10T11:00:00Z'));
    threads = threadsOf(await marks(pdf));
    expect(threads[0]!.done).toBe(false);
  });
  it('removes a comment with its replies and states', async () => {
    let pdf = await addComment(await blank(1), 0, { x: 10, y: 590 }, 'One', '');
    pdf = await addComment(pdf, 0, { x: 10, y: 300 }, 'Two', '');
    const [one] = threadsOf(await marks(pdf));
    pdf = await replyTo(pdf, one!.mark.id, 'Reply', '');
    const [reply] = (await marks(pdf)).filter((m) => m.reply);
    pdf = await replyTo(pdf, reply!.id, 'Reply to the reply', '');
    pdf = await setDone(pdf, one!.mark.id, true, '');
    expect(await marks(pdf)).toHaveLength(5);
    pdf = await removeMark(pdf, one!.mark.id);
    const left = await marks(pdf);
    expect(left.map((m) => m.text)).toEqual(['Two']);
    await expect(removeMark(pdf, one!.mark.id)).rejects.toThrow(/not in this PDF/);
  });
  it('refuses an empty comment', async () => {
    await expect(addComment(await blank(1), 0, { x: 0, y: 0 }, '  ', 'Ana')).rejects.toThrow(/Write/);
  });
  it('orders threads by page, then top to bottom, and leaves out links and fields', () => {
    const raw = (id: string, subtype: string, top: number, extra: Partial<RawAnnotation> = {}): RawAnnotation => ({ id, subtype, rect: [10, top - 10, 30, top], ...extra });
    const marks = [
      ...marksOn(2, [raw('1R', 'Highlight', 500)]),
      ...marksOn(1, [raw('2R', 'Ink', 100), raw('3R', 'FreeText', 700), raw('4R', 'Link', 650), raw('5R', 'Widget', 640), raw('6R', 'Popup', 630, { inReplyTo: '3R' })]),
    ];
    expect(threadsOf(marks).map((t) => [t.mark.id, t.mark.kind])).toEqual([['3R', 'text'], ['2R', 'drawing'], ['1R', 'highlight']]);
  });
  it('reads PDF dates and says them short', () => {
    expect(pdfDate("D:20261210071200+01'00'")).toBe('2026-12-10T06:12:00.000Z');
    expect(pdfDate('D:2026')).toBe('2026-01-01T00:00:00.000Z');
    expect(pdfDate('nonsense')).toBeNull();
    const now = new Date(2026, 11, 10, 12, 0);
    expect(whenWords(new Date(2026, 11, 10, 9, 5).toISOString(), now)).toBe('Today 09:05');
    expect(whenWords(new Date(2026, 11, 9, 9, 5).toISOString(), now)).toBe('Yesterday');
    expect(whenWords(new Date(2025, 2, 3).toISOString(), now)).toBe('3 Mar 2025');
  });
});
