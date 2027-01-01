import { describe, expect, it } from 'vitest';
import { notebookHeadings, outputsOf, parseNotebook, serializeNotebook, shownText } from './code-notebook';

const FILE = JSON.stringify({
  cells: [
    { cell_type: 'markdown', id: 'm1', metadata: {}, source: ['# Title\n', 'Some text'] },
    { cell_type: 'code', id: 'c1', metadata: { tags: ['keep'] }, execution_count: 3, source: ['x = 2\n', 'x * 21'], outputs: [
      { output_type: 'stream', name: 'stdout', text: ['hi\n'] },
      { output_type: 'execute_result', execution_count: 3, data: { 'text/plain': ['42'] }, metadata: {} },
      { output_type: 'display_data', data: { 'image/png': 'iVBO\nRw0K' }, metadata: {} },
      { output_type: 'error', ename: 'ValueError', evalue: 'bad', traceback: ['\u001b[31mValueError\u001b[0m: bad'] },
    ] },
  ],
  metadata: { kernelspec: { name: 'python3' } },
  nbformat: 4,
  nbformat_minor: 5,
});

describe('notebooks', () => {
  it('reads cells, their outputs and keeps metadata when written back', () => {
    const nb = parseNotebook(FILE)!;
    expect(nb.cells.map((c) => [c.type, c.source])).toEqual([['markdown', '# Title\nSome text'], ['code', 'x = 2\nx * 21']]);
    expect(nb.cells[1]!.outputs).toEqual([
      { kind: 'text', text: 'hi\n' },
      { kind: 'text', text: '\u0000result\u000042' },
      { kind: 'image', png: 'iVBORw0K' },
      { kind: 'error', name: 'ValueError: bad', text: 'ValueError: bad' },
    ]);
    const again = JSON.parse(serializeNotebook(nb));
    expect(again.metadata).toEqual({ kernelspec: { name: 'python3' } });
    expect(again.cells[1].metadata).toEqual({ tags: ['keep'] });
    expect(again.cells[1].source).toEqual(['x = 2\n', 'x * 21']);
    expect(again.cells[0].outputs).toBeUndefined();
    expect(again.cells[1].outputs[1]).toMatchObject({ output_type: 'execute_result', data: { 'text/plain': ['42'] } });
    expect(parseNotebook('not json')).toBeNull();
  });

  it('turns a run into outputs, its value written back as the cell\'s result', () => {
    const outs = outputsOf({ ok: true, stdout: 'hi\n', result: '42', images: ['AAAA'], error: null });
    expect(outs.map((o) => o.kind)).toEqual(['text', 'image', 'text']);
    expect(shownText((outs[2] as { text: string }).text)).toBe('42');
    const nb = parseNotebook(FILE)!;
    nb.cells[1]!.outputs = outs;
    nb.cells[1]!.count = 1;
    const written = JSON.parse(serializeNotebook(nb)).cells[1].outputs;
    expect(written.map((o: { output_type: string }) => o.output_type)).toEqual(['stream', 'display_data', 'execute_result']);
    expect(written[2]).toMatchObject({ execution_count: 1, data: { 'text/plain': ['42'] } });
  });
});

describe('Contents', () => {
  it('lists the headings of text cells by level, not lines in code or fenced blocks', () => {
    const md = (source: string) => ({ cell_type: 'markdown', metadata: {}, source });
    const nb = parseNotebook(JSON.stringify({ cells: [
      md('# Sales **2026**\nIntro'),
      { cell_type: 'code', metadata: {}, source: '# not a heading', outputs: [], execution_count: null },
      md('## By month ##\n```\n# a comment\n```\n### Notes'),
      md('#nospace'),
    ], metadata: {}, nbformat: 4, nbformat_minor: 5 }))!;
    expect(notebookHeadings(nb)).toEqual([
      { cell: 0, level: 1, text: 'Sales 2026' },
      { cell: 2, level: 2, text: 'By month' },
      { cell: 2, level: 3, text: 'Notes' },
    ]);
  });
});
