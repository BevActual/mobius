import { useEffect, useMemo, useState } from 'react';
import { isNotesFailure, type Paper, type PaperHeld } from '@mobius/shared';
import { closestPassage, type PageLine, type Passage } from './doc-passage';
import './cite-passage.css';

/** The longest paper read for its passage, in pages. */
const PAGES = 120;
/** How wide the passage is drawn on the card, in points of the page's own. */
const WIDTH = 368;

type Pdf = typeof import('pdfjs-dist');
type Doc = Awaited<ReturnType<Pdf['getDocument']>['promise']>;

/** Opens a PDF of the workspace, for as long as `use` takes. */
async function withPdf<T>(file: string, use: (doc: Doc) => Promise<T>): Promise<T | null> {
  const got = await window.mobius.files?.peek?.(file);
  if (got?.kind !== 'pdf') return null;
  const [{ getDocument, GlobalWorkerOptions }, { default: worker }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  GlobalWorkerOptions.workerSrc = worker;
  const task = getDocument({ data: Uint8Array.from(atob(got.src.slice(got.src.indexOf(',') + 1)), (c) => c.charCodeAt(0)), enableXfa: false });
  task.onPassword = () => { void task.destroy(); };
  try { return await use(await task.promise); } finally { await task.destroy(); }
}

/** A PDF's lines, in the order it was set in: a column after the one before it. */
async function linesOf(doc: Doc): Promise<PageLine[]> {
  const out: PageLine[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, PAGES); n++) {
    const page = await doc.getPage(n), view = page.getViewport({ scale: 1 });
    let line: PageLine | null = null;
    for (const item of (await page.getTextContent()).items) {
      if (!('str' in item) || !item.str) continue;
      const [x, base] = view.convertToViewportPoint(item.transform[4], item.transform[5]) as [number, number];
      const h = item.height || Math.abs(item.transform[3]) || 10, y = base - h;
      // On the same line and just after what is there: a wide gap is the next column.
      if (line && Math.abs(line.y + line.h - base) < Math.max(h, line.h) * 0.6 && x > line.x - 1 && x - (line.x + line.w) < h * 2.5) {
        const gap = x - (line.x + line.w);
        line.text += `${gap > h * 0.15 && !/\s$/.test(line.text) && !/^\s/.test(item.str) ? ' ' : ''}${item.str}`;
        line.w = Math.max(line.w, x + item.width - line.x);
        const top = Math.min(line.y, y);
        line.h = Math.max(line.y + line.h, base) - top;
        line.y = top;
      } else if (item.str.trim()) { line = { page: n, text: item.str, x, y, w: item.width, h }; out.push(line); }
    }
  }
  return out.map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }));
}

