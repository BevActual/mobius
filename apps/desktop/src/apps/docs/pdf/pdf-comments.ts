/**
 * PDF comments (docs/design/pdf-app.md, round 2): sticky notes, their replies and the Done state, written as the
 * standard PDF Text annotations any reader shows (a reply is a Text annotation /IRT its parent, a state is one with
 * /StateModel Review), with pdf-lib (MIT). The marks list reads every annotation pdf.js finds and puts the replies
 * under what they answer.
 */
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFString } from 'pdf-lib';

const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { ignoreEncryption: false, updateMetadata: false });
const out = (doc: PDFDocument) => doc.save({ useObjectStreams: true });

/** What a mark is, in words. */
export type MarkKind = 'note' | 'highlight' | 'drawing' | 'text' | 'shape' | 'stamp' | 'other';

/** One annotation as the marks list shows it. `id` is pdf.js's ("12R"), `reply` the id it answers. */
export interface Mark {
  id: string;
  page: number;
  kind: MarkKind;
  text: string;
  author: string;
  date: string | null;
  rect: [number, number, number, number];
  reply: string | null;
  /** A Review state ("Completed", "None", ...) when the annotation is one. */
  state: string | null;
}

/** A mark with what answers it. */
export interface Thread {
  mark: Mark;
  replies: Mark[];
  done: boolean;
}

/** The fields of a pdf.js annotation that matter here. */
export interface RawAnnotation {
  id?: string;
  subtype?: string;
  contentsObj?: { str?: string };
  titleObj?: { str?: string };
  modificationDate?: string | null;
  creationDate?: string | null;
  rect?: number[];
  inReplyTo?: string | null;
  state?: unknown;
  stateModel?: unknown;
}

const KINDS: Record<string, MarkKind> = {
  Text: 'note', Highlight: 'highlight', Underline: 'highlight', StrikeOut: 'highlight', Squiggly: 'highlight',
  Ink: 'drawing', FreeText: 'text', Square: 'shape', Circle: 'shape', Line: 'shape', Polygon: 'shape', PolyLine: 'shape', Stamp: 'stamp',
};
/** Not marks a person made: links, form fields, the pop-ups that belong to another mark. */
const NOT_MARKS = new Set(['Link', 'Widget', 'Popup']);

export const KIND_WORDS: Record<MarkKind, string> = {
  note: 'Comment', highlight: 'Highlight', drawing: 'Drawing', text: 'Text', shape: 'Shape', stamp: 'Stamp', other: 'Mark',
};

const nameOf = (v: unknown): string | null =>
  typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as { name?: unknown }).name === 'string' ? (v as { name: string }).name : null;

/** The marks on one page (from 1), from pdf.js's `page.getAnnotations({ intent: 'any' })`. */
export function marksOn(page: number, raw: readonly RawAnnotation[]): Mark[] {
  const marks: Mark[] = [];
  for (const a of raw) {
    if (!a.id || !a.subtype || NOT_MARKS.has(a.subtype)) continue;
    const r = a.rect ?? [0, 0, 0, 0];
    marks.push({
      id: a.id, page, kind: KINDS[a.subtype] ?? 'other',
      text: a.contentsObj?.str?.trim() ?? '', author: a.titleObj?.str?.trim() ?? '',
      date: pdfDate(a.modificationDate ?? a.creationDate ?? null),
      rect: [r[0] ?? 0, r[1] ?? 0, r[2] ?? 0, r[3] ?? 0],
      reply: a.inReplyTo ?? null,
      state: nameOf(a.stateModel) === 'Review' ? nameOf(a.state) : null,
    });
  }
  return marks;
}

/**
 * Marks in reading order (page, then top to bottom, then left to right), each with its replies oldest first. A Review
 * state is not shown as a reply: the latest one says whether the thread is done.
 */
