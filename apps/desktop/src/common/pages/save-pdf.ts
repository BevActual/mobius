/**
 * Save to PDFs: what Print would put on paper (the app's print styles, its print-only layout), kept as a new PDF in
 * the PDF app's Saved folder and opened there, with no print dialog. Where the window cannot make a PDF itself (a
 * system without it, the web build), the system's print dialog opens instead, whose printers include Save as PDF.
 */

import { emailFile } from '../between/email-file';

/** Asks the main window to open a PDF in the PDF app: `detail` is `{ path, title }`, the path inside `pdf/`. */
export const OPEN_PDF_EVENT = 'mobius:open-pdf';

const NO_PDF = 'A PDF can’t be made here. Print it to one, and attach that.';

export interface OpenPdf { path: string; title: string; /** The page to open it at. */ page?: number }

let landing: { path: string; page: number } | null = null;
/** Opens a PDF of the PDF app (its path inside `pdf/`), at a page when one is given. */
export function openPdf(what: OpenPdf): void {
  landing = what.page ? { path: what.path, page: what.page } : null;
  window.dispatchEvent(new CustomEvent<OpenPdf>(OPEN_PDF_EVENT, { detail: what }));
}
/** The page this PDF was asked to open at, once. */
export function takeLanding(path: string): number | null {
  if (landing?.path !== path) return null;
  const { page } = landing;
  landing = null;
  return page;
}

/** The name a saved PDF gets: the item's own title, without what the file system cannot hold. */
export function pdfName(title: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = title.replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return clean || 'Untitled';
}

/**
 * Keep the window's page as a PDF named after `title` and open it in the PDF app. Resolves once it is done, so a
 * print-only layout shown for it can go away; `say` tells the person when it did not work. With `email` it goes on a new
 * message instead of opening.
 */
export async function saveToPdfs(title: string, say?: (notice: string) => void, email = false): Promise<void> {
  const make = window.mobius.pdf?.fromWindow;
  if (!make) { if (email) say?.(NO_PDF); else window.print(); return; }
  const name = pdfName(title);
  const got = await make(name).catch(() => null);
  if (got?.ok) {
    if (email) { emailFile({ file: `pdf/${got.path}`, title: name }); return; }
    window.dispatchEvent(new CustomEvent<OpenPdf>(OPEN_PDF_EVENT, { detail: { path: got.path, title: got.path.split('/').pop()!.replace(/\.pdf$/i, '') } }));
    return;
  }
  if (!got || /not available/i.test(got.message)) { if (email) say?.(NO_PDF); else window.print(); return; }
  say?.(got.message);
}
