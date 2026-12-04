/**
 * Photo's Print (Lightroom's Print module, kept small): photos laid out on pages of a chosen paper, one to a page
 * (the whole photo, or filling the page) or many on a contact sheet with their names, then printed through the
 * system's print dialog, which also saves a PDF. Sizes are in inches; the pages are drawn at PRINT_DPI.
 */

export interface Paper { id: string; name: string; w: number; h: number }

export const PAPERS: readonly Paper[] = [
  { id: 'letter', name: 'Letter (8.5 × 11 in)', w: 8.5, h: 11 },
  { id: 'a4', name: 'A4 (210 × 297 mm)', w: 210 / 25.4, h: 297 / 25.4 },
  { id: 'a3', name: 'A3 (297 × 420 mm)', w: 297 / 25.4, h: 420 / 25.4 },
  { id: '4x6', name: '4 × 6 in', w: 4, h: 6 },
  { id: '5x7', name: '5 × 7 in', w: 5, h: 7 },
  { id: '8x10', name: '8 × 10 in', w: 8, h: 10 },
];

export type PrintLayout = 'one' | 'sheet';
export type PrintFit = 'fit' | 'fill';

export interface PrintSettings {
  paper: string;
  layout: PrintLayout;
  /** One to a page: the whole photo, or the page filled (cropped to it). */
  fit: PrintFit;
  /** Contact sheet: photos across. */
  columns: number;
  /** Inches of white round the page's edge. */
  margin: number;
  /** Each photo's name under it. */
  names: boolean;
}

export const PRINT_DEFAULTS: PrintSettings = { paper: 'letter', layout: 'one', fit: 'fit', columns: 4, margin: 0.5, names: false };
export const MARGINS: readonly { value: number; label: string }[] = [
  { value: 0, label: 'No margin' },
  { value: 0.25, label: 'Small margin' },
  { value: 0.5, label: 'Medium margin' },
  { value: 1, label: 'Large margin' },
];
export const MIN_COLUMNS = 2;
export const MAX_COLUMNS = 8;
/** Dots per inch the pages are drawn at: sharp on paper, and a page of Letter stays under 2.2 million pixels. */
export const PRINT_DPI = 150;
/** The most photos printed at once. */
export const MAX_PRINT = 400;
/** Inches under a photo for its name. */
const NAME_ROOM = 0.22;
/** Inches between photos on a contact sheet. */
const GAP = 0.12;

export function readPrintSettings(raw: unknown): PrintSettings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<PrintSettings>;
  return {
    paper: PAPERS.some((p) => p.id === o.paper) ? o.paper! : PRINT_DEFAULTS.paper,
    layout: o.layout === 'sheet' ? 'sheet' : 'one',
    fit: o.fit === 'fill' ? 'fill' : 'fit',
    columns: Number.isFinite(o.columns) ? Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, Math.round(o.columns!))) : PRINT_DEFAULTS.columns,
    margin: MARGINS.some((m) => m.value === o.margin) ? o.margin! : PRINT_DEFAULTS.margin,
    names: o.names === true,
  };
}

export const paperOf = (id: string): Paper => PAPERS.find((p) => p.id === id) ?? PAPERS[0]!;

/** A box on a page, in inches from its top left. */
export interface Box { x: number; y: number; w: number; h: number }

/** A photo placed on a page: where its cell is, the part of the photo shown (fractions of it) and where that goes. */
export interface OnPage { index: number; at: Box; crop: Box; name?: Box }

export interface PrintPage { w: number; h: number; photos: OnPage[] }

/** `w` × `h` (any units) fitted inside `box`, centred. */
function fitIn(w: number, h: number, box: Box): Box {
  const s = Math.min(box.w / w, box.h / h);
  const fw = w * s, fh = h * s;
  return { x: box.x + (box.w - fw) / 2, y: box.y + (box.h - fh) / 2, w: fw, h: fh };
}

/** The middle part of a `w` × `h` photo with the shape of `box`, as fractions of the photo. */
function coverCrop(w: number, h: number, box: Box): Box {
  const want = box.w / box.h, has = w / h;
  if (has > want) { const cw = want / has; return { x: (1 - cw) / 2, y: 0, w: cw, h: 1 }; }
  const ch = has / want;
  return { x: 0, y: (1 - ch) / 2, w: 1, h: ch };
}

const WHOLE: Box = { x: 0, y: 0, w: 1, h: 1 };

/**
 * The pages for photos of the given sizes (pixels). One to a page turns each page to the photo's shape (portrait or
 * landscape); a contact sheet stays upright, its photos fitted in equal cells, row after row.
 */
export function printPages(sizes: readonly { w: number; h: number }[], s: PrintSettings): PrintPage[] {
  const paper = paperOf(s.paper);
  const m = Math.min(s.margin, Math.min(paper.w, paper.h) / 4);
  if (s.layout === 'one') {
    return sizes.map((size, index) => {
      const wide = size.w > size.h;
      const pw = wide ? Math.max(paper.w, paper.h) : Math.min(paper.w, paper.h);
      const ph = wide ? Math.min(paper.w, paper.h) : Math.max(paper.w, paper.h);
      const room: Box = { x: m, y: m, w: pw - 2 * m, h: ph - 2 * m - (s.names ? NAME_ROOM : 0) };
      const at = s.fit === 'fill' ? room : fitIn(size.w, size.h, room);
      const crop = s.fit === 'fill' ? coverCrop(size.w, size.h, room) : WHOLE;
      return { w: pw, h: ph, photos: [{ index, at, crop, ...(s.names ? { name: { x: m, y: at.y + at.h, w: pw - 2 * m, h: NAME_ROOM } } : {}) }] };
    });
  }
  const pw = Math.min(paper.w, paper.h), ph = Math.max(paper.w, paper.h);
  const cols = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, s.columns));
  const cell = (pw - 2 * m - GAP * (cols - 1)) / cols;
  const cellH = cell + (s.names ? NAME_ROOM : 0);
  const rows = Math.max(1, Math.floor((ph - 2 * m + GAP) / (cellH + GAP)));
  const per = rows * cols;
  const pages: PrintPage[] = [];
  sizes.forEach((size, index) => {
    const k = index % per;
    if (k === 0) pages.push({ w: pw, h: ph, photos: [] });
    const col = k % cols, row = Math.floor(k / cols);
    const box: Box = { x: m + col * (cell + GAP), y: m + row * (cellH + GAP), w: cell, h: cell };
    pages[pages.length - 1]!.photos.push({ index, at: fitIn(size.w, size.h, box), crop: WHOLE, ...(s.names ? { name: { x: box.x, y: box.y + cell, w: cell, h: NAME_ROOM } } : {}) });
  });
  return pages;
}

/** Words for the sheet's foot: "3 pages on Letter". */
export function pagesWords(pages: number, paper: string): string {
  return `${pages === 1 ? '1 page' : `${pages} pages`} on ${paperOf(paper).name.replace(/ \(.*\)$/, '')}`;
}
