import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { isNotesFailure, type DbCell, type DbResult } from '@mobius/shared';
import { ContextMenu } from '../../common/basics/ContextMenu';
import { Button, Dialog, UndoToast, useNoSide } from '../../ui';
import { ChoiceChip, choiceColour } from './DbChoices';
import { columnsOf, linkWords, Loading, useLinks, type GridLink } from './DbParts';
import { RecordPanel, RowBeside, type ChosenRow, type RecordRow } from './DbRow';
import { DbTools } from './DbTools';
import { BOARD_ROWS, boardGroupFor, boardLanes, boardQuery, calendarColumnFor, choiceOf, coverColumnFor, dayOf, editText, laneValuesQuery, monthDays, monthOf, showCell, typedValue, withDay } from './db-view';
import { looksOf, stateColumn, titleColumn, wordsIn, type ColumnLook } from './db-look';
import type { DatabasesState } from './useDatabases';

/** The rows' link columns with the names they show, for cards: nothing while the rows are read. */
const NO_ROWS: DbCell[][] = [];
function useCardLinks(db: DatabasesState, got: DbResult | null): (GridLink | undefined)[] {
  const rows = got?.ok ? got.rows : NO_ROWS;
  return useLinks(db, got?.ok ? got.columns : [], rows, got).slice(1);
}
/** The chosen row, for the card beside: null once it is no longer among the rows shown. */
function chosenIn(got: DbResult & { ok: true }, rowid: number | null, looks: readonly ColumnLook[], picture?: string): ChosenRow | null {
  const at = rowid === null ? -1 : got.rows.findIndex((r) => Number(r[0]) === rowid);
  return at < 0 ? null : { rowid: rowid!, at, columns: got.columns.slice(1), values: got.rows[at]!.slice(1), looks, picture };
}

/** What a card says of its row under the title: states and dates as they are, other values after their column's name. */
function CardFields({ columns, looks, row, fields, links = [] }: { columns: readonly string[]; looks: readonly ColumnLook[]; row: readonly DbCell[]; fields: readonly number[]; links?: readonly (GridLink | undefined)[] }) {
  const desk = useNoSide();
  // With the Desk on the rest is beside the card once it is chosen: one line says who or what it goes with, and when.
  if (desk) {
    const words = (j: number) => (links[j] ? linkWords(links[j]!, row[j]!) : wordsIn(row[j]!, looks[j]));
    const full = fields.filter((j) => row[j] !== null && row[j] !== undefined && row[j] !== '');
    const first = full.find((j) => links[j] || (looks[j]?.look === 'plain' && typeof row[j] === 'string'));
    const day = full.find((j) => looks[j]?.look === 'date');
    const said = [first, day].filter((j): j is number => j !== undefined).map(words).join(', ');
    return said ? <span className="db-card-line">{said}</span> : null;
  }
  const has = fields.filter((j) => row[j] !== null && row[j] !== undefined && row[j] !== '');
  const marks = has.filter((j) => looks[j]?.look === 'state' || looks[j]?.look === 'date');
  return (
    <>
      {has.filter((j) => !marks.includes(j)).map((j) => <span key={j} className="db-card-field"><span>{columns[j]}</span> <span>{wordsIn(row[j]!, looks[j])}</span></span>)}
      {marks.length > 0 && (
        <span className="db-card-marks">
          {marks.map((j) => { const c = choiceOf(looks[j]?.states, row[j]!); return c ? <ChoiceChip key={j} choice={c} /> : <span key={j} className="db-card-date" title={`${columns[j]}: ${editText(row[j]!)}`}>{wordsIn(row[j]!, looks[j])}</span>; })}
        </span>
      )}
    </>
  );
}

