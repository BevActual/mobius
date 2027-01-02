import { useEffect, useRef, useState } from 'react';
import { isNotesFailure, type DbCell, type DbColumn } from '@mobius/shared';
import { LinkChip, linkId } from './DbLinks';
import { editText } from './db-view';
import type { DatabasesState } from './useDatabases';

export type At = { row: number; col: number };

/** A link column as the grid shows it: the table it points at, and the names of the rows on the page. */
export type GridLink = { database: string; to: string; labels: Readonly<Record<string, string>> };

/** A link cell: the linked row's name as a chip, or its number marked as gone when that row is no longer there. */
export function LinkCell({ link, v }: { link: GridLink; v: DbCell }) {
  if (v === null || v === '') return null;
  const id = linkId(v);
  const label = id !== null ? link.labels[String(id)] : undefined;
  if (id === null) return <LinkChip label={editText(v)} unfound />;
  return label !== undefined ? <LinkChip label={label} /> : <LinkChip label={`#${editText(v)}`} gone />;
}

/** Tab from a cell being typed into: on to the next one, or with Shift back to the one before. */
export type Step = 1 | -1;
/** What a cell's typing needs to go on from cell to cell (the grid); without it, Tab leaves the cell as any field. */
export interface Along {
  /** What was typed to open the cell, which takes the place of what it held. */
  typed?: string | undefined;
  /** Tab goes to the next cell instead of whatever comes after the grid. */
  steps?: boolean;
}

/** One cell being typed into: Enter, Tab or leaving it keeps the text, Escape puts it back. */
export function CellInput({ start, typed, steps, onDone }: Along & { start: string; onDone: (text: string | null, byKey: boolean, step?: Step) => void }) {
  const done = useRef(false);
  const finish = (text: string | null, byKey = false, step?: Step) => { if (!done.current) { done.current = true; onDone(text, byKey, step); } };
  return (
    <input className="db-cell-input" size={1} autoFocus aria-label="Cell value" defaultValue={typed ?? start} onFocus={(e) => { if (typed === undefined) e.currentTarget.select(); else e.currentTarget.setSelectionRange(typed.length, typed.length); }}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); finish(e.currentTarget.value, true); } else if (e.key === 'Tab' && steps) { e.preventDefault(); finish(e.currentTarget.value, true, e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null, true); } }} />
  );
}

export type CellMenu = { x: number; y: number; row: number; col: number };

/** Grey bars the shape of the rows that are coming: loading never shows a spinner. */
export function Loading() {
  return (
    <div className="db-loading" aria-label="Loading rows" role="status">
      {[62, 48, 70, 40, 56, 66, 44, 58].map((w, i) => <span key={i} style={{ '--w': `${w}%` } as React.CSSProperties} />)}
    </div>
  );
}

/** The open table's columns, as the database has them. */
export const columnsOf = (db: DatabasesState): readonly DbColumn[] => db.list.find((d) => d.name === db.open)?.tables.find((t) => t.name === db.table)?.columns ?? [];

export type LinkLabels = Record<string, Record<string, string>>;
/** The names of the rows these rows' link columns point at, by table: read once the rows are here. */
export async function readLabels(name: string, links: readonly (string | undefined)[], rows: readonly DbCell[][]): Promise<LinkLabels> {
  const api = window.mobius.databases;
  const next: LinkLabels = {};
  if (!api?.linkLabels) return next;
  await Promise.all(links.map(async (to, j) => {
    if (!to) return;
    const ids = [...new Set(rows.map((x) => linkId(x[j] ?? null)).filter((id): id is number => id !== null))];
    const got = ids.length ? await api.linkLabels!(name, to, ids) : null;
    next[to] = { ...next[to], ...(got && !isNotesFailure(got) ? got.labels : {}) };
  }));
  return next;
}

/** Each link column of these rows, with the names of the rows it points at; undefined for the other columns. `read` is what the rows came from. */
export function useLinks(db: DatabasesState, columns: readonly string[], rows: readonly DbCell[][], read: unknown): (GridLink | undefined)[] {
  const types = columnsOf(db);
  const to = columns.map((c) => types.find((t) => t.name === c)?.link);
  const [labels, setLabels] = useState<LinkLabels>({});
  useEffect(() => {
    if (!db.open || !read) return undefined;
    let live = true;
    void readLabels(db.open, to, rows).then((got) => { if (live) setLabels(got); });
    return () => { live = false; };
  }, [read, to.join('\n')]); // eslint-disable-line react-hooks/exhaustive-deps
  return to.map((t) => (t && db.open ? { database: db.open, to: t, labels: labels[t] ?? {} } : undefined));
}

/** A link cell's value in words: the linked row's name, or its number when that row is gone. */
export const linkWords = (link: GridLink, v: DbCell): string => link.labels[String(linkId(v))] ?? editText(v);
