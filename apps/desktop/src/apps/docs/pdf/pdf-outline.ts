import type { PDFDocumentProxy } from 'pdfjs-dist';

/** One line of a PDF's own contents (its outline, or bookmarks): its title, how deep it sits, where it goes. */
export interface ContentsLine { title: string; depth: number; dest: unknown; page: number | null }

type RawItem = { title: string; dest: unknown; items?: RawItem[] };
const MAX_LINES = 500;

/** The outline as lines in reading order, each with its depth; at most 500, as a long book's index can be big. */
export function flatOutline(items: readonly RawItem[] | null | undefined, depth = 0, out: Omit<ContentsLine, 'page'>[] = []): Omit<ContentsLine, 'page'>[] {
  for (const it of items ?? []) {
    if (out.length >= MAX_LINES) break;
    out.push({ title: (it.title ?? '').replace(/\s+/g, ' ').trim() || 'Untitled', depth: Math.min(depth, 6), dest: it.dest });
    if (it.items?.length) flatOutline(it.items, depth + 1, out);
  }
  return out;
}

/** The line the reader is in: the last one that starts on or before the page showing. */
export function currentLine(lines: readonly ContentsLine[], page: number): number {
  let at = -1;
  let best = -1;
  lines.forEach((l, i) => { if (l.page !== null && l.page <= page && l.page >= best) { best = l.page; at = i; } });
  return at;
}

/** The PDF's contents with the page each line goes to (a line whose place can't be found keeps null). */
export async function readContents(doc: PDFDocumentProxy): Promise<ContentsLine[]> {
  const raw = (await doc.getOutline()) as RawItem[] | null;
  const lines = flatOutline(raw);
  return Promise.all(lines.map(async (l) => {
    try {
      const dest = typeof l.dest === 'string' ? await doc.getDestination(l.dest) : l.dest;
      const ref = Array.isArray(dest) ? dest[0] : null;
      const page = ref && typeof ref === 'object' ? (await doc.getPageIndex(ref as never)) + 1 : typeof ref === 'number' ? ref + 1 : null;
      return { ...l, page };
    } catch { return { ...l, page: null }; }
  }));
}