/** Board: the table's rows as cards in lanes, one lane for each value of a column; dragging a card to a lane sets it. */
export function BoardView({ db, onEmail }: { db: DatabasesState; onEmail?: ((to: string) => void) | undefined }) {
  const [got, setGot] = useState<DbResult | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; row: number } | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const types = columnsOf(db);
  const desk = useNoSide();
  const [chosen, setChosen] = useState<number | null>(null);
  const names = types.map((t) => t.name);
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api || !db.open || !db.table) return undefined;
    let live = true;
    void api.query(db.open, boardQuery({ name: db.table, columns: types }, names, db.browse)).then((r) => { if (live) setGot(r); });
    return () => { live = false; };
  }, [db.open, db.table, db.rows, db.browse.filter, JSON.stringify(db.browse.where)]); // eslint-disable-line react-hooks/exhaustive-deps
  const links = useCardLinks(db, got);
  // Every value the grouping column holds in the whole table, so each keeps its lane while conditions hide its cards.
  const [known, setKnown] = useState<{ group: string; values: DbCell[] } | null>(null);
  // With no group picked, a pick-list column groups the board, as Airtable's Kanban does with a single select.
  const pickList = types.find((t) => t.choices?.length)?.name ?? null;
  // Else a column of states does, and only then the first whose values repeat.
  const states = got?.ok ? stateColumn(looksOf(got.columns.slice(1), types, got.rows.map((r) => r.slice(1)))) : -1;
  const byState = got?.ok && states >= 0 ? got.columns[states + 1]! : null;
  const shownGroup = got?.ok ? (db.prefs.group && got.columns.includes(db.prefs.group) ? db.prefs.group : pickList ?? byState ?? boardGroupFor(types, got.rows.map((r) => r.slice(1)))) : null;
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api || !db.open || !db.table || !shownGroup) return undefined;
    let live = true;
    const group = shownGroup;
    void api.query(db.open, laneValuesQuery({ name: db.table, columns: types }, group)).then((r) => { if (live && r.ok) setKnown({ group, values: r.rows.map((x) => x[0] ?? null) }); });
    return () => { live = false; };
  }, [db.open, db.table, shownGroup, db.rows]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!got) return <><DbTools db={db} /><Loading /></>;
  if (!got.ok) return <><DbTools db={db} /><p className="db-error" role="alert">This table can’t be shown as a board: {got.message}</p></>;
  const columns = got.columns.slice(1);
  const rows = got.rows.map((r) => r.slice(1));
  const rowid = (i: number) => Number(got.rows[i]?.[0]);
  const group = db.prefs.group && columns.includes(db.prefs.group) ? db.prefs.group : pickList ?? byState ?? boardGroupFor(types, rows);
  const looks = looksOf(columns, types, rows);
  const g = group ? columns.indexOf(group) : -1;
  const laneChoices = group ? types.find((t) => t.name === group)?.choices : undefined;
  const lanes = g >= 0 ? boardLanes(rows, g, [...(laneChoices ?? []).map((c) => c.name), ...(known?.group === group ? known.values : [])], (laneChoices ?? looks[g]?.states)?.map((c) => c.name)) : [];
  // A card's title is its first text column (not the key, not the grouping); a few more fields go under it.
  const titleCol = titleColumn(columns, types, [g]);
  const extra = columns.map((_, j) => j).filter((j) => j !== g && j !== titleCol && !/^id$/i.test(columns[j]!)).slice(0, 4);
  const toneOf = (v: DbCell) => { const c = choiceOf(looks[g]?.states ?? laneChoices, v); return c ? ({ '--choice': choiceColour(c.colour) } as CSSProperties) : undefined; };
  const laneName = (v: DbCell) => (v === null ? 'Empty' : links[g] ? linkWords(links[g]!, v) : showCell(v));
  // Cards of a column that works itself out go where it says: they are not moved by hand.
  const fixed = Boolean(types.find((t) => t.name === group)?.works);
  const move = (i: number, to: DbCell) => { if (group && !fixed && rows[i] && rows[i]![g] !== to) void db.setCell(rowid(i), group, rows[i]![g] ?? null, to); };
  const addCard = async (to: DbCell) => {
    const id = await db.addRow();
    if (id !== null && group && !fixed && to !== null) await db.setCell(id, group, null, to);
    if (id !== null) setChosen(id);
  };
  return (
    <>
      <DbTools db={db} by={{ label: 'Group by', value: group, columns, none: false, pick: (c) => db.setGroup(c || null) }} />
      {desk && <RowBeside named db={db} onEmail={onEmail} row={chosenIn(got, chosen, looks)} />}
      <div className="db-board" aria-label="Board">
        {lanes.length === 0 && <div className="db-empty"><p>{rows.length === 0 ? 'No rows yet.' : 'Pick a column to group by.'}</p></div>}
        {lanes.map((lane, li) => (
          <section key={li} className="db-lane" data-tone={toneOf(lane.value) ? true : undefined} style={toneOf(lane.value)} aria-label={`${laneName(lane.value)}, ${lane.rows.length}`} data-over={over === li || undefined}
            onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-mobius-row')) { e.preventDefault(); setOver(li); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={(e) => { e.preventDefault(); setOver(null); const i = Number(e.dataTransfer.getData('application/x-mobius-row')); if (Number.isInteger(i)) move(i, lane.value); }}>
            <header className="db-lane-head">{(() => { const c = choiceOf(looks[g]?.states ?? laneChoices, lane.value); return c ? <span className="db-lane-name"><ChoiceChip choice={c} /></span> : <span className="db-lane-name" data-empty={lane.value === null || undefined}>{laneName(lane.value)}</span>; })()}<span className="db-count">{lane.rows.length}</span></header>
            <ul className="db-cards">
              {lane.rows.map((i) => (
                <li key={rowid(i)}>
                  <button type="button" className="db-card" draggable={!fixed} data-chosen={(desk && chosen === rowid(i)) || undefined} onClick={desk ? () => setChosen(rowid(i)) : undefined} aria-label={titleCol >= 0 ? showCell(rows[i]![titleCol] ?? null) || 'Untitled' : `Row ${i + 1}`}
                    onDragStart={(e) => { e.dataTransfer.setData('application/x-mobius-row', String(i)); e.dataTransfer.effectAllowed = 'move'; }}
                    onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, row: i }); }}
                    onKeyDown={(e) => { if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') { e.preventDefault(); const b = e.currentTarget.getBoundingClientRect(); setMenu({ x: b.left + 8, y: b.bottom, row: i }); } }}>
                    <span className="db-card-title">{titleCol >= 0 ? showCell(rows[i]![titleCol] ?? null) || 'Untitled' : `Row ${i + 1}`}</span>
                    <CardFields columns={columns} looks={looks} row={rows[i]!} fields={extra} links={links} />
                  </button>
                </li>
              ))}
            </ul>
            {db.editable && <button type="button" className="db-lane-add" onClick={() => void addCard(lane.value)}>Add card</button>}
          </section>
        ))}
      </div>
      {got.rows.length >= BOARD_ROWS && <p className="db-status">The board shows the first {BOARD_ROWS.toLocaleString()} rows. Add a condition to see others.</p>}
      {menu && !fixed && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label="Move card" onClose={() => setMenu(null)}
          items={lanes.filter((l) => l.value !== (rows[menu.row]?.[g] ?? null)).map((l) => ({ label: `Move to ${laneName(l.value)}`, run: () => move(menu.row, l.value) }))} />,
        document.body,
      )}
    </>
  );
}

