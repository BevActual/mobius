/**
 * Where a paper's own PDF says what a citation is for (docs/guide/citations-that-show-the-passage.md): the sentence the
 * citation stands in, held against every sentence of the PDF by the words they share, the rare ones counting most. It is
 * the closest passage, for the person to read, and not a judgement that the paper says so. Only words standing in
 * quotation marks can be found letter for letter. No AI model.
 */

/** A line of a page: its words, and where it stands (points, from the page's top left). */
export interface PageLine { page: number; text: string; x: number; y: number; w: number; h: number }
export interface Passage {
  page: number;
  /** The lines marked, and those around them that are shown with them. */
  marked: PageLine[];
  around: PageLine[];
  /** Words quoted in the document stand there letter for letter. */
  quoted: boolean;
}

const HOLE = '\uFFFC';
const ENDS = /[.!?…]["”’)\]]*(?=\s+[\p{Lu}\p{N}"“(\uFFFC]|\s*$)/gu;
const SHORT = /\b(?:al|e\.g|i\.e|cf|vs|fig|figs|eq|eqs|ref|refs|dr|mr|mrs|prof|no|vol|pp?|ca|approx|\p{Lu})\.$/iu;
/** Text in sentences, with where each starts. */
function sentences(text: string): { at: number; text: string }[] {
  const out: { at: number; text: string }[] = [];
  let from = 0;
  for (const m of text.matchAll(ENDS)) {
    const end = m.index + m[0].length;
    if (m[0] === '.' && SHORT.test(text.slice(from, end))) continue;
    out.push({ at: from, text: text.slice(from, end) });
    from = end;
  }
  if (text.slice(from).trim()) out.push({ at: from, text: text.slice(from) });
  return out;
}

/** The sentence a citation is for: the one it stands in, or the one before when it stands after the full stop. `at` is its place in `text`, where each citation is one character. */
export function citedSentence(text: string, at: number): string {
  const all = sentences(text), i = Math.max(0, all.findLastIndex((s) => s.at <= at));
  const words = (s: string | undefined) => (s ?? '').replaceAll(HOLE, ' ').replace(/\s+/g, ' ').trim();
  const mine = all[i], before = mine ? text.slice(mine.at, at) : '';
  // "…on its length. [@nelson] The next one": it is for what came before.
  if (i > 0 && !/[\p{L}\p{N}]/u.test(before)) return words(all[i - 1]!.text);
  return words(mine?.text);
}
export { HOLE as CITE_HOLE };

