import { useEffect, useRef, type ReactNode } from 'react';
import type { DbCell, DbChoice, DbColumn } from '@mobius/shared';
import { ChoiceChip, ChoiceInput } from './DbChoices';
import { LinkInput, linkId } from './DbLinks';
import { CellInput, LinkCell, type At, type GridLink, type Step } from './DbParts';
import type { DbMarks } from './db-changed';
import { choiceOf, columnDecimals, editText, showCellIn, type Browse } from './db-view';
import { wordsIn, type ColumnLook } from './db-look';
import { afterPaint } from '../../ui/frame';

/** What the Data view's grid needs to change its rows: typing a cell's new value, and a cell's menu. */
export interface GridEdit {
  save: (row: number, col: number, text: string) => Promise<boolean>;
  menu: (e: React.MouseEvent | React.KeyboardEvent, row: number, col: number) => void;
  /** The cell typed into, and what was typed to open it. */
  editing: (At & { typed?: string }) | null; setEditing: (at: At | null) => void;
  /** Tab from the cell being typed into: what it holds now (undefined: as it was), and the next cell opens; false when there is none, 'row' when a new row comes next. */
  along: (from: At, by: Step, now: DbCell | undefined) => boolean | 'row';
  /** After `along` said 'row': the last cell is kept (or was refused), and the next row is made and opened. */
  nextRow: (kept: boolean) => void;
  /** What text typed in a column is kept as. */
  valueOf: (col: number, text: string) => DbCell;
  /** The one cell the grid's Tab stop lands on; the arrow keys move it. */
  active: At; setActive: (at: At) => void;
  onKey: (e: React.KeyboardEvent) => void;
  /** Cells pasted from Sheets or Excel (tab-separated text), from the active cell. */
  paste?: (text: string) => void;
  /** A choice typed into a pick-list cell that it did not have yet: added to its column. */
  addChoice?: (col: number, choice: DbChoice) => Promise<boolean>;
  /** A value kept as it is (a linked row's number), not typed. */
  saveValue?: (row: number, col: number, value: DbCell) => Promise<boolean>;
  /** Opens the card of a column that works itself out, in place of typing in its cells. */
  openWork?: (column: string) => void;
}

/** What the Data view's grid needs to change its columns: a heading's menu, renaming one in place, and a new one at the end. */
export interface GridHead {
  menu: (e: React.MouseEvent, column: string) => void;
  renaming: string | null;
  rename: (from: string, to: string | null) => void;
  /** The new column's name and kind, typed in a heading at the end while it is added. */
  adding: ReactNode;
}

