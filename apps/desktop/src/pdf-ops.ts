/**
 * PDF (docs/design/pdf-app.md): changes to a PDF's pages, each taking the file's bytes and giving new ones, with
 * pdf-lib (MIT). What is on a page (its text, pictures, fields and marks) goes with it untouched.
 */
import { PDFDocument, degrees } from 'pdf-lib';

const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false });
const out = (doc: PDFDocument) => doc.save({ useObjectStreams: true });

/** How many pages it has. */
export async function pageCount(bytes: Uint8Array): Promise<number> {
  return (await load(bytes)).getPageCount();
}

/**
 * The pages in a new order: `order` holds each page's index (from 0) as it was, where it now goes. Pages left out are
 * removed; a page named twice is there twice.
 */
export async function arrange(bytes: Uint8Array, order: readonly number[]): Promise<Uint8Array> {
  const doc = await load(bytes);
  const total = doc.getPageCount();
  if (order.length === 0) throw new Error('A PDF needs at least one page.');
  if (order.some((i) => !Number.isInteger(i) || i < 0 || i >= total)) throw new Error('That page is not in this PDF.');
  if (new Set(order).size !== order.length) throw new Error('A page can only be in one place.');
  // Same order and nothing left out: nothing to do.
  if (order.length === total && order.every((i, at) => i === at)) return bytes;
  // Moved within the same document, so links, fields and marks keep pointing at the same objects.
  const pages = doc.getPages();
  for (let i = total - 1; i >= 0; i--) doc.removePage(i);
  order.forEach((from, at) => doc.insertPage(at, pages[from]!));
  dropOrphanFields(doc);
  return out(doc);
}

/** The pages `pages` (indexes from 0) taken out. At least one page has to stay. */
export function removePages(bytes: Uint8Array, total: number, pages: ReadonlySet<number>): Promise<Uint8Array> {
  const keep = Array.from({ length: total }, (_, i) => i).filter((i) => !pages.has(i));
  if (keep.length === 0) return Promise.reject(new Error('A PDF needs at least one page: keep one.'));
  return arrange(bytes, keep);
}

/** `pages` (indexes from 0) moved together to before page `before` (an index into the PDF as it is; total = the end). */
export function movePages(total: number, pages: readonly number[], before: number): number[] {
  const moving = [...new Set(pages)].filter((i) => i >= 0 && i < total).sort((a, b) => a - b);
  const rest = Array.from({ length: total }, (_, i) => i).filter((i) => !moving.includes(i));
  const at = rest.filter((i) => i < before).length;
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

/** `pages` turned by `by` degrees (a quarter turn either way), on top of any turn they already had. */
export async function rotatePages(bytes: Uint8Array, pages: ReadonlySet<number>, by: 90 | -90 | 180): Promise<Uint8Array> {
  const doc = await load(bytes);
  doc.getPages().forEach((page, i) => {
    if (pages.has(i)) page.setRotation(degrees((((page.getRotation().angle + by) % 360) + 360) % 360));
  });
  return out(doc);
}

/** A new PDF of just `pages` (indexes from 0), in their order: Extract, or one half of a split. */
export async function extractPages(bytes: Uint8Array, pages: readonly number[]): Promise<Uint8Array> {
  const src = await load(bytes);
  const doc = await PDFDocument.create();
  copyInfo(src, doc);
  for (const page of await doc.copyPages(src, [...pages].sort((a, b) => a - b))) doc.addPage(page);
  return out(doc);
}

/** Another PDF's pages put in before page `before` (an index; the page count puts them at the end). */
export async function insertPdf(bytes: Uint8Array, other: Uint8Array, before: number): Promise<Uint8Array> {
  const doc = await load(bytes);
  const add = await load(other);
  const pages = await doc.copyPages(add, add.getPageIndices());
  const at = Math.max(0, Math.min(before, doc.getPageCount()));
  pages.forEach((page, i) => doc.insertPage(at + i, page));
  return out(doc);
}

/** A picture (PNG) drawn on page `page` with its lower left corner at `x`, `y` in PDF points, `width` wide: a signature. */
export async function stampPicture(bytes: Uint8Array, page: number, png: Uint8Array, at: { x: number; y: number; width: number }): Promise<Uint8Array> {
  const doc = await load(bytes);
  const target = doc.getPage(page);
  const picture = await doc.embedPng(png);
  const height = (picture.height / picture.width) * at.width;
  target.drawImage(picture, { x: at.x, y: at.y, width: at.width, height });
  return out(doc);
}

function copyInfo(from: PDFDocument, to: PDFDocument): void {
  const title = from.getTitle();
  if (title) to.setTitle(title);
  const author = from.getAuthor();
  if (author) to.setAuthor(author);
  to.setProducer('Mobius');
}

/** Form fields whose every box was on a page taken out go too, so the form lists only what is still there. */
function dropOrphanFields(doc: PDFDocument): void {
  const form = doc.getForm();
  const onPages = new Set<string>();
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) onPages.add(String(annots.get(i)));
  }
  for (const field of form.getFields()) {
    const widgets = field.acroField.getWidgets();
    const kept = widgets.some((w) => { const ref = doc.context.getObjectRef(w.dict); return ref !== undefined && onPages.has(String(ref)); });
    if (widgets.length > 0 && !kept) {
      form.acroForm.removeField(field.acroField);
    }
  }
}
