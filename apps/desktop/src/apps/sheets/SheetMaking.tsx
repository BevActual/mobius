import { SheetCompareDialog } from './SheetCompare';
import { SheetPivotDialog } from './SheetPivot';
import { SheetStandOutDialog } from './SheetStandOut';
import { SheetUnits } from './SheetUnits';
import { withoutTotal } from './sheets-compare';
import { pivotStyles, tableAround } from './sheets-pivot';
import { tableFor } from './sheets-standout';
import type { SheetsState } from './useSheets';

/** What Add makes on a sheet of its own from the table around the chosen cell, and the units of its columns. */
export type Making = 'pivot' | 'compare' | 'stands' | 'units';

/** The dialog for it. */
export function SheetMaking({ what, sheets, data, at, show, freshName, onLand, onGo, onHeading, onClose }: {
  what: Making;
  sheets: SheetsState;
  data: NonNullable<SheetsState['data']>;
  /** The chosen cell. */
  at: { r: number; c: number };
  /** A cell as the grid shows it. */
  show: (r: number, c: number) => string;
  /** A sheet name not taken yet. */
  freshName: (base: string) => string;
  /** The cells to choose on a sheet about to be made, when it opens; null when it wasn't made. */
  onLand: (sheet: string | null, range: string) => void;
  onGo: (r: number, c: number) => void;
  /** A column's heading, written again with its unit. */
  onHeading: (col: number, text: string) => void;
  onClose: () => void;
}) {
  if (what === 'units') return <SheetUnits cells={data.cells} col={at.c} onHeading={onHeading} onGo={onGo} onClose={onClose} />;
  const around = tableAround(data.cells, at.r, at.c), all = { sheet: data.sheet, values: data.values, onClose };
  if (what === 'compare') return <SheetCompareDialog {...all} table={withoutTotal(data.cells, around)} onCreate={(made) => sheets.addSheet(freshName('Comparison'), made)} />;
  if (what === 'stands') return <SheetStandOutDialog {...all} cells={data.cells} table={tableFor(data.cells, at.r, at.c)} show={show} onGo={onGo} onPlan={(name, made) => sheets.addSheet(freshName(name), made)} />;
  // A pivot's first row is a title and its headings are in the third, so the sheet is told not to take the title for them.
  // Its first number is the chosen cell, so a chart of it is one press away.
  const makePivot = async (_title: string, cells: string[][]) => {
    const name = freshName('Pivot');
    onLand(name, 'B4:B4');
    const made = await sheets.addSheet(name, { cells, styles: pivotStyles(cells), view: { header: false } });
    if (!made) onLand(null, '');
    return made;
  };
  return <SheetPivotDialog {...all} table={withoutTotal(data.cells, around)} at={at.c} onCreate={makePivot} />;
}