export function threadsOf(marks: readonly Mark[]): Thread[] {
  const byId = new Map(marks.map((m) => [m.id, m]));
  // A reply to a reply belongs to the first mark up the chain.
  const rootOf = (m: Mark): Mark => {
    let at = m;
    for (let hops = 0; at.reply && hops < 50; hops++) {
      const up = byId.get(at.reply);
      if (!up) break;
      at = up;
    }
    return at;
  };
  const threads = new Map<string, Thread>();
  const roots = marks.filter((m) => !m.reply || !byId.has(m.reply));
  for (const m of roots) threads.set(m.id, { mark: m, replies: [], done: false });
  const states = new Map<string, Mark[]>();
  for (const m of marks) {
    if (threads.has(m.id)) continue;
    const root = rootOf(m);
    const t = threads.get(root.id);
    if (!t) continue;
    if (m.state !== null) states.set(root.id, [...(states.get(root.id) ?? []), m]);
    else t.replies.push(m);
  }
  const when = (m: Mark) => m.date ?? '';
  for (const t of threads.values()) {
    t.replies.sort((a, b) => when(a).localeCompare(when(b)));
    const latest = [...(states.get(t.mark.id) ?? [])].sort((a, b) => when(a).localeCompare(when(b))).pop();
    t.done = latest?.state === 'Completed' || latest?.state === 'Accepted';
  }
  return [...threads.values()].sort((a, b) => a.mark.page - b.mark.page || b.mark.rect[3] - a.mark.rect[3] || a.mark.rect[0] - b.mark.rect[0]);
}

/** A PDF date ("D:20261210071200Z", "D:20261210071200+01'00'") as an ISO time, or null. */
export function pdfDate(s: string | null): string | null {
  if (!s) return null;
  const m = /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Zz]|[+-]\d{2}'?\d{2}'?)?/.exec(s);
  if (!m) return null;
  const [, y, mo = '01', d = '01', h = '00', mi = '00', se = '00', zone] = m;
  let tz = 'Z';
  if (zone && zone !== 'Z' && zone !== 'z') tz = `${zone.slice(0, 3)}:${zone.replace(/'/g, '').slice(3, 5) || '00'}`;
  const t = new Date(`${y}-${mo}-${d}T${h}:${mi}:${se}${tz}`);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
}

const refOf = (id: string): PDFRef => {
  const m = /^(\d+)R(\d*)$/.exec(id);
  if (!m) throw new Error('That mark is not in this PDF.');
  return PDFRef.of(Number(m[1]), m[2] ? Number(m[2]) : 0);
};
const text = (s: string) => PDFHexString.fromText(s);
/** The size of a comment's icon on the page, in points. */
const ICON = 20;
// Print, no zoom, no rotate: the icon stays the same size, as readers draw notes.
const NOTE_FLAGS = 4 | 8 | 16;
// Hidden as well: a state is never drawn.
const STATE_FLAGS = NOTE_FLAGS | 2;

/**
 * The note's own picture, a yellow speech bubble, so every reader draws the same icon (pdf.js would otherwise look
 * for a picture file of its own).
 */
function bubble(doc: PDFDocument): PDFRef {
  const ops = [
    '0.55 0.42 0.05 RG 0.8 w 1 0.82 0.2 rg',
    '2.5 7 m 2.5 17 l 17.5 17 l 17.5 7 l 9.5 7 l 5.5 3 l 6 7 l h B',
    '0.55 0.42 0.05 rg 5.5 13 m 14.5 13 l 14.5 12 l 5.5 12 l h f 5.5 10 m 12 10 l 12 9 l 5.5 9 l h f',
  ].join('\n');
  return doc.context.register(doc.context.stream(ops, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, ICON, ICON] } as never));
}

function addAnnotation(doc: PDFDocument, page: number, fields: Record<string, unknown>): PDFRef {
  const target = doc.getPage(page);
  const ref = doc.context.register(doc.context.obj({ Type: 'Annot', ...fields } as never));
  target.node.addAnnot(ref);
  return ref;
}
function pageOf(doc: PDFDocument, ref: PDFRef): number {
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const annots = pages[i]!.node.Annots();
    if (annots && annots.asArray().some((a) => a instanceof PDFRef && a.objectNumber === ref.objectNumber && a.generationNumber === ref.generationNumber)) return i;
  }
  throw new Error('That mark is not in this PDF any more.');
}
const common = (author: string, now: Date) => ({
  ...(author.trim() ? { T: text(author.trim()) } : {}), M: PDFString.fromDate(now), CreationDate: PDFString.fromDate(now),
});