/** The part of its page a passage stands in, with the passage marked. */
async function drawn(doc: Doc, p: Passage): Promise<string> {
  const page = await doc.getPage(p.page), all = [...p.around, ...p.marked];
  const left = Math.max(0, Math.min(...all.map((l) => l.x)) - 10), right = Math.max(...all.map((l) => l.x + l.w)) + 10;
  const top = Math.max(0, Math.min(...all.map((l) => l.y)) - 8), bottom = Math.max(...all.map((l) => l.y + l.h)) + 8;
  const scale = Math.min(4, (WIDTH * 2) / (right - left));
  const viewport = page.getViewport({ scale, offsetX: -left * scale, offsetY: -top * scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round((right - left) * scale);
  canvas.height = Math.round((bottom - top) * scale);
  await page.render({ canvas, viewport }).promise;
  const pen = canvas.getContext('2d')!;
  pen.globalCompositeOperation = 'multiply';
  pen.fillStyle = '#ffe28a';
  for (const l of p.marked) pen.fillRect((l.x - left - 2) * scale, (l.y - top - 1) * scale, (l.w + 4) * scale, (l.h * 1.25 + 1) * scale);
  return canvas.toDataURL('image/webp', 0.9);
}

/** What was read of a PDF, for as long as the window is open: another citation of the same paper is quick. */
const read = new Map<string, PageLine[]>();

type Found = { state: 'looking' } | { state: 'none' } | { state: 'unread' } | { state: 'found'; passage: Passage; picture: string };

async function find(file: string, claim: string, pages: readonly number[]): Promise<Found> {
  return (await withPdf<Found>(file, async (doc) => {
    const lines = read.get(file) ?? await linesOf(doc);
    read.set(file, lines);
    // A scan is pictures of pages: there are no words to look in.
    if (!lines.length) return { state: 'unread' };
    const passage = closestPassage(claim, lines, pages);
    return passage ? { state: 'found', passage, picture: await drawn(doc, passage) } : { state: 'none' };
  })) ?? { state: 'unread' };
}

const HELD: Record<PaperHeld['state'], (p: PaperHeld) => string> = {
  right: () => 'Real paper',
  none: () => 'Nothing is registered under its DOI',
  other: (p) => `Its DOI belongs to “${p.is ?? 'another paper'}”`,
  withdrawn: () => 'This paper was withdrawn',
  doubted: () => 'The journal has published its concerns about this paper',
  unfound: () => 'Crossref has no paper by this name. Many older books aren’t there',
  unknown: () => 'There was no answer just now',
};
const tick = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10.500l3.5 3.500 7.5-8" /></svg>;

/** On a citation's card: where the paper's own PDF comes closest to the sentence it is cited for, and whether it is a real paper. */
export function CitePassage({ paper, claim, pages, onPage }: { paper: Paper; claim: string; pages: readonly number[]; /** The page the passage is on, to open the paper there. */ onPage: (page: number | undefined) => void }) {
  const file = paper.custom?.file?.toLowerCase().endsWith('.pdf') ? paper.custom.file : null;
  const [found, setFound] = useState<Found>({ state: 'looking' });
  const [held, setHeld] = useState<PaperHeld | 'asking' | null>(null);
  const at = pages.join();
  const wanted = useMemo(() => (at ? at.split(',').map(Number) : []), [at]);
  useEffect(() => {
    if (!file) return undefined;
    let live = true;
    setFound({ state: 'looking' });
    void find(file, claim, wanted).catch((): Found => ({ state: 'unread' })).then((f) => { if (live) { setFound(f); onPage(f.state === 'found' ? f.passage.page : undefined); } });
    return () => { live = false; };
  }, [file, claim, wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  const where = paper.DOI ? 'doi.org' : 'Crossref';
  const real = held && held !== 'asking' ? held.state === 'right' : held === null && paper.custom?.found === true;
  const look = async () => {
    setHeld('asking');
    const got = await window.mobius.papers!.check([paper.id!]).catch(() => null);
    setHeld((got && !isNotesFailure(got) && got.papers[0]) || { id: paper.id!, title: '', state: 'unknown' });
  };
  const line = (text: string, good = false) => <p className="cite-says" data-good={good || undefined}>{good && tick}<span>{text}</span></p>;
  return (
    <div className="cite-passage">
      {file && found.state === 'found' && <img src={found.picture} alt={`Page ${found.passage.page}: ${found.passage.marked.map((l) => l.text).join(' ')}`} />}
      <div role="status">
        {file && (found.state === 'found' ? line(found.passage.quoted ? `Your PDF says this word for word, on page ${found.passage.page}` : `The closest passage in your PDF, on page ${found.passage.page}`, found.passage.quoted)
          : line(found.state === 'looking' ? 'Looking in your PDF…' : found.state === 'none' ? 'No passage in your PDF is close to this sentence. It may say it in other words' : 'Your PDF has no words that can be read'))}
        {real ? line(`Real paper, found at ${where}`, true) : held === 'asking' ? line('Looking it up…') : held ? line(HELD[held.state](held)) : null}
      </div>
      {!real && held !== 'asking' && (held === null || held.state === 'unknown') && paper.id && <button type="button" className="cite-look" onClick={() => void look()}>Check it’s a real paper</button>}
    </div>
  );
}
