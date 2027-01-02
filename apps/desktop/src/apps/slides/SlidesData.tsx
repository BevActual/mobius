import { useRef, useState, type ClipboardEvent as ReactClipboardEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Button, Dialog } from '../../ui';
import { cellsChart, chartCells, MAX_TABLE_COLS, MAX_TABLE_ROWS, mostCells, tableText, textTable, type ChartData, type TableData } from './slides-format';

/* The numbers behind a slide's chart, and the cells of its table, typed or pasted. */

/** A table's cells, typed or pasted (from Sheets or Excel, or comma-separated), replacing the ones it has. */
export function TablePasteDialog({ table, onDone, onClose }: { table: TableData; onDone: (table: TableData) => void; onClose: () => void }) {
  const [text, setText] = useState(() => tableText(table));
  const made = textTable(text, table.header, table);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Table cells" description={`A row a line. Paste cells from Sheets or Excel, or type with commas. Up to ${MAX_TABLE_ROWS} rows of ${MAX_TABLE_COLS}.`} wide
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!made} onClick={() => { if (made) onDone(made); }}>Done</Button></>}>
      <textarea className="slides-chart-table" aria-label="Table cells as text" value={text} spellCheck={false} rows={10} onChange={(e) => setText(e.target.value.slice(0, Math.max(40_000, text.length)))} />
      {!made && <p className="field-error" role="alert">There are no cells yet.</p>}
    </Dialog>
  );
}

/** What is pasted, as cells: from Sheets or Excel, or lines with commas. Null for a few plain words, which go in as they are. */
export function pastedCells(text: string): string[][] | null {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  const tabs = lines.some((l) => l.includes('\t'));
  if (!tabs && lines.length < 2) return null;
  return lines.map((l) => l.split(tabs ? '\t' : ',').map((c) => c.trim()));
}

/** A chart's numbers in small cells, always with an empty row and column to go on in. */
export function ChartDataDialog({ chart, onDone, onClose }: { chart: ChartData; onDone: (chart: ChartData) => void; onClose: () => void }) {
  const [cells, setCells] = useState(() => chartCells(chart));
  const grid = useRef<HTMLTableElement>(null);
  const made = cellsChart(cells, chart.type, chart);
  const most = mostCells(chart);
  const said = (c: string | undefined) => (c ?? '') !== '';
  const rows = Math.min(most.rows, 2 + cells.reduce((last, r, i) => (r.some(said) ? i : last), 0));
  // The last column with something in it. Tab goes on to the next row from there, so a table can be typed through; the empty one after it is clicked into.
  const lastCol = cells.reduce((last, r) => Math.max(last, r.reduce((to, c, j) => (said(c) ? j : to), 0)), 1);
  const cols = Math.min(most.cols, lastCol + 2);
  const put = (r: number, c: number, block: readonly (readonly string[])[]) => setCells((was) => {
    const next = was.map((row) => [...row]);
    block.forEach((line, y) => line.forEach((text, x) => {
      if (r + y >= most.rows || c + x >= most.cols) return;
      while (next.length <= r + y) next.push([]);
      const row = next[r + y]!;
      while (row.length <= c + x) row.push('');
      row[c + x] = text;
    }));
    return next;
  });
  const go = (r: number, c: number) => { const to = grid.current?.querySelector<HTMLInputElement>(`[data-cell="${r}:${c}"]`); to?.focus(); to?.select(); };
  const key = (r: number, c: number) => (e: ReactKeyboardEvent<HTMLInputElement>) => {
    const by = e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : e.key === 'ArrowDown' || e.key === 'Enter' ? 1 : 0;
    if (!by || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    go(r + by, c);
  };
  const paste = (r: number, c: number) => (e: ReactClipboardEvent) => {
    const block = pastedCells(e.clipboardData.getData('text/plain'));
    if (!block) return;
    e.preventDefault();
    put(r, c, block);
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Chart data" description="The first row names what is measured, and each row after it is a label with its numbers. Cells can be pasted from Sheets." wide
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!made} onClick={() => { if (made) onDone(made); }}>Done</Button></>}>
      <div className="slides-data">
        <table ref={grid} aria-label="Chart data table">
          <tbody>
            {Array.from({ length: rows }, (_, r) => (
              <tr key={r}>
                {Array.from({ length: cols }, (_, c) => {
                  const Cell = r === 0 || c === 0 ? 'th' : 'td';
                  // The corner says nothing: no label is above the labels.
                  return <Cell key={c}>{r === 0 && c === 0 ? null
                    : <input data-cell={`${r}:${c}`} aria-label={`Row ${r + 1} column ${c + 1}`} value={cells[r]?.[c] ?? ''} placeholder={r === 0 && c === cols - 1 ? 'Name' : c === 0 && r === rows - 1 ? 'Label' : undefined} spellCheck={false} autoComplete="off"
                        autoFocus={r === 1 && c === 1} tabIndex={c > lastCol ? -1 : undefined}
                        onMouseDown={(e) => { if (e.button === 0 && e.currentTarget !== document.activeElement) { e.preventDefault(); go(r, c); } }}
                        onChange={(e) => put(r, c, [[e.target.value]])} onKeyDown={key(r, c)} onPaste={paste(r, c)} />}</Cell>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!made && <p className="field-error" role="alert">There are no numbers to chart yet.</p>}
    </Dialog>
  );
}
