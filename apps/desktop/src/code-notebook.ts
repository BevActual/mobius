import type { CodeCellResult } from '@mobius/shared';

/**
 * Notebooks (`.ipynb`, Jupyter's nbformat 4) as Code shows them: cells of code and Markdown, each code cell with what
 * running it gave. Read from the file's JSON and written back to it, keeping what Code does not show (metadata) as it was.
 */

export type NbOutput = { kind: 'text'; text: string } | { kind: 'error'; name: string; text: string } | { kind: 'image'; png: string };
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

function outputOf(o: Record<string, unknown>): NbOutput[] {
  const type = o.output_type;
  if (type === 'stream') return [{ kind: 'text', text: joined(o.text) }];
  if (type === 'error') return [{ kind: 'error', name: `${String(o.ename ?? 'Error')}: ${String(o.evalue ?? '')}`, text: plain(joined(Array.isArray(o.traceback) ? (o.traceback as string[]).join('\n') : '')) }];
  if (type === 'execute_result' || type === 'display_data') {
    const data = (o.data ?? {}) as Record<string, unknown>;
    if (typeof data['image/png'] === 'string') return [{ kind: 'image', png: (data['image/png'] as string).replace(/\s/g, '') }];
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
    if (o.kind === 'image') return { output_type: 'display_data', data: { 'image/png': o.png, 'text/plain': ['<Figure>'] }, metadata: {} };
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

/** A cell's outputs from running it. A value is marked so it is written back as the cell's result, not as printed text. */
export function outputsOf(r: CodeCellResult): NbOutput[] {
  const out: NbOutput[] = [];
  if (r.stdout) out.push({ kind: 'text', text: r.stdout });
  for (const png of r.images) out.push({ kind: 'image', png });
  if (r.result !== null) out.push({ kind: 'text', text: `${RESULT}${r.result}` });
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
