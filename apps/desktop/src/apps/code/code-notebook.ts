import type { CodeCellResult, DbCell } from '@mobius/shared';
import { matchesIn, replaceIn } from '../../common/pages/text-find';

/**
 * Notebooks (`.ipynb`, Jupyter's nbformat 4) as Code and the Notebook app show them: cells of code and Markdown, each
 * code cell with what running it gave. Read from the file's JSON and written back to it, keeping what is not shown
 * (metadata) as it was.
 *
 * The Notebook app adds, in ways Jupyter itself reads: tables (a cell's value that is one, or a SQL cell's rows) written
 * as `application/vnd.dataresource+json` with an HTML table and plain text beside it; SQL cells, code cells that begin
 * with the `%%sql <database>` magic as in ipython-sql; the notebook's language in `metadata.kernelspec`; and a table's
 * chart in the cell's `metadata.mobius.chart`.
 */

/** A table a cell gave back: at most TABLE_ROWS rows, of `total`; `text` is the value as plain text. */
export interface NbTable { kind: 'table'; columns: string[]; rows: DbCell[][]; total: number; text: string }
export type NbOutput = { kind: 'text'; text: string } | { kind: 'error'; name: string; text: string } | { kind: 'image'; png: string; /** How wide it is shown, when that is not its own size (Jupyter's `image/png` metadata). */ width?: number; height?: number } | NbTable;
export const TABLE_ROWS = 500;
export interface NbCell { id: string; type: 'code' | 'markdown' | 'raw'; source: string; count: number | null; outputs: NbOutput[]; raw: Record<string, unknown> }
export interface Notebook { cells: NbCell[]; raw: Record<string, unknown> }

/** Marks a cell's value, so it is written back as its result rather than as printed text. */
const RESULT = '\u0000result\u0000';
const joined = (v: unknown): string => (Array.isArray(v) ? v.join('') : typeof v === 'string' ? v : '');
/** nbformat keeps text as lines, each but the last ending in a newline. */
const lines = (text: string): string[] => (text === '' ? [] : text.split(/(?<=\n)/));
let made = 0;
const newId = () => `c${Date.now().toString(36)}${(made++).toString(36)}`;
// Terminal colour codes in a traceback (IPython's) are not shown.
const plain = (t: string) => t.replace(/\u001b\[[0-9;]*m/g, '');

const cellOf = (v: unknown): DbCell => (v === null || v === undefined ? null : typeof v === 'number' || typeof v === 'string' ? v : typeof v === 'boolean' ? String(v) : JSON.stringify(v));
const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A table as text, columns lined up: what Jupyter shows where it cannot show the table itself. */
export function tableText(columns: readonly string[], rows: readonly DbCell[][], total = rows.length): string {
  const shown = rows.slice(0, 20).map((r) => r.map((c) => (c === null ? '' : String(c))));
  const widths = columns.map((c, i) => Math.min(30, Math.max(c.length, ...shown.map((r) => (r[i] ?? '').length))));
  const line = (cells: readonly string[]) => cells.map((c, i) => (c.length > widths[i]! ? `${c.slice(0, widths[i]! - 1)}…` : c.padEnd(widths[i]!))).join('  ').trimEnd();
  const more = total > shown.length ? `\n… ${total} rows` : '';
  return [line(columns), ...shown.map(line)].join('\n') + more;
}

function outputOf(o: Record<string, unknown>): NbOutput[] {
  const type = o.output_type;
  if (type === 'stream') return [{ kind: 'text', text: joined(o.text) }];
  if (type === 'error') return [{ kind: 'error', name: `${String(o.ename ?? 'Error')}: ${String(o.evalue ?? '')}`, text: plain(joined(Array.isArray(o.traceback) ? (o.traceback as string[]).join('\n') : '')) }];
  if (type === 'execute_result' || type === 'display_data') {
    const data = (o.data ?? {}) as Record<string, unknown>;
    if (typeof data['image/png'] === 'string') {
      const said = ((o.metadata ?? {}) as { 'image/png'?: { width?: unknown; height?: unknown } })['image/png'];
      return [{ kind: 'image', png: (data['image/png'] as string).replace(/\s/g, ''), ...(typeof said?.width === 'number' ? { width: said.width } : {}), ...(typeof said?.height === 'number' ? { height: said.height } : {}) }];
    }
    const resource = data['application/vnd.dataresource+json'] as { schema?: { fields?: { name?: unknown }[] }; data?: Record<string, unknown>[]; total?: unknown } | undefined;
    if (resource && Array.isArray(resource.schema?.fields) && Array.isArray(resource.data)) {
      const columns = resource.schema.fields.map((f) => String(f.name ?? ''));
      const rows = resource.data.map((r) => columns.map((c) => cellOf(r?.[c])));
      return [{ kind: 'table', columns, rows, total: typeof resource.total === 'number' ? resource.total : rows.length, text: joined(data['text/plain']) }];
    }
    if (data['text/plain'] !== undefined) return [{ kind: 'text', text: `${type === 'execute_result' ? RESULT : ''}${joined(data['text/plain'])}` }];
  }
  return [];
}

/** The notebook in a file's text; null when it is not one. */
export function parseNotebook(text: string): Notebook | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { cells?: unknown }).cells)) return null;
  const nb = raw as Record<string, unknown> & { cells: Record<string, unknown>[] };
  const cells: NbCell[] = nb.cells.map((c) => ({
    id: typeof c.id === 'string' ? c.id : newId(),
    type: c.cell_type === 'markdown' ? 'markdown' : c.cell_type === 'raw' ? 'raw' : 'code',
    source: joined(c.source),
    count: typeof c.execution_count === 'number' ? c.execution_count : null,
    outputs: Array.isArray(c.outputs) ? (c.outputs as Record<string, unknown>[]).flatMap(outputOf) : [],
    raw: c,
  }));
  return { cells, raw: nb };
}

