import { useCallback, useEffect, useState } from 'react';
import { isNotesFailure, type SheetData } from '@mobius/shared';
import { useMadeWorld } from '../../common/made/made-data';
import { cellsOf, keptCells } from './sheets-kept';
import { landOnCells } from './sheets-landing';

/** Cells of a sheet kept on the Desk (docs/design/apps-and-the-desk.md), live: one as its number, more as the small table they are. */
export function CellsPart({ of }: { of: string }) {
  const { open } = useMadeWorld();
  const { workbook, sheet, range } = cellsOf(of), key = `${workbook}/${sheet}`;
  const [read, setRead] = useState<{ of: string; data: SheetData | null } | null>(null);
  const load = useCallback(async () => {
    const got = await window.mobius.sheets?.read(workbook, sheet).catch(() => null);
    setRead({ of: `${workbook}/${sheet}`, data: got && !isNotesFailure(got) ? got : null });
  }, [workbook, sheet]);
  useEffect(() => {
    void load();
    return window.mobius.sheets?.onChanged((c) => { if (!c.workbook || c.workbook === workbook) void load(); });
  }, [load, workbook]);
  if (read?.of !== key) return null;
  if (!read.data) return <p className="made-line">The sheet is not there any more.</p>;
  if (!range) return <p className="made-line">These cells were taken out of the sheet.</p>;
  const { one, head, rows, right, more } = keptCells(read.data, range);
  if (one !== null) return <p className="made-until"><b>{one || 'Empty'}</b></p>;
  const cells = (row: readonly string[], Cell: 'td' | 'th') => row.map((v, i) => <Cell key={i} data-right={right[i] || undefined} title={v}>{v}</Cell>);
  return (
    <>
      <table className="made-cells" aria-label={`Cells of ${sheet}, ${workbook}`}>{head && <thead><tr>{cells(head, 'th')}</tr></thead>}<tbody>{rows.map((r, i) => <tr key={i}>{cells(r, 'td')}</tr>)}</tbody></table>
      {more > 0 && <button type="button" className="made-more" onClick={() => { landOnCells(of); open({ app: 'sheets', workbook, sheet }); }}>{more} more {more === 1 ? 'row' : 'rows'}</button>}
    </>
  );
}
