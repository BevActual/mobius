import { describe, expect, it } from 'vitest';
import { cellAs, copyOfCell, parseNotebook, serializeNotebook, tookWords, withLang, withoutOutputs, type Notebook } from '../code-notebook';
import { exportName, notebookHtml, notebookScript } from './notebook-export';

const lines = (t: string) => t.split(/(?<=\n)/);
const NB = JSON.stringify({
  cells: [
    { id: 'a', cell_type: 'markdown', metadata: {}, source: lines('# Sales\nWhat sold, <b>month</b> by [month](javascript:alert(1)) and [site](https://example.com).') },
    { id: 'b', cell_type: 'code', metadata: {}, execution_count: 1, source: lines('x = 6\nprint(x)'), outputs: [{ output_type: 'stream', name: 'stdout', text: ['6\n'] }] },
    { id: 'c', cell_type: 'code', metadata: {}, execution_count: 2, source: lines('%%sql shop\nSELECT item FROM orders'), outputs: [{ output_type: 'execute_result', execution_count: 2, metadata: {}, data: { 'text/plain': ['item\nLamp'], 'application/vnd.dataresource+json': { schema: { fields: [{ name: 'item' }, { name: 'n' }] }, data: [{ item: 'Lamp <x>', n: 2 }] } } }] },
    { id: 'd', cell_type: 'code', metadata: {}, execution_count: null, source: lines('1 / 0'), outputs: [{ output_type: 'error', ename: 'ZeroDivisionError', evalue: 'division by zero', traceback: ['Traceback'] }] },
  ],
  metadata: { kernelspec: { name: 'python3', language: 'python' } },
  nbformat: 4,
  nbformat_minor: 5,
});
const nb = () => parseNotebook(NB) as Notebook;

describe('notebook export', () => {
  it('writes a script in the percent format, text and SQL as comments', () => {
    const { text, ext } = notebookScript(nb(), 'Sales');
    expect(ext).toBe('py');
    expect(text).toContain('# %% [markdown]\n# # Sales\n');
    expect(text).toContain('# %%\nx = 6\nprint(x)\n');
    expect(text).toContain('# %% SQL on shop, run in Mobius:\n# SELECT item FROM orders');
    const js = notebookScript(withLang(nb(), 'javascript'), 'Sales');
    expect(js.ext).toBe('js');
    expect(js.text).toContain('// %%\nx = 6');
  });

  it('writes one web page with the output, nothing in it able to run', () => {
    const html = notebookHtml(nb(), 'Sales <Q1>');
    expect(html).toContain('<title>Sales &lt;Q1&gt;</title>');
    expect(html).toContain("Content-Security-Policy\" content=\"default-src 'none'");
    expect(html).toContain('<h1>Sales</h1>');
    expect(html).not.toContain('<b>');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('<a href="https://example.com">site</a>');
    expect(html).toContain('<pre class="code"><code>x = 6\nprint(x)</code></pre>');
    expect(html).toContain('<td>Lamp &lt;x&gt;</td><td class="n">2</td>');
    expect(html).toContain('ZeroDivisionError: division by zero');
    expect(exportName('Q1: sales?', 'html')).toBe('Q1 sales.html');
  });

  it("draws a table's chart above it on the page, as a still picture", () => {
    expect(notebookHtml(nb(), 'Sales')).not.toContain('<figure');
    const charted = JSON.parse(NB) as { cells: { metadata: Record<string, unknown> }[] };
    charted.cells[2]!.metadata = { mobius: { chart: { kind: 'column', x: 'item', y: ['n'] } } };
    const html = notebookHtml(parseNotebook(JSON.stringify(charted)) as Notebook, 'Sales');
    expect(html).toMatch(/<figure class="chart"><svg viewBox="0 0 720 260" role="img" aria-label="n by item">/);
    expect(html).toContain('<rect ');
    expect(html).toContain('>Lamp &lt;x&gt;</text>');
    // The figure comes first, then the table with the numbers.
    expect(html.indexOf('<figure')).toBeLessThan(html.indexOf('<table>'));
    charted.cells[2]!.metadata = { mobius: { chart: { kind: 'line', x: 'item', y: ['n'] } } };
    const line = notebookHtml(parseNotebook(JSON.stringify(charted)) as Notebook, 'Sales');
    expect(line).toContain('stroke-width="2"');
    expect(line).not.toContain('<rect ');
    expect(line).not.toMatch(/<script/);
  });
});

describe('notebook cell steps', () => {
  it('copies a cell with an id of its own, turns cells into other kinds, and clears outputs', () => {
    const cells = nb().cells;
    const copy = copyOfCell(cells[1]!);
    expect(copy.id).not.toBe('b');
    expect(copy.outputs).toEqual(cells[1]!.outputs);
    expect(serializeNotebook({ ...nb(), cells: [copy] })).toContain(`"id": "${copy.id}"`);
    const text = cellAs(cells[1]!, 'markdown');
    expect(text).toMatchObject({ type: 'markdown', count: null, outputs: [], source: 'x = 6\nprint(x)' });
    expect(cellAs(text, 'code').type).toBe('code');
    const cleared = withoutOutputs(nb());
    expect(cleared.cells.every((c) => c.outputs.length === 0 && c.count === null)).toBe(true);
    expect(cleared.cells[0]!.source).toBe(cells[0]!.source);
  });

  it('says how long a run took', () => {
    expect(tookWords(40)).toBe('<0.1 s');
    expect(tookWords(420)).toBe('0.4 s');
    expect(tookWords(12_400)).toBe('12 s');
    expect(tookWords(125_000)).toBe('2 min 5 s');
    expect(tookWords(120_000)).toBe('2 min');
  });
});