function nbOutputs(outputs: NbOutput[], count: number | null): Record<string, unknown>[] {
  return outputs.map((o) => {
    if (o.kind === 'table') {
      const html = `<table>\n<thead><tr>${o.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>\n<tbody>\n${o.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c === null ? '' : String(c))}</td>`).join('')}</tr>`).join('\n')}\n</tbody>\n</table>`;
      const resource = { schema: { fields: o.columns.map((name) => ({ name })) }, data: o.rows.map((r) => Object.fromEntries(o.columns.map((c, i) => [c, r[i] ?? null]))), ...(o.total !== o.rows.length ? { total: o.total } : {}) };
      return { output_type: 'execute_result', execution_count: count, data: { 'text/plain': lines(o.text), 'text/html': lines(html), 'application/vnd.dataresource+json': resource }, metadata: {} };
    }
    if (o.kind === 'image') return { output_type: 'display_data', data: { 'image/png': o.png, 'text/plain': ['<Figure>'] }, metadata: o.width ? { 'image/png': { width: o.width, ...(o.height ? { height: o.height } : {}) } } : {} };
    if (o.kind === 'error') { const [ename, ...rest] = o.name.split(': '); return { output_type: 'error', ename, evalue: rest.join(': '), traceback: o.text.split('\n') }; }
    return o.text.startsWith(RESULT)
      ? { output_type: 'execute_result', execution_count: count, data: { 'text/plain': lines(o.text.slice(8)) }, metadata: {} }
      : { output_type: 'stream', name: 'stdout', text: lines(o.text) };
  });
}

