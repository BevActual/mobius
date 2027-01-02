import { createContext, useContext, useEffect, useState } from 'react';
import type { DbTurnChange } from '@mobius/shared';
import { useTurnFileChanged } from '../../common/work/liveMarks';
import { RETRY_MS } from '../../review/readBefore';
import { TURN_SHOWN_EVENT } from '../../review/shown-turn';

const short = (name: string) => `“${name.length > 60 ? `${name.slice(0, 59)}…` : name}”`;
const many = (n: number, one: string) => (n === 1 ? `a ${one}` : `${n.toLocaleString()} ${one}s`);

/** What Mobius did to a database, in words: "added “Typing opens Settings” to Findings"; null when its tables and rows are as they were. */
export function databaseChangeSaid(change: DbTurnChange): string | null {
  const rows = (of: { count: number; name: string | null }) => (of.count === 1 && of.name ? short(of.name) : many(of.count, 'row'));
  const parts = [
    ...change.made.map((t) => `made the table ${t.table}`),
    ...change.tables.flatMap((t) => [
      ...(t.was ? [`renamed the table ${t.was} to ${t.table}`] : []),
      ...(t.columns.renamed ? [`renamed the column ${t.columns.renamed[0]} to ${t.columns.renamed[1]} in ${t.table}`] : []),
      ...(t.columns.added.length ? [t.columns.added.length === 1 ? `added the column ${t.columns.added[0]} to ${t.table}` : `added ${t.columns.added.length} columns to ${t.table}`] : []),
      ...(t.columns.gone.length ? [t.columns.gone.length === 1 ? `deleted the column ${t.columns.gone[0]} from ${t.table}` : `deleted ${t.columns.gone.length} columns from ${t.table}`] : []),
      ...(t.added.count ? [`added ${rows(t.added)} to ${t.table}`] : []),
      ...(t.changed.count ? [`changed ${rows(t.changed)} in ${t.table}`] : []),
      ...(t.removed.count ? [`deleted ${rows(t.removed)} from ${t.table}`] : []),
    ]),
    ...change.gone.map((t) => `deleted the table ${t}`),
  ];
  // A long list is not read: the first two, and how many more there are.
  const said = parts.length > 3 ? [...parts.slice(0, 2), `made ${parts.length - 2} more changes`] : parts;
  return said.length === 0 ? null : said.length === 1 ? said[0]! : `${said.slice(0, -1).join(', ')} and ${said.at(-1)}`;
}

/** The marks on the table shown: rows Mobius added, cells it changed in the others (by rowid), and columns it added. */
export interface DbMarks { rows: ReadonlySet<number>; cells: Readonly<Record<string, readonly string[]>>; columns: readonly string[] }
export const NO_MARKS: DbMarks = { rows: new Set(), cells: {}, columns: [] };
export function marksIn(change: DbTurnChange | null, table: string | null): DbMarks {
  const t = change?.tables.find((x) => x.table === table);
  return t ? { rows: new Set(t.added.rows), cells: t.changed.cells, columns: t.columns.added } : NO_MARKS;
}
export const MarksHere = createContext<DbMarks>(NO_MARKS);
export const useMarks = (): DbMarks => useContext(MarksHere);
/** Whether a row, shown as one card, is Mobius's or has a change of its. */
export const isMarked = (marks: DbMarks, rowid: number): boolean => marks.rows.has(rowid) || Boolean(marks.cells[String(rowid)]);

/** What the last turn of `conversation` changed in the database kept in `file`; null until it is known, or when it can't be compared. */
export function useTurnInDatabase(conversation: string | null, file: string | null): DbTurnChange | null {
  const [change, setChange] = useState<DbTurnChange | null>(null);
  const [asked, setAsked] = useState(0);
  const again = () => setAsked((n) => n + 1);
  // At the turn's end as well: read after an earlier call, it is not yet all the turn did.
  useTurnFileChanged(conversation, file, again, true);
  useEffect(() => { window.addEventListener(TURN_SHOWN_EVENT, again); return () => window.removeEventListener(TURN_SHOWN_EVENT, again); }, []);
  useEffect(() => { setChange(null); }, [conversation, file]);
  useEffect(() => {
    if (!conversation || !file || !window.mobius.changes?.database) return undefined;
    let live = true;
    let later: ReturnType<typeof setTimeout> | undefined;
    // The change can be seen a little before the turn's record of it is, so a read that fails is tried once more.
    const read = (last: boolean) => void window.mobius.changes.database!(conversation, file).catch(() => null).then((got) => {
      if (!live) return;
      if (got?.ok) setChange(got);
      else if (last) setChange(null);
      else later = setTimeout(() => read(true), RETRY_MS);
    });
    read(false);
    return () => { live = false; clearTimeout(later); };
  }, [conversation, file, asked]);
  return change;
}
