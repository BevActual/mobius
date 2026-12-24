import { describe, expect, it } from 'vitest';
import { OPEN_PDF_EVENT, pdfName, saveToPdfs } from './save-pdf';

type Answer = { ok: true; path: string } | { ok: false; message: string };

/** A window whose shell answers Save to PDFs with `answer` (or has no such call), counting prints and opens. */
function fake(answer?: Answer) {
  const seen = { printed: 0, asked: [] as string[], opened: [] as unknown[] };
  const target = new EventTarget();
  (globalThis as unknown as { window: unknown }).window = {
    mobius: { pdf: answer ? { fromWindow: async (name: string) => { seen.asked.push(name); return answer; } } : {} },
    print: () => { seen.printed += 1; },
    dispatchEvent: (e: Event) => { seen.opened.push((e as CustomEvent).detail); return target.dispatchEvent(e); },
  };
  return seen;
}

describe('Save to PDFs', () => {
  it('keeps the page under its title and opens it in the PDF app', async () => {
    const seen = fake({ ok: true, path: 'Saved/Trip plan 2.pdf' });
    await saveToPdfs('Trip: plan?');
    expect(seen.asked).toEqual(['Trip plan']);
    expect(seen.opened).toEqual([{ path: 'Saved/Trip plan 2.pdf', title: 'Trip plan 2' }]);
    expect(seen.printed).toBe(0);
    expect(OPEN_PDF_EVENT).toBe('mobius:open-pdf');
  });

  it('opens the print dialog where the window cannot make a PDF', async () => {
    const none = fake();
    await saveToPdfs('Trip');
    expect(none.printed).toBe(1);
    const refused = fake({ ok: false, message: 'Saving as PDF is not available here.' });
    await saveToPdfs('Trip');
    expect(refused.printed).toBe(1);
  });

  it('says what went wrong otherwise', async () => {
    const seen = fake({ ok: false, message: 'that file is too big (200 MB at most)' });
    const said: string[] = [];
    await saveToPdfs('Trip', (n) => said.push(n));
    expect(said).toEqual(['that file is too big (200 MB at most)']);
    expect(seen.printed + seen.opened.length).toBe(0);
  });

  it('puts it on a new message for Email, and never prints instead', async () => {
    const seen = fake({ ok: true, path: 'Saved/Trip 2.pdf' });
    await saveToPdfs('Trip', undefined, true);
    expect(seen.opened).toEqual([{ file: 'pdf/Saved/Trip 2.pdf', title: 'Trip' }]);
    const none = fake();
    const said: string[] = [];
    await saveToPdfs('Trip', (n) => said.push(n), true);
    expect([none.printed, said.length]).toEqual([0, 1]);
  });

  it('names untitled pages', () => {
    expect(pdfName('  ')).toBe('Untitled');
    expect(pdfName('a/b\\c')).toBe('a b c');
  });
});