/** The file's text for a notebook: nbformat 4, indented by one as Jupyter writes it. */
export function serializeNotebook(nb: Notebook): string {
  const cells = nb.cells.map((c) => {
    const base: Record<string, unknown> = { ...c.raw, id: c.id, cell_type: c.type, metadata: (c.raw.metadata as unknown) ?? {}, source: lines(c.source) };
    if (c.type === 'code') { base.execution_count = c.count; base.outputs = nbOutputs(c.outputs, c.count); } else { delete base.execution_count; delete base.outputs; }
    return base;
  });
  const out = { ...nb.raw, cells, metadata: nb.raw.metadata ?? { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' }, language_info: { name: 'python' } }, nbformat: nb.raw.nbformat ?? 4, nbformat_minor: nb.raw.nbformat_minor ?? 5 };
  return `${JSON.stringify(out, null, 1)}\n`;
}

/** A PNG's own size, from its first bytes. */
function pngSize(png: string): [number, number] | null {
  try {
    const b = atob(png.slice(0, 32));
    if (b.slice(12, 16) !== 'IHDR') return null;
    const at = (i: number) => b.charCodeAt(i) * 2 ** 24 + b.charCodeAt(i + 1) * 65536 + b.charCodeAt(i + 2) * 256 + b.charCodeAt(i + 3);
    return [at(16), at(20)];
  } catch { return null; }
}

/** A cell's outputs from running it. A value is marked so it is written back as the cell's result, not as printed text. */
export function outputsOf(r: CodeCellResult): NbOutput[] {
  const out: NbOutput[] = [];
  if (r.stdout) out.push({ kind: 'text', text: r.stdout });
  // The kernel draws a figure twice as fine as it is shown (code_notebook.rs).
  for (const png of r.images) { const s = pngSize(png); out.push({ kind: 'image', png, ...(s ? { width: Math.round(s[0] / 2), height: Math.round(s[1] / 2) } : {}) }); }
  if (r.table) out.push({ kind: 'table', columns: r.table.columns, rows: r.table.rows, total: r.table.total, text: r.result ?? tableText(r.table.columns, r.table.rows, r.table.total) });
  else if (r.result !== null) out.push({ kind: 'text', text: `${RESULT}${r.result}` });
  if (r.error) out.push({ kind: 'error', name: `${r.error.ename}: ${r.error.evalue}`, text: r.error.traceback });
  return out;
}

/** An output's text as shown (without the result's mark). */
export const shownText = (t: string) => (t.startsWith(RESULT) ? t.slice(RESULT.length) : t);

export function newCell(type: NbCell['type']): NbCell {
  return { id: newId(), type, source: '', count: null, outputs: [], raw: { metadata: {} } };
}

/** A new, empty notebook's text. */
export const EMPTY_NOTEBOOK = serializeNotebook({ cells: [newCell('code')], raw: {} });

/** The language a notebook's code cells are in, from its kernel: Python unless it says JavaScript. */
export type NbLang = 'python' | 'javascript';
export function notebookLang(nb: Notebook): NbLang {
  const meta = (nb.raw.metadata ?? {}) as { kernelspec?: { name?: unknown; language?: unknown }; language_info?: { name?: unknown } };
  const said = [meta.kernelspec?.language, meta.kernelspec?.name, meta.language_info?.name].map((v) => String(v ?? '').toLowerCase());
  return said.some((v) => v.includes('javascript') || v.includes('node') || v === 'js' || v.includes('typescript')) ? 'javascript' : 'python';
}
/** The notebook in another language: its kernel as Jupyter names it (IJavascript's `javascript` for Node.js). */
export function withLang(nb: Notebook, lang: NbLang): Notebook {
  const meta = { ...((nb.raw.metadata ?? {}) as Record<string, unknown>) };
  meta.kernelspec = lang === 'javascript' ? { name: 'javascript', display_name: 'JavaScript (Node.js)', language: 'javascript' } : { name: 'python3', display_name: 'Python 3', language: 'python' };
  meta.language_info = { name: lang };
  return { ...nb, raw: { ...nb.raw, metadata: meta } };
}

/** A SQL cell: a code cell whose first line is `%%sql`, with the database's name after it when given. */
export function sqlOf(source: string): { database: string | null; query: string } | null {
  const m = /^\s*%%sql\b[ \t]*([^\n]*)\n?([\s\S]*)$/.exec(source);
  if (!m) return null;
  const database = m[1]!.trim().replace(/^["']|["']$/g, '') || null;
  return { database, query: m[2]!.trim().replace(/;\s*$/, '') };
}

/** How a table cell is drawn as a chart: the column along the bottom and the number columns drawn. */
export interface NbChart {
  kind: 'column' | 'line' | 'area' | /** Numbers against numbers (notebook-plot.ts). */ 'points' | /** A value for every pair of `x` and `y`. */ 'map';
  x: string; y: string[];
  /** For points: the column of their error bars, and the line fitted through them. */
  err?: string; fit?: 'line' | 'zero' | 'power' | 'exp';
  /** For a map: the column its colors show. */
  of?: string;
}
const KINDS: readonly NbChart['kind'][] = ['column', 'line', 'area', 'points', 'map'], FIT_KINDS: readonly NonNullable<NbChart['fit']>[] = ['line', 'zero', 'power', 'exp'];
export function chartOf(cell: NbCell): NbChart | null {
  const c = ((cell.raw.metadata ?? {}) as { mobius?: { chart?: Partial<NbChart> } }).mobius?.chart;
  if (!c || typeof c.x !== 'string' || !Array.isArray(c.y)) return null;
  const fit = FIT_KINDS.find((f) => f === c.fit);
  return { kind: KINDS.find((k) => k === c.kind) ?? 'column', x: c.x, y: c.y.filter((v): v is string => typeof v === 'string'), ...(typeof c.err === 'string' ? { err: c.err } : {}), ...(fit ? { fit } : {}), ...(typeof c.of === 'string' ? { of: c.of } : {}) };
}
export function withChart(cell: NbCell, chart: NbChart | null): NbCell {
  const meta = { ...((cell.raw.metadata ?? {}) as Record<string, unknown>) };
  const mobius = { ...((meta.mobius ?? {}) as Record<string, unknown>) };
  if (chart) mobius.chart = chart; else delete mobius.chart;
  if (Object.keys(mobius).length) meta.mobius = mobius; else delete meta.mobius;
  return { ...cell, raw: { ...cell.raw, metadata: meta } };
}
/** Lines of a text cell's math the person said are facts of their own, not steps (math-steps.ts). */
export const givenOf = (cell: NbCell): readonly string[] => { const g = ((cell.raw.metadata ?? {}) as { mobius?: { given?: unknown } }).mobius?.given; return Array.isArray(g) ? g.filter((x): x is string => typeof x === 'string') : []; };
export function withGiven(cell: NbCell, line: string): NbCell {
  const meta = (cell.raw.metadata ?? {}) as Record<string, unknown>;
  return { ...cell, raw: { ...cell.raw, metadata: { ...meta, mobius: { ...((meta.mobius ?? {}) as Record<string, unknown>), given: [...givenOf(cell), line] } } } };
}
/** Whether a cell's code is folded away and only what it gives is shown (JupyterLab's `jupyter.source_hidden`). */
export const cellSourceHidden = (cell: NbCell): boolean => ((cell.raw.metadata ?? {}) as { jupyter?: { source_hidden?: unknown } }).jupyter?.source_hidden === true;
export function withSourceHidden(cell: NbCell, hidden: boolean): NbCell {
  const meta = { ...((cell.raw.metadata ?? {}) as Record<string, unknown>) };
  const jupyter = { ...((meta.jupyter ?? {}) as Record<string, unknown>) };
  if (hidden) jupyter.source_hidden = true; else delete jupyter.source_hidden;
  if (Object.keys(jupyter).length) meta.jupyter = jupyter; else delete meta.jupyter;
  return { ...cell, raw: { ...cell.raw, metadata: meta } };
}
const isNumber = (v: DbCell) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));
/** The columns of a table that hold numbers (empty cells allowed). */
export function numberColumns(t: Pick<NbTable, 'columns' | 'rows'>): string[] {
  return t.columns.filter((_, i) => t.rows.some((r) => r[i] !== null) && t.rows.every((r) => r[i] === null || isNumber(r[i]!)));
}
/** A first chart for a table: the first column that is not numbers along the bottom (else the first), up to four number columns. */
export function guessChart(t: Pick<NbTable, 'columns' | 'rows'>): NbChart | null {
  const nums = numberColumns(t);
  const x = t.columns.find((c) => !nums.includes(c)) ?? t.columns[0];
  const y = nums.filter((c) => c !== x).slice(0, 4);
  if (!x || !y.length) return null;
  const dated = t.rows.length > 1 && t.rows.every((r) => /^\d{4}-\d{2}/.test(String(r[t.columns.indexOf(x)] ?? '')));
  return { kind: dated ? 'line' : 'column', x, y };
}
/** The chart's categories and series from a table. */
export function chartData(t: Pick<NbTable, 'columns' | 'rows'>, chart: NbChart): { categories: string[]; series: { name: string; values: (number | null)[] }[] } | null {
  const xi = t.columns.indexOf(chart.x);
  const ys = chart.y.map((c) => ({ name: c, i: t.columns.indexOf(c) })).filter((c) => c.i >= 0);
  if (xi < 0 || !ys.length) return null;
  const rows = t.rows.slice(0, 200);
  return {
    categories: rows.map((r) => (r[xi] === null ? '' : String(r[xi]))),
    series: ys.map((c) => ({ name: c.name, values: rows.map((r) => (r[c.i] === null || !isNumber(r[c.i]!) ? null : Number(r[c.i]))) })),
  };
}

/** A notebook as Mobius reads it: each cell's text and a short account of its output (no pictures). */
/** The headings of a notebook's text cells, in order, for its Contents: each with its level (1-6) and its cell. Lines in
 * fenced code are left out. */
export function notebookHeadings(nb: Notebook): { cell: number; level: number; text: string }[] {
  const out: { cell: number; level: number; text: string }[] = [];
  nb.cells.forEach((c, i) => {
    if (c.type !== 'markdown') return;
    let fenced = false;
    for (const line of c.source.split('\n')) {
      if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; continue; }
      const m = fenced ? null : /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (m) out.push({ cell: i, level: m[1]!.length, text: m[2]!.replace(/[*_`]/g, '') });
    }
  });
  return out;
}

export function notebookOutline(nb: Notebook): string {
  const lang = notebookLang(nb);
  return [`Language: ${lang === 'javascript' ? 'JavaScript (Node.js)' : 'Python'}`, ...nb.cells.map((c, i) => {
    const head = `--- Cell ${i + 1} (${c.type === 'code' ? (sqlOf(c.source) ? 'SQL' : 'code') : c.type})${c.count !== null ? ` [${c.count}]` : ''}`;
    const out = c.outputs.map((o) => (o.kind === 'image' ? '[figure]' : o.kind === 'error' ? `Error: ${o.name}` : o.kind === 'table' ? `[table ${o.total} rows: ${o.columns.join(', ')}]\n${tableText(o.columns, o.rows.slice(0, 5), o.total)}` : shownText(o.text).slice(0, 1500))).join('\n');
    return `${head}\n${c.source}${out ? `\n>>> output\n${out}` : ''}`;
  })].join('\n');
}

/** A copy of a cell with an id of its own (a cell pasted or duplicated), its output kept. */
export function copyOfCell(cell: NbCell): NbCell {
  const raw = structuredClone(cell.raw);
  delete raw.id;
  return { ...cell, id: newId(), outputs: cell.outputs.map((o) => ({ ...o })), raw };
}
/** A cell turned into another kind: its text stays; code's run number and output go when it stops being code. */
export function cellAs(cell: NbCell, type: NbCell['type']): NbCell {
  if (cell.type === type) return cell;
  return type === 'code' ? { ...cell, type } : { ...cell, type, count: null, outputs: [] };
}
/** The notebook with no output under any cell and no run numbers, as Jupyter's "Clear all outputs". */
export function withoutOutputs(nb: Notebook): Notebook {
  return { ...nb, cells: nb.cells.map((c) => (c.type === 'code' ? { ...c, count: null, outputs: [] } : c)) };
}
/** How long a run took, in words: "0.4 s", "12 s", "2 min 5 s". */
export function tookWords(ms: number): string {
  if (ms < 100) return '<0.1 s';
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`;
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
}

/** The cells whose text holds `find` (outputs are left alone): which cell, and how many times. */
export function notebookFind(nb: Notebook, find: string, matchCase: boolean): { cell: number; count: number }[] {
  return nb.cells.map((c, cell) => ({ cell, count: matchesIn(c.source, find, matchCase).length })).filter((x) => x.count > 0);
}

/** `find` replaced by `replace` in every cell's text; outputs stay as the last run left them. */
export function notebookReplace(nb: Notebook, find: string, replace: string, matchCase: boolean): { nb: Notebook; count: number; cells: number } {
  let count = 0, cells = 0;
  const next = { ...nb, cells: nb.cells.map((c) => {
    const r = replaceIn(c.source, find, replace, matchCase);
    if (!r.count) return c;
    count += r.count; cells++;
    return { ...c, source: r.text };
  }) };
  return { nb: next, count, cells };
}