/** A comment (sticky note) on page `page` (from 0) at `x`, `y` in PDF points (its icon's top left corner). */
export async function addComment(bytes: Uint8Array, page: number, at: { x: number; y: number }, words: string, author: string, now = new Date()): Promise<Uint8Array> {
  if (!words.trim()) throw new Error('Write the comment first.');
  const doc = await load(bytes);
  addAnnotation(doc, page, {
    Subtype: 'Text', Rect: [at.x, at.y - ICON, at.x + ICON, at.y], Contents: text(words.trim()), Name: 'Comment', AP: { N: bubble(doc) },
    C: [1, 0.82, 0.2], F: NOTE_FLAGS, Open: false, ...common(author, now),
  });
  return out(doc);
}

/** A reply to mark `id`: a Text annotation in the same place that answers it. */
export async function replyTo(bytes: Uint8Array, id: string, words: string, author: string, now = new Date()): Promise<Uint8Array> {
  if (!words.trim()) throw new Error('Write the reply first.');
  const doc = await load(bytes);
  const parent = refOf(id);
  const page = pageOf(doc, parent);
  addAnnotation(doc, page, {
    Subtype: 'Text', Rect: rectOf(doc, parent), Contents: text(words.trim()), Name: 'Comment', IRT: parent, RT: 'R', AP: { N: bubble(doc) },
    C: [1, 0.82, 0.2], F: NOTE_FLAGS, Open: false, ...common(author, now),
  });
  return out(doc);
}

/** Marks mark `id` done (Completed) or open again (None), as a Review state any reader lists. */
export async function setDone(bytes: Uint8Array, id: string, done: boolean, author: string, now = new Date()): Promise<Uint8Array> {
  const doc = await load(bytes);
  const parent = refOf(id);
  const page = pageOf(doc, parent);
  addAnnotation(doc, page, {
    Subtype: 'Text', Rect: rectOf(doc, parent), Contents: text(done ? 'Done' : 'Open again'), IRT: parent, RT: 'R',
    StateModel: 'Review', State: done ? 'Completed' : 'None', F: STATE_FLAGS, ...common(author, now),
  });
  return out(doc);
}

/** Mark `id` taken off its page, with every reply and state that answers it and their pop-ups. */
export async function removeMark(bytes: Uint8Array, id: string): Promise<Uint8Array> {
  const doc = await load(bytes);
  const gone = new Set([String(refOf(id))]);
  // Replies of replies too: go round until nothing new answers what is going.
  for (let grew = true; grew;) {
    grew = false;
    for (const page of doc.getPages()) {
      for (const a of page.node.Annots()?.asArray() ?? []) {
        if (!(a instanceof PDFRef) || gone.has(String(a))) continue;
        const dict = doc.context.lookup(a);
        if (!(dict instanceof PDFDict)) continue;
        const up = dict.get(PDFName.of('IRT')) ?? dict.get(PDFName.of('Parent'));
        if (up instanceof PDFRef && gone.has(String(up))) { gone.add(String(a)); grew = true; }
      }
    }
  }
  let found = false;
  for (const page of doc.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    const keep = annots.asArray().filter((a) => !(a instanceof PDFRef && gone.has(String(a))));
    if (keep.length === annots.size()) continue;
    found = true;
    page.node.set(PDFName.of('Annots'), doc.context.obj(keep) as PDFArray);
  }
  if (!found) throw new Error('That mark is not in this PDF any more.');
  for (const s of gone) { const m = /^(\d+) (\d+) R$/.exec(s); if (m) doc.context.delete(PDFRef.of(Number(m[1]), Number(m[2]))); }
  return out(doc);
}

function rectOf(doc: PDFDocument, ref: PDFRef): number[] {
  const dict = doc.context.lookup(ref);
  const rect = dict instanceof PDFDict ? dict.lookup(PDFName.of('Rect')) : undefined;
  if (rect instanceof PDFArray) {
    const nums = rect.asArray().map((n) => Number(String(n)));
    if (nums.length === 4 && nums.every(Number.isFinite)) return nums;
  }
  return [0, 0, ICON, ICON];
}

/** "Today 09:12", "Yesterday", "3 Dec", "3 Dec 2025": when a mark was last changed, short. */
export function whenWords(iso: string | null, now = new Date()): string {
  if (!iso) return '';
  const t = new Date(iso);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(t)) / 86_400_000);
  if (days === 0) return `Today ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  if (days === 1) return 'Yesterday';
  const md = t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return t.getFullYear() === now.getFullYear() ? md : `${md} ${t.getFullYear()}`;
}