const EVERYDAY = new Set('a about above after again against all also although among an and any are as at be because been before being below between both but by can could did do does during each either et al few for from further had has have having he her here his how however i if in into is it its itself just may more most much must no nor not of off on one only or other our out over own per same she should since so some such than that the their them then there therefore these they this those through thus to too under until up upon us use used using very was we were what when where which while who whom why will with within without would you your show shows shown found find study paper'.split(' '));
const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[‐‑–—−]/g, '-').replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
/** A word without its ending, so that lengths meet length and measured meets measure. */
const stem = (w: string) => (/\d/.test(w) || w.length < 5 ? w.replace(/(?<=\p{L}{3})s$/u, '') : w.replace(/(?:ational|ations?|ingly|edly|ments?|ness|ing|ies|ied|ed|es|ly|al|s|e|y)$/u, '').slice(0, 12));
const wordsOf = (s: string) => (plain(s).match(/\p{L}[\p{L}'-]*\p{L}|\d+(?:[.,]\d+)*/gu) ?? []).flatMap((w) => w.split('-')).filter((w) => w.length > 1 && !EVERYDAY.has(w)).map(stem);

/** The words in quotation marks, long enough to be a quotation and not a name. */
const quotesIn = (claim: string) => [...claim.matchAll(/["“]([^"“”]+)["”]/g)].map((m) => m[1]!.trim()).filter((q) => q.split(/\s+/).length >= 4);
const letters = (s: string) => plain(s).replace(/[^\p{L}\p{N}]+/gu, '');

/** A run of the PDF's words with the line each letter stands in: a word cut at a line's end is whole again. */
interface Run { text: string; line: number[] }
function runOf(lines: readonly PageLine[], from: number, to: number): Run {
  let text = '';
  const line: number[] = [];
  for (let i = from; i < to; i++) {
    const cut = /\p{Ll}-$/u.test(text) && /^\p{Ll}/u.test(lines[i]!.text);
    if (cut) { text = text.slice(0, -1); line.pop(); } else if (text) { text += ' '; line.push(i); }
    text += lines[i]!.text;
    while (line.length < text.length) line.push(i);
  }
  return { text, line };
}

/** Where the reference list starts: everything after it names papers and says nothing. */
function bodyEnd(lines: readonly PageLine[]): number {
  const at = lines.findLastIndex((l) => /^\W*(?:\d+\.?\s*)?(?:references|bibliography|works cited|literature cited)\W*$/i.test(l.text.trim()));
  return at > lines.length * 0.3 ? at : lines.length;
}

const AROUND = 3;
/** The passage closest to a claim, or null when nothing is close. `pages`: the pages the citation gives, looked at first. */
export function closestPassage(claim: string, all: readonly PageLine[], pages: readonly number[] = []): Passage | null {
  const lines = all.slice(0, bodyEnd(all));
  if (!lines.length) return null;
  const whole = runOf(lines, 0, lines.length);
  const from = (a: number, b: number, quoted: boolean): Passage => {
    const page = lines[a]!.page, on = (i: number) => lines[i]?.page === page;
    let last = b;
    // A passage that runs over to the next page is shown as far as this one goes.
    while (!on(last)) last--;
    // Around it, only the lines of its own column.
    const near = (l: PageLine) => l.x < lines[a]!.x + Math.max(lines[a]!.w, 60) && l.x + l.w > lines[a]!.x;
    const around = lines.slice(Math.max(0, a - AROUND), last + 1 + AROUND).filter((l) => l.page === page && near(l));
    return { page, marked: lines.slice(a, last + 1), around, quoted };
  };
  const packed: number[] = [];
  let thin = '';
  [...whole.text].forEach((c, i) => { const l = letters(c); for (const x of l) { thin += x; packed.push(i); } });
  for (const q of quotesIn(claim)) {
    const want = letters(q), at = want ? thin.indexOf(want) : -1;
    if (at >= 0) return from(whole.line[packed[at]!]!, whole.line[packed[at + want.length - 1]!]!, true);
  }
  const wanted = [...new Set(wordsOf(claim))];
  if (wanted.length < 3) return null;
  const said = sentences(whole.text).map((s) => ({ ...s, words: new Set(wordsOf(s.text)) }));
  const has = new Map<string, number>();
  for (const s of said) for (const w of s.words) has.set(w, (has.get(w) ?? 0) + 1);
  const worth = (w: string) => Math.log(1 + said.length / (has.get(w) ?? 0.5)) * (/\d/.test(w) ? 1.5 : 1);
  const most = wanted.reduce((n, w) => n + worth(w), 0);
  let best: { score: number; a: number; b: number } | null = null;
  for (let i = 0; i < said.length; i++) for (const n of [1, 2]) {
    const last = said[i + n - 1];
    if (!last) continue;
    const words = n === 1 ? said[i]!.words : new Set([...said[i]!.words, ...last.words]);
    const both = wanted.filter((w) => words.has(w));
    if (both.length < 3) continue;
    const shared = both.reduce((k, w) => k + worth(w), 0) / most;
    // Two sentences have to say clearly more than one of them does.
    const page = lines[whole.line[Math.min(said[i]!.at + 1, whole.line.length - 1)]!]!.page;
    const score = shared - (n - 1) * 0.12 - Math.max(0, words.size - 40) * 0.004 + (pages.includes(page) ? 0.15 : 0);
    if (shared >= 0.4 && (!best || score > best.score)) {
      const start = said[i]!.at + (/\S/.exec(said[i]!.text)?.index ?? 0), end = last.at + last.text.trimEnd().length - 1;
      best = { score, a: whole.line[start]!, b: whole.line[end]! };
    }
  }
  return best && best.b - best.a < 16 ? from(best.a, best.b, false) : null;
}

/** The pages of the PDF a citation's place could mean: "p. 3", "pp. 112-114", counted from the paper's own first page when it has one. */
export function pagesCited(rest: string, first: string | undefined): number[] {
  const m = /^pp?\.\s*(\d+)(?:\s*[-–]\s*(\d+))?/i.exec(rest);
  if (!m) return [];
  const a = Number(m[1]), b = Math.min(Number(m[2] ?? m[1]), a + 20), start = Number(/^\d+/.exec(first ?? '')?.[0] ?? 1);
  const by = a >= start ? start - 1 : 0;
  return Array.from({ length: Math.max(1, b - a + 1) }, (_, i) => a - by + i);
}