/** Rows as a table. With `onSort`, a column's heading sorts by it; with `edit`, a double-click changes a cell. */
export function Grid({ after, columns, rows, sort, onSort, edit, head, foot, choices = [], links = [], looks = [], works = [], picked, raw, marks, rowid }: { /** What Mobius changed here, until it is kept, and each row's rowid to find it by. */ marks?: DbMarks; rowid?: (row: number) => number; /** Under the last row, scrolled with them. */ after?: ReactNode; /** What each column that works itself out does; undefined for the rest. */ works?: readonly (DbColumn['works'] | undefined)[]; /** The column whose card is open. */ picked?: string | null; /** How each column's values are drawn (db-look.ts); without it, as they are. */ looks?: readonly ColumnLook[]; /** What a statement gave, as the database says it: an empty cell reads NULL. */ raw?: boolean; columns: string[]; rows: DbCell[][]; sort?: Browse['sort']; onSort?: (column: string) => void; edit?: GridEdit; head?: GridHead; foot?: ReactNode; /** Each column's choices, for a pick-list column. */ choices?: readonly (readonly DbChoice[] | undefined)[]; /** Each link column's table and row names. */ links?: readonly (GridLink | undefined)[] }) {
  const decimals = columns.map((_, j) => columnDecimals(rows, j));
  const numbers = columns.map((_, j) => rows.some((r) => typeof r[j] === 'number'));
  const table = useRef<HTMLTableElement>(null);
  // The active cell takes focus when it moves, and again when typing into it ends, if the grid had it.
  const key = edit ? `${edit.active.row}:${edit.active.col}:${edit.editing ? 1 : 0}` : '';
  useEffect(() => {
    if (!edit || edit.editing || !table.current?.contains(document.activeElement)) return;
    table.current.querySelector<HTMLElement>('td[tabindex="0"]')?.focus();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // The next row is made once the cell before it is kept, so the two never cross.
  const then = (on: boolean | 'row' | void, kept: boolean | Promise<boolean>) => { void Promise.resolve(kept).then((ok) => { if (on === 'row') edit?.nextRow(ok); }); };
  return (
    <div className="db-grid-wrap">
      <table ref={table} className="db-grid" data-looks={looks.length > 0 || undefined} aria-label="Rows" role={edit ? 'grid' : undefined} data-editable={edit ? true : undefined} onKeyDown={edit?.onKey}
        onPaste={edit?.paste ? (e) => { if (edit.editing || (e.target as HTMLElement).tagName === 'INPUT') return; const text = e.clipboardData.getData('text/plain'); if (text) { e.preventDefault(); edit.paste!(text); } } : undefined}>
        <thead>
          <tr>{columns.map((c, i) => {
            const by = sort?.column === c ? (sort.desc ? 'descending' : 'ascending') : undefined;
            return (
              <th key={i} scope="col" data-proposed={marks?.columns.includes(c) || undefined} data-picked={(picked !== null && picked === c) || undefined} data-works={works[i] ? (works[i]!.error ? 'gone' : true) : undefined} title={works[i]?.error} data-look={looks[i]?.look} data-number={numbers[i] || undefined} aria-sort={onSort ? (by ?? 'none') : undefined} onContextMenu={head ? (e) => head.menu(e, c) : undefined}>
                {head?.renaming === c ? (
                  <form className="db-col-form" onSubmit={(e) => { e.preventDefault(); head.rename(c, String(new FormData(e.currentTarget).get('name') ?? '')); }}>
                    <input autoFocus name="name" aria-label={`New name for ${c}`} defaultValue={c} maxLength={60} onFocus={(e) => e.currentTarget.select()}
                      onBlur={(e) => head.rename(c, e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); head.rename(c, null); } }} />
                  </form>
                ) : onSort ? (
                  <button type="button" className="db-sort" title={by === 'ascending' ? `Sort ${c} high to low` : by === 'descending' ? 'Unsorted' : `Sort by ${c}`} onClick={() => onSort(c)}>
                    {works[i] && <i className="db-fx" aria-hidden="true">ƒ</i>}<span>{c}</span>
                    <svg viewBox="0 0 20 20" aria-hidden="true" data-dir={by}><path d="m6.5 8.5 3.5-3.5 3.5 3.5M6.5 11.5l3.5 3.5 3.5-3.5" /></svg>
                  </button>
                ) : c}
              </th>
            );
          })}
          {head?.adding && <th scope="col" className="db-head-add">{head.adding}</th>}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} data-row={(edit && edit.active.row === i) || undefined} data-proposed={(marks && rowid && marks.rows.has(rowid(i))) || undefined}>{row.map((v, j) => {
              const typing = edit?.editing?.row === i && edit.editing.col === j;
              const active = edit?.active.row === i && edit.active.col === j;
              return (
                <td key={j} data-proposed={(marks && rowid && marks.cells[String(rowid(i))]?.includes(columns[j]!)) || undefined} data-picked={(picked !== null && picked === columns[j]) || undefined} aria-readonly={(edit && works[j]) ? true : undefined} data-look={looks[j]?.look} data-kind={v === null ? 'null' : typeof v} data-editing={typing || undefined} data-active={active || undefined} aria-label={v === null && !raw && !typing ? 'Empty' : undefined} title={typeof v === 'string' && (v.length > 40 || looks[j]?.look === 'date') ? v.slice(0, 2000) : undefined}
                  tabIndex={edit ? (active ? 0 : -1) : undefined}
                  onMouseDown={edit && !typing ? () => edit.setActive({ row: i, col: j }) : undefined}
                  onDoubleClick={edit && !typing ? () => (works[j] ? edit.openWork?.(columns[j]!) : edit.setEditing({ row: i, col: j })) : undefined}
                  onContextMenu={edit ? (e) => { edit.setActive({ row: i, col: j }); edit.menu(e, i, j); } : undefined}>
                  {typing && links[j] ? <LinkInput database={links[j]!.database} to={links[j]!.to} start={linkId(v)} typed={edit.editing!.typed} steps onDone={(id, byKey, step) => {
                    const on = step ? edit.along({ row: i, col: j }, step, id) : edit.setEditing(null);
                    if (byKey && !on) afterPaint(() => table.current?.querySelector<HTMLElement>('td[tabindex="0"]')?.focus());
                    then(on, id !== undefined && id !== linkId(v) && edit.saveValue ? edit.saveValue(i, j, id) : true);
                  }} /> : typing && choices[j] ? <ChoiceInput start={editText(v)} choices={choices[j]!} typed={edit.editing!.typed} steps onDone={(text, byKey, added, step) => {
                    const on = step ? edit.along({ row: i, col: j }, step, text === null ? undefined : edit.valueOf(j, text)) : edit.setEditing(null);
                    if (byKey && !on) afterPaint(() => table.current?.querySelector<HTMLElement>('td[tabindex="0"]')?.focus());
                    if (text === null) { then(on, true); return; }
                    then(on, (added && edit.addChoice ? edit.addChoice(j, added) : Promise.resolve(true)).then(() => edit.save(i, j, text)));
                  }} /> : typing ? <CellInput start={editText(v)} typed={edit.editing!.typed} steps onDone={(text, byKey, step) => {
                    const on = step ? edit.along({ row: i, col: j }, step, text === null ? undefined : edit.valueOf(j, text)) : edit.setEditing(null);
                    // Finished from the keyboard, the cell keeps focus, so the keys go on working in the grid.
                    if (byKey && !on) afterPaint(() => table.current?.querySelector<HTMLElement>('td[tabindex="0"]')?.focus());
                    then(on, text === null ? true : edit.save(i, j, text));
                  }} /> : links[j] ? <LinkCell link={links[j]!} v={v} /> : (() => { const c = choiceOf(looks[j]?.states ?? choices[j], v); return c ? <ChoiceChip choice={c} /> : raw && v === null ? 'NULL' : looks[j] ? wordsIn(v, looks[j]) : showCellIn(v, decimals[j] ?? 0); })()}
                </td>
              );
            })}</tr>
          ))}
        </tbody>
        {foot}
      </table>
      {after}
    </div>
  );
}
