import type { PaperSeen } from '@mobius/shared';

/**
 * What has been studied, and what hasn't (docs/guide/what-is-covered.md): papers about a subject, sorted into a grid by
 * the words in their titles and abstracts. The person, or Mobius for them, says which words stand for each row and
 * column; the sorting is plain matching that anyone can check. It is kept as a report in ordinary Markdown: the grid as
 * a table, the words looked for, and the papers with where each belongs. A report with the words and no grid is one
 * still to be looked up.
 */

/** A row or a column: its name, and the words that stand for it, any one of which will do. */
export interface Line { name: string; words: string[] }
export interface Plan { title: string; about: string[]; rows: Line[]; cols: Line[] }
export interface Placed { title: string; url: string; year: number | null; rows: number[]; cols: number[]; /** Found only in full texts, by looking wider. */ wide?: boolean }
export interface Survey extends Plan {
  /** The day it was looked up, `2026-12-31`. */
  on: string;
  /** Papers about it in all, how many were read, and how many of those had no abstract. */
  total: number;
  read: number;
  bare: number;
  /** How many papers each row and column share. */
  counts: number[][];
  papers: Placed[];
  /** Cells looked for in full texts too, and how many were there. */
  wider: { row: number; col: number; count: number }[];
}

export const MOST_LINES = 6;
/** Up to this many papers are read and sorted here; about more than that, each cell is asked for on its own. */
export const READ_ALL = 500;
const READ_SOME = 200;
/** Papers of one cell kept in the report when each cell was asked for. */
const OF_A_CELL = 5;