/** This day, as the calendar's squares are named. */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Gallery: a card to a row, as Airtable's and Notion's galleries: its picture on top, its title and a few fields under it. */
export function GalleryView({ db, onEmail }: { db: DatabasesState; onEmail?: ((to: string) => void) | undefined }) {
  const [got, setGot] = useState<DbResult | null>(null);
  const [covers, setCovers] = useState<{ key: string; urls: Record<string, string> }>({ key: '', urls: {} });
  const undo = db.undo && db.undo.db === db.open && db.undo.table === db.table ? db.undo : null;
  const types = columnsOf(db);
  const desk = useNoSide();
  const [chosen, setChosen] = useState<number | null>(null);
  const names = types.map((t) => t.name);
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api || !db.open || !db.table) return undefined;
    let live = true;
    void api.query(db.open, boardQuery({ name: db.table, columns: types }, names, db.browse)).then((r) => { if (live) setGot(r); });
    return () => { live = false; };
  }, [db.open, db.table, db.rows, db.browse.filter, JSON.stringify(db.browse.where)]); // eslint-disable-line react-hooks/exhaustive-deps
  const links = useCardLinks(db, got);
  const columns = got?.ok ? got.columns.slice(1) : [];
  const rows = got?.ok ? got.rows.map((r) => r.slice(1)) : [];
  const rowid = (i: number) => Number(got?.ok ? got.rows[i]?.[0] : NaN);
  const cover = db.prefs.cover === '' ? null : db.prefs.cover && columns.includes(db.prefs.cover) ? db.prefs.cover : coverColumnFor(types, rows);
  const coverKey = got?.ok && cover ? `${db.open}/${db.table}/${cover}/${got.rows.map((r) => r[0]).join(',')}` : '';
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api?.covers || !db.open || !db.table || !cover || !got?.ok) return undefined;
    let live = true;
    const key = coverKey;
    const ids = got.rows.map((r) => Number(r[0])).filter(Number.isInteger).slice(0, 200);
    void api.covers(db.open, db.table, cover, ids).then((r) => { if (live && !isNotesFailure(r)) setCovers({ key, urls: r.covers }); });
    return () => { live = false; };
  }, [coverKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!got) return <><DbTools db={db} /><Loading /></>;
  if (!got.ok) return <><DbTools db={db} /><p className="db-error" role="alert">This table can’t be shown as a gallery: {got.message}</p></>;
  const c = cover ? columns.indexOf(cover) : -1;
  const titleCol = titleColumn(columns, types, [c]);
  const looks = looksOf(columns, types, rows);
  const extra = columns.map((_, j) => j).filter((j) => j !== c && j !== titleCol && !/^id$/i.test(columns[j]!)).slice(0, 5);
  const title = (i: number) => (titleCol >= 0 ? showCell(rows[i]![titleCol] ?? null) : '') || 'Untitled';
  const urls = covers.key === coverKey ? covers.urls : {};
  const typeOf = (x: string) => types.find((t) => t.name === x)?.type ?? '';
  const at = chosen === null ? -1 : rows.findIndex((_, i) => rowid(i) === chosen);
  const shownRow: RecordRow | null = at >= 0 && !desk ? {
    key: `${db.table}:${chosen}`, at, columns, values: rows[at]!,
    fixed: columns.map((x) => Boolean(types.find((t) => t.name === x)?.works)),
    save: db.editable ? (j, text) => void db.setCell(chosen!, columns[j]!, rows[at]![j] ?? null, typedValue(text, typeOf(columns[j]!))) : undefined,
  } : null;
  return (
    <>
      <DbTools db={db} by={{ label: 'Pictures from', value: cover, columns, none: true, pick: db.setCover }} />
      {desk && <RowBeside named db={db} onEmail={onEmail} row={chosenIn(got, chosen, looks, urls[String(chosen)])} />}
      <div className="db-gallery" aria-label="Gallery">
        {rows.length === 0 && <div className="db-empty"><p>No rows yet.</p></div>}
        <ul className="db-gallery-cards">
          {rows.map((r, i) => {
            const url = urls[String(rowid(i))];
            return (
              <li key={rowid(i)}>
                <button type="button" className="db-gallery-card" data-chosen={(desk && chosen === rowid(i)) || undefined} aria-label={title(i)} onClick={() => setChosen(rowid(i))}>
                  {cover && <span className="db-gallery-cover" data-empty={!url || undefined}>{url ? <img src={url} alt="" draggable={false} /> : null}</span>}
                  <span className="db-card-title">{title(i)}</span>
                  <CardFields columns={columns} looks={looks} row={r} fields={extra} links={links} />
                </button>
              </li>
            );
          })}
          {db.editable && <li><button type="button" className="db-gallery-add" onClick={() => void db.addRow().then((id) => { if (id !== null) setChosen(id); })}>Add a row</button></li>}
        </ul>
      </div>
      {shownRow && (
        <Dialog open onOpenChange={(o) => { if (!o) setChosen(null); }} title={title(at)} className="db-gallery-record"
          actions={<Button kind="primary" onClick={() => setChosen(null)}>Done</Button>}>
          {urls[String(chosen)] && <img className="db-gallery-picture" src={urls[String(chosen)]} alt="" />}
          <RecordPanel row={shownRow} />
        </Dialog>
      )}
      {undo && <UndoToast text={undo.label} onUndo={() => void db.undoLast()} onDismiss={() => db.setUndo(null)} />}
      {got.rows.length >= BOARD_ROWS && <p className="db-status">The gallery shows the first {BOARD_ROWS.toLocaleString()} rows. Add a condition to see others.</p>}
    </>
  );
}

