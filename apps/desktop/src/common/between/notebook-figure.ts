import { isNotesFailure } from '@mobius/shared';
import { pictureFile } from './handing';

/**
 * A figure a notebook's code drew, remembered by the document it was put in (doc-picture.ts keeps `from …` in the
 * picture's comment): the notebook, the cell, which of its figures, and a print of how it was drawn. When the notebook
 * draws it differently, the document offers the new one. A workbook's chart is kept the same way (sheet-chart.ts): its
 * sheet, what tells the chart apart there, and a print of its numbers. Charts Mobius draws from a notebook's table are
 * not among these yet.
 */
export interface FigureFrom { path: string; cell: string; n: number; print: string }

const part = (s: string) => encodeURIComponent(s).replace(/--/g, '-%2D').replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export const figureText = (f: FigureFrom): string => `${f.path.split('/').map(part).join('/')} ${part(f.cell)} ${f.n} ${f.print}`;
export function readFigure(text: string | undefined): FigureFrom | null {
  const [path, cell, n, print] = (text ?? '').split(' ');
  try {
    return (path?.startsWith('notebooks/') || path?.startsWith('sheets/')) && cell !== undefined && /^\d+$/.test(n ?? '') && print ? { path: decodeURIComponent(path), cell: decodeURIComponent(cell), n: Number(n), print } : null;
  } catch { return null; }
}

/** A short print of a picture: the same picture has the same one. */
export function printOf(png: string): string {
  let a = 0x811c9dc5, b = 0x1000193;
  for (let i = 0; i < png.length; i += 1) { const c = png.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b) + i; }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

interface Drawn { id?: unknown; outputs?: { data?: { 'image/png'?: unknown } }[] }
/** The figures a notebook's file has, by cell. */
function figuresIn(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const book = JSON.parse(text) as { cells?: Drawn[] };
  for (const c of book.cells ?? []) {
    const pngs = (c.outputs ?? []).flatMap((o) => { const p = o.data?.['image/png']; return typeof p === 'string' ? [p.replace(/\s/g, '')] : Array.isArray(p) ? [p.join('').replace(/\s/g, '')] : []; });
    if (typeof c.id === 'string' && pngs.length) out.set(c.id, pngs);
  }
  return out;
}

/** What the notebook has in a figure's place now: `same`, another drawing, or nothing. */
export async function figureNow(from: FigureFrom, read: (path: string) => Promise<string | null> = readNotebook): Promise<{ same: true } | { png: string; print: string } | null> {
  const text = await read(from.path.slice('notebooks/'.length));
  if (text === null) return null;
  let png: string | undefined;
  try { png = figuresIn(text).get(from.cell)?.[from.n]; } catch { return null; }
  if (!png) return null;
  const print = printOf(png);
  return print === from.print ? { same: true } : { png, print };
}
async function readNotebook(path: string): Promise<string | null> {
  const got = await window.mobius.notebooks?.read(path).catch(() => null);
  return got && !isNotesFailure(got) ? got.content : null;
}

/** Whether it is a workbook's chart, and not a notebook's figure. */
export const isChart = (from: FigureFrom): boolean => from.path.startsWith('sheets/');
export const figureName = (from: FigureFrom): string => {
  const [, book = '', ...rest] = from.path.replace(/\.(ipynb|csv)$/, '').split('/'), last = rest.at(-1) ?? book;
  return isChart(from) && last !== book ? `${book}, ${last}` : last;
};
export const figureFile = (png: string, title: string): Promise<File> => pictureFile(`data:image/png;base64,${png}`, title);