const tidy = (s: string) => s.replace(/["“”()[\]|×·]/g, ' ').replace(/\s+/g, ' ').trim();
const wordsIn = (s: string) => [...new Set(s.split(',').map(tidy).filter(Boolean))];
/** `With air resistance: drag, damping` as people write it, one to a line; a line of words alone is named by its first. */
export function linesOf(text: string): Line[] {
  return text.split('\n').flatMap((line) => {
    const at = line.indexOf(':'), name = tidy((at < 0 ? line.split(',')[0]! : line.slice(0, at)).replace(/^\s*[-*]\s+/, '').replace(/,/g, ' '));
    const words = wordsIn(at < 0 ? line.replace(/^\s*[-*]\s+/, '') : line.slice(at + 1));
    return name ? [{ name, words: words.length ? words : [name] }] : [];
  });
}
export const linesText = (lines: readonly Line[]) => lines.map((l) => (l.words.length === 1 && l.words[0] === l.name ? l.name : `${l.name}: ${l.words.join(', ')}`)).join('\n');
export const aboutOf = wordsIn;

/** What is wrong with a plan, in words, or null. */
export function wrongWith(plan: Plan): string | null {
  if (!plan.about.length) return 'Say what the papers are about.';
  for (const [lines, where] of [[plan.rows, 'down the side'], [plan.cols, 'across the top']] as const) {
    if (lines.length < 2) return `Give at least two lines ${where}.`;
    if (lines.length > MOST_LINES) return `Up to ${MOST_LINES} lines fit ${where}.`;
    if (new Set(lines.map((l) => l.name.toLowerCase())).size < lines.length) return `Two lines ${where} have the same name.`;
  }
  return null;
}

/** A search for all of these, each by any of its words. */
export function queryOf(...all: readonly (readonly string[])[]): string {
  const any = (words: readonly string[]) => { const each = words.map((w) => (/^[\p{L}\p{N}]+$/u.test(w) ? w.toLowerCase() : `"${w.toLowerCase()}"`)); return each.length > 1 ? `(${each.join(' OR ')})` : each[0]!; };
  return all.map(any).join(' AND ');
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** A word without its ending, so that damping, damped and damps are one. */
function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && /(?:ss|x|ch|sh|z)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) w = w.slice(0, -1);
  const cut = /^(.*[aeiouy].*?)(?:ing|ed)$/.exec(w)?.[1];
  if (cut && cut.length >= 3) w = /([^aeiouls])\1$/.test(cut) ? cut.slice(0, -1) : cut;
  return w.length > 3 && w.endsWith('e') ? w.slice(0, -1) : w;
}
/** Whether a text holds one of these words or phrases, whatever their endings. */
export function holds(text: string, words: readonly string[]): boolean {
  const has = ` ${plain(text).map(stem).join(' ')} `;
  return words.some((w) => { const looked = plain(w).map(stem).join(' '); return looked !== '' && has.includes(` ${looked} `); });
}

const place = (p: PaperSeen, plan: Plan): Placed => {
  const text = `${p.title}. ${p.text}`, of = (lines: readonly Line[]) => lines.flatMap((l, i) => (holds(text, l.words) ? [i] : []));
  return { title: p.title, url: p.url, year: p.year, rows: of(plan.rows), cols: of(plan.cols) };
};

export type Look = (query: string, most: number, wide?: boolean) => Promise<{ total: number; papers: PaperSeen[] } | { ok: false; message: string }>;

/** Looks the papers up and sorts them, or says why not. */
export async function survey(plan: Plan, on: string, look: Look, step?: (say: string) => void): Promise<Survey | { error: string }> {
  const first = await look(queryOf(plan.about), 100);
  if ('ok' in first) return { error: first.message };
  const whole = first.total <= READ_ALL;
  let seen = first.papers;
  if (first.total > 100) {
    step?.(`Reading ${Math.min(first.total, whole ? READ_ALL : READ_SOME)} papers…`);
    const more = await look(queryOf(plan.about), whole ? READ_ALL : READ_SOME);
    if ('ok' in more) return { error: more.message };
    seen = more.papers;
  }
  // One withdrawn covers nothing.
  seen = seen.filter((p) => !p.withdrawn);
  const papers = seen.map((p) => place(p, plan));
  const counts = plan.rows.map((_, r) => plan.cols.map((_c, c) => papers.filter((p) => p.rows.includes(r) && p.cols.includes(c)).length));
  if (!whole) {
    // Too many to read them all: only asking for a cell says how many there are, or that there are none.
    for (let r = 0; r < plan.rows.length; r++) for (let c = 0; c < plan.cols.length; c++) {
      step?.(`Looking for ${plan.rows[r]!.name}, ${plan.cols[c]!.name}…`);
      const cell = await look(queryOf(plan.about, plan.rows[r]!.words, plan.cols[c]!.words), OF_A_CELL);
      if ('ok' in cell) return { error: cell.message };
      counts[r]![c] = cell.total;
      for (const p of cell.papers.filter((x) => !x.withdrawn)) {
        const had = papers.find((x) => x.url === p.url), at = had ?? place(p, plan);
        // The search knows more endings than we do: what it found belongs here.
        if (!at.rows.includes(r)) at.rows = [...at.rows, r].sort((a, b) => a - b);
        if (!at.cols.includes(c)) at.cols = [...at.cols, c].sort((a, b) => a - b);
        if (!had) papers.push(at);
      }
    }
  }
  return { ...plan, on, total: first.total, read: seen.length, bare: seen.filter((p) => !p.text).length, counts, papers: papers.filter((p) => p.rows.length || p.cols.length), wider: [] };
}

/** Looks for one cell in full texts too, and adds what it finds. */
export async function lookWider(s: Survey, row: number, col: number, look: Look): Promise<Survey | { error: string }> {
  const found = await look(queryOf(s.about, s.rows[row]!.words, s.cols[col]!.words), 10, true);
  if ('ok' in found) return { error: found.message };
  const add = found.papers.filter((p) => !p.withdrawn && !s.papers.some((x) => x.url === p.url && x.rows.includes(row) && x.cols.includes(col)));
  const known = new Set(add.map((p) => p.url));
  return {
    ...s,
    papers: [...s.papers.filter((p) => !(p.wide && known.has(p.url))), ...add.map((p) => ({ title: p.title, url: p.url, year: p.year, rows: [row], cols: [col], wide: true }))],
    wider: [...s.wider.filter((w) => w.row !== row || w.col !== col), { row, col, count: found.total }],
  };
}

export const inCell = (s: Survey, row: number, col: number, wide = false) => s.papers.filter((p) => Boolean(p.wide) === wide && p.rows.includes(row) && p.cols.includes(col));
/** The papers next to an empty cell: two that share its row, then one that shares its column. */
export function nearest(s: Survey, row: number, col: number): Placed[] {
  const near = s.papers.filter((p) => !p.wide && !(p.rows.includes(row) && p.cols.includes(col)));
  const side = near.filter((p) => p.rows.includes(row) && p.cols.length > 0), top = near.filter((p) => p.cols.includes(col) && p.rows.length > 0);
  return [...side.slice(0, top.length ? 2 : 3), ...top.slice(0, side.length > 1 ? 1 : 3 - side.length)];
}

const LOOKED = '## Words looked for', SIDE = '**Down the side**', TOP = '**Across the top**';
const one = (s: string) => s.replace(/[[\]\n]+/g, ' ').replace(/\s+/g, ' ').trim();

/** The words alone: a report still to be looked up. */
export function planText(p: Plan): string {
  const list = (lines: readonly Line[]) => lines.map((l) => `- ${l.name}: ${l.words.join(', ')}`).join('\n');
  return `# ${one(p.title)}\n\n${LOOKED}\n\nAbout: ${p.about.join(', ')}\n\n${SIDE}\n\n${list(p.rows)}\n\n${TOP}\n\n${list(p.cols)}\n`;
}

export function surveyText(s: Survey): string {
  const row = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  const plan = planText(s), at = plan.indexOf(LOOKED);
  const paper = (p: Placed) => `- [${one(p.title)}](${p.url.replace(/[()\s]/g, encodeURIComponent).replace(/\(/g, '%28').replace(/\)/g, '%29')})${p.year ? `, ${p.year}` : ''} · ${p.rows.map((r) => s.rows[r]!.name).join(', ')} × ${p.cols.map((c) => s.cols[c]!.name).join(', ')}${p.wide ? ' · full text' : ''}`;
  return [
    `${plan.slice(0, at)}Looked up ${s.on} in OpenAlex: ${s.total} papers, ${s.read} read, ${s.bare} without an abstract.`, '',
    row(['', ...s.cols.map((c) => c.name)]), row(['---', ...s.cols.map(() => '---:')]),
    ...s.rows.map((r, i) => row([r.name, ...s.counts[i]!.map((n) => (n ? String(n) : 'None found'))])), '',
    ...(s.wider.length ? ['## Looked for in full texts', '', ...s.wider.map((w) => `- ${s.rows[w.row]!.name} × ${s.cols[w.col]!.name}: ${w.count}`), ''] : []),
    plan.slice(at).trimEnd(), '',
    '## Papers', '', ...s.papers.map(paper), '',
  ].join('\n');
}

/** A report read back: looked up, still to be, or something else (null). */
export function readSurvey(text: string): { plan: Plan; survey: Survey | null } | null {
  const lines = text.replace(/\r/g, '').split('\n'), at = lines.indexOf(LOOKED);
  if (at < 0) return null;
  const part = (from: string) => { const i = lines.indexOf(from, at); if (i < 0) return []; const out: string[] = []; for (const l of lines.slice(i + 1)) { if (l.startsWith('- ')) out.push(l); else if (l.trim()) break; } return out; };
  const about = lines.slice(at).find((l) => l.startsWith('About:'));
  const plan: Plan = { title: lines.find((l) => l.startsWith('# '))?.slice(2).trim() ?? '', about: aboutOf(about?.slice(6) ?? ''), rows: linesOf(part(SIDE).join('\n')), cols: linesOf(part(TOP).join('\n')) };
  const said = /^Looked up (\d{4}-\d\d-\d\d) in OpenAlex: (\d+) papers, (\d+) read, (\d+) without/m.exec(text);
  if (!said || wrongWith(plan)) return { plan, survey: null };
  const table = lines.filter((l) => l.startsWith('|')).slice(2, 2 + plan.rows.length).map((l) => l.split('|').slice(2, 2 + plan.cols.length).map((c) => Number(c.trim()) || 0));
  if (table.length !== plan.rows.length || table.some((r) => r.length !== plan.cols.length)) return { plan, survey: null };
  const ids = (names: string, of: readonly Line[]) => names.split(',').flatMap((n) => { const i = of.findIndex((l) => l.name === n.trim()); return i < 0 ? [] : [i]; });
  const papers = lines.slice(lines.lastIndexOf('## Papers') + 1).flatMap((l): Placed[] => {
    const m = /^- \[(.*)\]\((\S+)\)(?:, (\d{4}))? · ([^×]*)× ?([^·]*?)( · full text)?$/.exec(l);
    return m ? [{ title: m[1]!, url: m[2]!, year: m[3] ? Number(m[3]) : null, rows: ids(m[4]!, plan.rows), cols: ids(m[5]!, plan.cols), ...(m[6] ? { wide: true } : {}) }] : [];
  });
  const wide = lines.indexOf('## Looked for in full texts');
  const wider = wide < 0 ? [] : lines.slice(wide + 1, at).flatMap((l) => { const m = /^- (.+) × (.+): (\d+)$/.exec(l), row = ids(m?.[1] ?? '', plan.rows)[0], col = ids(m?.[2] ?? '', plan.cols)[0]; return m && row !== undefined && col !== undefined ? [{ row, col, count: Number(m[3]) }] : []; });
  return { plan, survey: { ...plan, on: said[1]!, total: Number(said[2]), read: Number(said[3]), bare: Number(said[4]), counts: table, papers, wider } };
}

/** What Mobius is asked when it is to choose the words: the file's own shape, and nothing looked up. */
export function wordsPrompt(about: string, file: string): string {
  const shape = planText({ title: 'What has been studied: a short name', about: ['main words', 'other words for the same'], rows: [{ name: 'A name', words: ['words', 'other words for it'] }, { name: 'Another name', words: ['words'] }], cols: [{ name: 'A name', words: ['words'] }, { name: 'Another name', words: ['words', 'more words'] }] });
  return [
    `I want to see which parts of this have been studied and which haven't: "${about.replace(/\s+/g, ' ').trim()}"`,
    '',
    `Choose how to sort the papers, then replace the whole of ${file} with only this (files.write), in exactly this shape:`,
    '', shape,
    `Give 3 to ${MOST_LINES} lines down the side and 3 to ${MOST_LINES} across the top, two different sides of the subject, such as what was used and under which conditions. After each name give the words papers use for it in titles and abstracts, with commas between them: the usual terms and their synonyms, in the singular, no brackets and no quotes. A paper needs only one of them.`,
    'Don’t look the papers up and don’t say which are missing: I press Look them up for that. When it is written, say in one sentence how you sorted it.',
  ].join('\n');
}
