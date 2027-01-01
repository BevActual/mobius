import { MAX_CONTEXT_ITEM_CHARS, type ContextItem, type FloatHere } from '@mobius/shared';
import { plainAnswer } from '../mobius/AskHere';
import { pictureFromFile } from '../common/media/picture';

/** Something dropped on the floating Mobius that goes with what is asked: words from a file, or a picture. */
export type Thing = { kind: 'words'; item: ContextItem; note?: string } | { kind: 'picture'; name: string; picture: string };

/** Bigger ones are left to Files, which copies them without reading them here. */
const MOST_BYTES = 40_000_000;
const MOST_TEXT = 400_000;

const cut = (text: string): string => (text.length > MAX_CONTEXT_ITEM_CHARS ? `${text.slice(0, MAX_CONTEXT_ITEM_CHARS - 20)}\n… [cut]` : text);
const named = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, 120) || 'File';

/** A PDF's words, page by page, and how many pages it has. */
async function wordsOfPdf(file: File): Promise<{ text: string; pages: number }> {
  const [{ GlobalWorkerOptions, getDocument }, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  GlobalWorkerOptions.workerSrc = worker.default;
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false });
  try {
    const pdf = await task.promise;
    let text = '';
    for (let i = 1; i <= pdf.numPages && text.length < MAX_CONTEXT_ITEM_CHARS; i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      text += `${i > 1 ? '\n' : ''}--- Page ${i} ---\n${content.items.map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : '') : '')).join('')}`;
    }
    return { text, pages: pdf.numPages };
  } finally { void task.destroy(); }
}

/** What a dropped file gives Mobius to read, or why it can't be read here. */
export async function thingFrom(file: File): Promise<Thing | { problem: string }> {
  const name = named(file.name);
  if (file.size > MOST_BYTES) return { problem: `“${name}” is too big to read here. Put it in Files in Mobius.` };
  if (file.type.startsWith('image/')) {
    const picture = await pictureFromFile(file);
    return picture ? { kind: 'picture', name, picture } : { problem: `“${name}” could not be opened as a picture.` };
  }
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdf = await wordsOfPdf(file).catch(() => null);
    if (!pdf) return { problem: `“${name}” could not be read.` };
    if (!pdf.text.replace(/--- Page \d+ ---/g, '').trim()) return { problem: `“${name}” has no words to read: its pages are pictures.` };
    return { kind: 'words', item: { kind: 'file', title: name, source: name, text: cut(pdf.text) }, note: pdf.pages === 1 ? '1 page' : `${pdf.pages} pages` };
  }
  const text = file.size > MOST_TEXT ? null : await file.text().catch(() => null);
  if (text === null || text.includes('\0') || text.includes('\uFFFD')) return { problem: `“${name}” can’t be read here: pictures, PDFs and text files can. Put it in Files in Mobius.` };
  if (!text.trim()) return { problem: `“${name}” is empty.` };
  return { kind: 'words', item: { kind: 'file', title: name, source: name, text: cut(text.replace(/^\uFEFF/, '')) } };
}

/** The words selected in the program the field was opened over, as something that goes with the question. */
export function selectedItem(here: FloatHere | null): ContextItem | null {
  const text = here?.selected.trim();
  if (!here || !text) return null;
  return { kind: 'page', title: `Selected in ${named(here.app)}`.slice(0, 120), source: here.title.slice(0, 500), text: cut(text) };
}

/**
 * What Insert puts in: an answer's draft when it gives one (the one part it quotes or fences off), else all of it, as
 * plain words.
 */
export function wordsToInsert(answer: string): string {
  const fenced = [...answer.matchAll(/^```[^\n]*\n([\s\S]*?)\n?^```/gm)].map((m) => m[1]!);
  if (fenced.length === 1) return fenced[0]!.trim();
  const quoted = answer.match(/(?:^>.*(?:\n|$))+/gm) ?? [];
  if (fenced.length === 0 && quoted.length === 1) return plainAnswer(quoted[0]!.replace(/^> ?/gm, ''));
  return plainAnswer(answer);
}
