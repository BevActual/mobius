import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { chartData, chartOf, guessChart, newCell, notebookFind, notebookReplace, notebookLang, notebookOutline, numberColumns, outputsOf, parseNotebook, serializeNotebook, sqlOf, tableText, withChart, withLang, type NbTable } from '../code-notebook';
import { notebookPrompt } from './NotebookApp';

const here = path.dirname(fileURLToPath(import.meta.url));
const TABLE: NbTable = { kind: 'table', columns: ['month', 'total', 'note'], rows: [['2026-01', 120, 'cold'], ['2026-02', 95.5, null], ['2026-03', '140', 'a <b> & c']], total: 3, text: 'month total' };

describe('Notebook files', () => {
  it('keeps a table through the file, as Jupyter tables (dataresource, HTML and text)', () => {
    const cell = { ...newCell('code'), source: 'df', count: 1, outputs: [TABLE] };
    const text = serializeNotebook({ cells: [cell], raw: {} });
    const raw = JSON.parse(text);
    const data = raw.cells[0].outputs[0].data;
    expect(raw.cells[0].outputs[0].output_type).toBe('execute_result');
    expect(data['application/vnd.dataresource+json'].schema.fields.map((f: { name: string }) => f.name)).toEqual(['month', 'total', 'note']);
    expect(data['application/vnd.dataresource+json'].data[1]).toEqual({ month: '2026-02', total: 95.5, note: null });
    expect(data['text/html'].join('')).toContain('<td>a &lt;b&gt; &amp; c</td>');
    const back = parseNotebook(text)!.cells[0]!.outputs[0];
    expect(back).toMatchObject({ kind: 'table', columns: TABLE.columns, rows: TABLE.rows, total: 3 });
    // Written again, the file is the same.
    expect(serializeNotebook(parseNotebook(text)!)).toBe(text);
  });

  it('turns a kernel table into a table output, and a plain value into text', () => {
    const got = outputsOf({ ok: true, stdout: '', result: '   a\n0  1', images: [], error: null, table: { columns: ['a'], rows: [[1]], total: 1 } });
    expect(got).toEqual([{ kind: 'table', columns: ['a'], rows: [[1]], total: 1, text: '   a\n0  1' }]);
    expect(outputsOf({ ok: true, stdout: '', result: '42', images: [], error: null, table: null })[0]).toMatchObject({ kind: 'text' });
  });

  it('reads SQL cells by the %%sql magic, with or without a database', () => {
    expect(sqlOf('%%sql shop\nSELECT * FROM orders;')).toEqual({ database: 'shop', query: 'SELECT * FROM orders' });
    expect(sqlOf('  %%sql\nSELECT 1')).toEqual({ database: null, query: 'SELECT 1' });
    expect(sqlOf('%%sql "My shop"\nSELECT 1')).toEqual({ database: 'My shop', query: 'SELECT 1' });
    expect(sqlOf('%%sqlite\nx')).toBeNull();
    expect(sqlOf('x = 1')).toBeNull();
  });

  it('knows the language from the kernel, and changes it as Jupyter names it', () => {
    const nb = parseNotebook(serializeNotebook({ cells: [newCell('code')], raw: {} }))!;
    expect(notebookLang(nb)).toBe('python');
    const js = withLang(nb, 'javascript');
    expect(notebookLang(js)).toBe('javascript');
    expect(JSON.parse(serializeNotebook(js)).metadata.kernelspec).toEqual({ name: 'javascript', display_name: 'JavaScript (Node.js)', language: 'javascript' });
    expect(notebookLang(withLang(js, 'python'))).toBe('python');
  });

  it('guesses a chart, keeps it in the cell, and draws only numbers', () => {
    expect(numberColumns(TABLE)).toEqual(['total']);
    const chart = guessChart(TABLE)!;
    expect(chart).toEqual({ kind: 'line', x: 'month', y: ['total'] });
    const cell = withChart(newCell('code'), chart);
    expect(chartOf(cell)).toEqual(chart);
    expect(chartOf(withChart(cell, null))).toBeNull();
    expect((withChart(cell, null).raw.metadata as Record<string, unknown>).mobius).toBeUndefined();
    expect(chartData(TABLE, chart)).toEqual({ categories: ['2026-01', '2026-02', '2026-03'], series: [{ name: 'total', values: [120, 95.5, 140] }] });
    expect(guessChart({ columns: ['name'], rows: [['a']] })).toBeNull();
  });

  it('lines a table up as text, and outlines a notebook for Mobius without pictures', () => {
    expect(tableText(['a', 'bb'], [[1, 'x'], [22, null]])).toBe('a   bb\n1   x\n22');
    const nb = { cells: [{ ...newCell('markdown'), source: '# Hi' }, { ...newCell('code'), source: '%%sql shop\nSELECT 1', count: 2, outputs: [TABLE, { kind: 'image' as const, png: 'AAAA' }] }], raw: {} };
    const outline = notebookOutline(nb);
    expect(outline).toContain('--- Cell 2 (SQL) [2]');
    expect(outline).toContain('[table 3 rows: month, total, note]');
    expect(outline).toContain('[figure]');
    expect(outline).not.toContain('AAAA');
    expect(notebookPrompt('chart it', outline, ['shop'])).toContain('%%sql <database>');
  });

  it('starts a new notebook from the Rust starter as a heading and a Python cell', () => {
    const rust = fs.readFileSync(path.join(here, '../../../../../../crates/mobius-workspace/src/notes.rs'), 'utf8');
    const body = /pub fn notebook_starter[^{]*\{[\s\S]*?concat!\(([\s\S]*?)\),\s*heading/.exec(rust)?.[1] ?? '';
    const parts = [...body.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string);
    const text = parts.join('').replace(/(?<!\{)\{\}(?!\})/, JSON.stringify('# Sales')).replace(/\{\{/g, '{').replace(/\}\}/g, '}');
    const nb = parseNotebook(text)!;
    expect(nb.cells.map((c) => c.type)).toEqual(['markdown', 'code']);
    expect(nb.cells[0]!.source).toBe('# Sales');
    expect(notebookLang(nb)).toBe('python');
  });
});

describe('Find and replace in a notebook', () => {
  it('finds and replaces in cells’ text only, leaving outputs as they were', () => {
    const nb = { raw: {}, cells: [
      { ...newCell('markdown'), source: '# Sales by region' },
      { ...newCell('code'), source: 'sales = load("sales.csv")\nsales.head()', outputs: [{ kind: 'text' as const, text: 'sales table' }] },
      { ...newCell('code'), source: 'print(1)' },
    ] };
    expect(notebookFind(nb, 'sales', false)).toEqual([{ cell: 0, count: 1 }, { cell: 1, count: 3 }]);
    expect(notebookFind(nb, 'sales', true)).toEqual([{ cell: 1, count: 3 }]);
    const r = notebookReplace(nb, 'sales', 'orders', true);
    expect(r.count).toBe(3);
    expect(r.cells).toBe(1);
    expect(r.nb.cells[1]!.source).toBe('orders = load("orders.csv")\norders.head()');
    expect(r.nb.cells[1]!.outputs).toEqual([{ kind: 'text', text: 'sales table' }]);
    expect(r.nb.cells[0]).toBe(nb.cells[0]);
  });
});