/**
 * Calendar: the table's rows on a month, by a column of dates, as Airtable's and Notion's calendar views. A card dragged
 * to another day moves its date there (keeping its time); + on a day adds a row on it.
 */
export function CalendarView({ db, onEmail }: { db: DatabasesState; onEmail?: ((to: string) => void) | undefined }) {
  const [got, setGot] = useState<DbResult | null>(null);
  const [month, setMonth] = useState<{ year: number; month: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const undo = db.undo && db.undo.db === db.open && db.undo.table === db.table ? db.undo : null;
  const types = columnsOf(db);
  const desk = useNoSide();
  const [chosen, setChosen] = useState<number | null>(null);
  const names = types.map((t) => t.name);
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api || !db.open || !db.table) return undefined;
    let live = true;
    void api.query(db.open, boardQuery({ name: db.table, columns: types }, names, db.browse)).then((r) => { if (live) setGot(r); });
    return () => { live = false; };
  }, [db.open, db.table, db.rows, db.browse.filter, JSON.stringify(db.browse.where)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!got) return <><DbTools db={db} /><Loading /></>;
  if (!got.ok) return <><DbTools db={db} /><p className="db-error" role="alert">This table can’t be shown on a calendar: {got.message}</p></>;
  const columns = got.columns.slice(1);
  const rows = got.rows.map((r) => r.slice(1));
  const rowid = (i: number) => Number(got.rows[i]?.[0]);
  const dateCol = db.prefs.dateCol && columns.includes(db.prefs.dateCol) ? db.prefs.dateCol : calendarColumnFor(types, rows);
  const d = dateCol ? columns.indexOf(dateCol) : -1;
  const titleCol = titleColumn(columns, types, [d]);
  // A row's state, when the table has one, colors its card.
  const looks = looksOf(columns, types, rows);
  const s = stateColumn(looks);
  const toneOf = (i: number) => { const c = s >= 0 ? choiceOf(looks[s]!.states, rows[i]![s] ?? null) : null; return c ? { name: c.name, style: { '--choice': choiceColour(c.colour) } as CSSProperties } : null; };
  const title = (i: number) => (titleCol >= 0 ? showCell(rows[i]![titleCol] ?? null) : '') || 'Untitled';
  const byDay = new Map<string, number[]>();
  let undated = 0;
  rows.forEach((r, i) => { const day = d >= 0 ? dayOf(r[d] ?? null)?.day : undefined; if (day) byDay.set(day, [...(byDay.get(day) ?? []), i]); else undated++; });
  // The month shown: as chosen, else this month when it has rows (or nothing does), else the month of the first dated row.
  const now = today();
  const firstDay = [...byDay.keys()].sort()[0];
  const shown = month ?? (firstDay && ![...byDay.keys()].some((k) => k.slice(0, 7) === now.slice(0, 7)) ? monthOf(firstDay) : monthOf(now));
  const key = `${shown.year}-${String(shown.month + 1).padStart(2, '0')}`;
  const days = monthDays(shown.year, shown.month);
  const label = new Date(shown.year, shown.month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const fixed = Boolean(types.find((t) => t.name === dateCol)?.works);
  const moveTo = (i: number, day: string) => { if (dateCol && !fixed && rows[i]) { const was = rows[i]![d] ?? null; const to = withDay(was, day); if (to !== was) void db.setCell(rowid(i), dateCol, was, to); } };
  const addOn = async (day: string) => { const id = await db.addRow(); if (id !== null && dateCol) await db.setCell(id, dateCol, null, day); if (id !== null) setChosen(id); };
  return (
    <>
      <DbTools db={db} by={{ label: 'Dates from', value: dateCol, columns, none: !dateCol, pick: (c) => db.setDateCol(c || null) }} />
      {desk && <RowBeside named db={db} onEmail={onEmail} row={chosenIn(got, chosen, looks)} />}
      <div className="db-calendar" aria-label="Calendar">
        <header className="db-cal-head">
          <button type="button" className="strip-btn" aria-label="Previous month" onClick={() => setMonth(monthOf(`${key}-01`, -1))}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5" /></svg></button>
          <button type="button" className="db-cal-today" onClick={() => setMonth(monthOf(now))}>Today</button>
          <button type="button" className="strip-btn" aria-label="Next month" onClick={() => setMonth(monthOf(`${key}-01`, 1))}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5" /></svg></button>
          <h2 className="db-cal-month">{label}</h2>
          {undated > 0 && <span className="db-status">{undated === 1 ? '1 row has' : `${undated} rows have`} no date{dateCol ? ` in ${dateCol}` : ''}</span>}
        </header>
        {d < 0 ? <div className="db-empty"><p>Pick the column that holds dates.</p></div> : (
          <div className="db-cal-grid" role="grid" aria-label={label}>
            {WEEKDAYS.map((w) => <div key={w} className="db-cal-weekday" role="columnheader">{w}</div>)}
            {days.map((day) => {
              const here = byDay.get(day) ?? [];
              const n = Number(day.slice(8));
              return (
                <div key={day} role="gridcell" aria-label={`${day}, ${here.length === 1 ? '1 row' : `${here.length} rows`}`} className="db-cal-day" data-other={day.slice(0, 7) !== key || undefined} data-today={day === now || undefined} data-over={over === day || undefined}
                  onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-mobius-row')) { e.preventDefault(); setOver(day); } }}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
                  onDrop={(e) => { e.preventDefault(); setOver(null); const i = Number(e.dataTransfer.getData('application/x-mobius-row')); if (Number.isInteger(i)) moveTo(i, day); }}>
                  <div className="db-cal-date"><span>{n}</span>{db.editable && !fixed && <button type="button" className="db-cal-add" aria-label={`Add a row on ${day}`} title="Add a row on this day" onClick={() => void addOn(day)}>+</button>}</div>
                  <ul className="db-cal-cards">
                    {here.map((i) => (
                      <li key={rowid(i)}>
                        <button type="button" className="db-cal-card" data-chosen={(desk && chosen === rowid(i)) || undefined} onClick={desk ? () => setChosen(rowid(i)) : undefined} draggable={!fixed} data-tone={toneOf(i) ? true : undefined} style={toneOf(i)?.style} title={[title(i), toneOf(i)?.name].filter(Boolean).join(', ')}
                          onDragStart={(e) => { e.dataTransfer.setData('application/x-mobius-row', String(i)); e.dataTransfer.effectAllowed = 'move'; }}>{title(i)}</button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {undo && <UndoToast text={undo.label} onUndo={() => void db.undoLast()} onDismiss={() => db.setUndo(null)} />}
      {got.rows.length >= BOARD_ROWS && <p className="db-status">The calendar shows the first {BOARD_ROWS.toLocaleString()} rows. Add a condition to see others.</p>}
    </>
  );
}
