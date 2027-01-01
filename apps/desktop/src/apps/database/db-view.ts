import type { DbCell, DbChoice, DbColumn, DbSavedView } from '@mobius/shared';

/** A table or column name as SQL: in double quotes, any inside doubled. */
export const quoteIdent = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/** The query a table opens with: its first rows. */
export const tableQuery = (table: string): string => `SELECT * FROM ${quoteIdent(table)} LIMIT 100;`;

/** A cell as shown: nothing when it is empty (SQL's results say NULL), numbers as they are, text on one line. */
export function showCell(v: DbCell): string {
  if (v === null) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6);
  return v.length > 300 ? `${v.slice(0, 300)}…` : v;
}

/** The rows as CSV, to copy or keep elsewhere. */
export function toCsv(columns: string[], rows: DbCell[][]): string {
  const field = (v: DbCell) => {
    const s = v === null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map(field).join(','), ...rows.map((r) => r.map(field).join(','))].join('\n');
}

/** A sheet's worked-out values as CSV for a table: the rows and columns that hold something, the first row as names. */
export function sheetToCsv(values: string[][]): string {
  const rows = values.map((r) => r.map((v) => v ?? ''));
  let height = rows.length;
  while (height > 0 && rows[height - 1]!.every((v) => v.trim() === '')) height--;
  const width = Math.max(0, ...rows.slice(0, height).map((r) => { let w = r.length; while (w > 0 && r[w - 1]!.trim() === '') w--; return w; }));
  return toCsv(rows[0]?.slice(0, width).map((v, i) => v || `column_${i + 1}`) ?? [], rows.slice(1, height).map((r) => Array.from({ length: width }, (_, i) => r[i] ?? '')));
}

/** A table name from a file's name: without its extension, only the letters, digits and gaps a name needs. */
export function tableNameFor(file: string): string {
  const base = file.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().replace(/\s+/g, '_').slice(0, 60);
  return base || 'imported';
}

/** A database name from what was typed: letters, digits, spaces, dashes and underscores. */
export function databaseNameFor(typed: string): string {
  return typed.replace(/[^\p{L}\p{N} _-]+/gu, '').replace(/\s+/g, ' ').trim().replace(/^-+/, '').slice(0, 60);
}

/** A typed name that may say a folder first (`Team/Leads`): the folder and the name, each made safe. */
export function databasePlaceFor(typed: string): string {
  const at = typed.indexOf('/');
  if (at < 0) return databaseNameFor(typed);
  const [folder, name] = [databaseNameFor(typed.slice(0, at)), databaseNameFor(typed.slice(at + 1))];
  return folder && name ? `${folder}/${name}` : name;
}

/** A database's name as lists show it: `Team / Leads`, and only `Leads` for one in a folder of its own name (as Share… makes). */
export function databaseLabel(name: string): string {
  const at = name.indexOf('/');
  return at < 0 ? name : name.slice(0, at) === name.slice(at + 1) ? name.slice(at + 1) : `${name.slice(0, at)} / ${name.slice(at + 1)}`;
}

/** The file a database is kept in, in the workspace. */
export const databaseFile = (name: string, list?: boolean): string => `databases/${name}.${list ? 'list.json' : 'sqlite'}`;

/** A database's name from its file's path inside databases/ (`Trips.sqlite`, `Team/Leads.list.json`, or its links or worked-out columns, kept beside it), or null for another file. */
export function databaseOfFile(rest: string): string | null {
  const m = /^((?:[^/.][^/]*\/)?[^/.][^/]*?)\.(?:sqlite|(?:list|links|works)\.json)$/i.exec(rest);
  return m ? m[1]! : null;
}

/** Whether a statement only reads, by its first word: such statements are safe to run again on their own. */
export const isReading = (sql: string): boolean => /^\s*(select|with|pragma\s+table_info|explain)\b/i.test(sql.replace(/^\s*--.*$/gm, ''));

/** The last statements run in a database, newest first, kept per device. */
const historyKey = (db: string) => `mobius.database.history.${db}`;
export function queryHistory(db: string): string[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(historyKey(db)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 20) : [];
  } catch { return []; }
}
export function rememberQuery(db: string, sql: string): string[] {
  const next = [sql.trim(), ...queryHistory(db).filter((q) => q !== sql.trim())].slice(0, 20);
  try { window.localStorage.setItem(historyKey(db), JSON.stringify(next)); } catch { /* Not kept. */ }
  return next;
}

/** Text as an SQL string: in single quotes, any inside doubled. */
export const sqlString = (text: string): string => `'${text.replace(/'/g, "''")}'`;

/** A condition on one column, as Airtable's filters have them; all of a view's conditions must hold. */
export type CondOp = 'contains' | 'lacks' | 'is' | 'isNot' | 'gt' | 'lt' | 'empty' | 'filled';
export interface Cond { column: string; op: CondOp; value: string }
export const COND_OPS: readonly { op: CondOp; name: string; needsValue: boolean }[] = [
  { op: 'contains', name: 'contains', needsValue: true },
  { op: 'lacks', name: 'does not contain', needsValue: true },
  { op: 'is', name: 'is', needsValue: true },
  { op: 'isNot', name: 'is not', needsValue: true },
  { op: 'gt', name: 'is more than', needsValue: true },
  { op: 'lt', name: 'is less than', needsValue: true },
  { op: 'empty', name: 'is empty', needsValue: false },
  { op: 'filled', name: 'is not empty', needsValue: false },
];
/** A value typed into a condition, as SQL: a number when it reads as one, so 9 < 40 compares as numbers. */
const condValue = (v: string): string => { const t = v.trim(); return t !== '' && Number.isFinite(Number(t)) ? String(Number(t)) : sqlString(v); };
/** One condition as SQL; a condition still being typed (no value yet) holds for every row. */
export function condSql(c: Cond): string | null {
  const col = quoteIdent(c.column);
  const text = `lower(CAST(${col} AS TEXT))`;
  const needs = COND_OPS.find((o) => o.op === c.op)?.needsValue ?? true;
  if (needs && c.value.trim() === '') return null;
  // A day compares by the day alone, also where the column keeps a time after it.
  const isDay = /^\d{4}-\d{2}-\d{2}$/.test(c.value.trim());
  const day = `substr(CAST(${col} AS TEXT), 1, 10)`;
  if (isDay && c.op === 'is') return `${day} = ${sqlString(c.value.trim())}`;
  if (isDay && c.op === 'isNot') return `(${col} IS NULL OR ${day} <> ${sqlString(c.value.trim())})`;
  if (isDay && (c.op === 'gt' || c.op === 'lt')) return `(${day} ${c.op === 'gt' ? '>' : '<'} ${sqlString(c.value.trim())} AND ${col} <> '')`;
  switch (c.op) {
    case 'contains': return `instr(${text}, ${sqlString(c.value.trim().toLowerCase())}) > 0`;
    case 'lacks': return `(${col} IS NULL OR instr(${text}, ${sqlString(c.value.trim().toLowerCase())}) = 0)`;
    case 'is': return `(${col} = ${condValue(c.value)} OR ${text} = ${sqlString(c.value.trim().toLowerCase())})`;
    case 'isNot': return `(${col} IS NULL OR NOT (${col} = ${condValue(c.value)} OR ${text} = ${sqlString(c.value.trim().toLowerCase())}))`;
    case 'gt': return `${col} > ${condValue(c.value)}`;
    case 'lt': return `${col} < ${condValue(c.value)}`;
    case 'empty': return `(${col} IS NULL OR CAST(${col} AS TEXT) = '')`;
    case 'filled': return `(${col} IS NOT NULL AND CAST(${col} AS TEXT) <> '')`;
  }
  return null;
}

/** How the Data view shows a table: sorted by a column or not, filtered by words in any column and by conditions, and which page. */
export interface Browse { sort: { column: string; desc: boolean } | null; filter: string; page: number; where?: readonly Cond[] }
export const FIRST_BROWSE: Browse = { sort: null, filter: '', page: 0 };
/** Rows on each page of the Data view. */
export const PAGE_ROWS = 100;

/** The rows where any column holds the words, ignoring case, and every condition holds; nothing when neither asks anything. */
function whereFilter(columns: readonly string[], filter: string, where: readonly Cond[] = []): string {
  const words = filter.trim().toLowerCase();
  const any = words && columns.length > 0 ? columns.map((c) => `instr(lower(CAST(${quoteIdent(c)} AS TEXT)), ${sqlString(words)}) > 0`).join(' OR ') : '';
  // A condition on a column the table no longer has (renamed or deleted) is left out.
  const conds = where.filter((c) => columns.length === 0 || columns.includes(c.column)).map(condSql).filter((x): x is string => x !== null);
  if (conds.length === 0) return any ? ` WHERE ${any}` : '';
  return ` WHERE ${[...(any ? [`(${any})`] : []), ...conds].join(' AND ')}`;
}

/** A table to read from: by name, or with its columns when some of them work themselves out. */
export type Source = string | { name: string; columns: readonly DbColumn[] };
/** What to read FROM. Columns that work themselves out are worked out inside, so sorting and conditions see them as any other. */
function fromSql(t: Source, withRowid = false): string {
  if (typeof t === 'string') return quoteIdent(t);
  if (!t.columns.some((c) => c.works)) return quoteIdent(t.name);
  const columns = t.columns.map((c) => (c.works ? `${c.works.sql ?? 'NULL'} AS ${quoteIdent(c.name)}` : quoteIdent(c.name)));
  return `(SELECT ${withRowid ? `rowid AS ${quoteIdent(ROWID)}, ` : ''}${columns.join(', ')} FROM ${quoteIdent(t.name)})`;
}
/** Every column of a table, each row's rowid first when asked for. */
const allFrom = (t: Source, withRowid: boolean): string => {
  const from = fromSql(t, withRowid);
  return `SELECT ${withRowid && !from.startsWith('(') ? `rowid AS ${quoteIdent(ROWID)}, ` : ''}* FROM ${from}`;
};

/** A thousand rows of a table, every column, from `offset`. */
export const pageQuery = (table: Source, offset: number): string => `${allFrom(table, false)} LIMIT 1000 OFFSET ${offset}`;

/** The statement for one page of the Data view. */
export function browseQuery(table: Source, columns: readonly string[], b: Browse, withRowid = false): string {
  const order = b.sort ? ` ORDER BY ${quoteIdent(b.sort.column)} ${b.sort.desc ? 'DESC' : 'ASC'}` : '';
  return `${allFrom(table, withRowid)}${whereFilter(columns, b.filter, b.where)}${order} LIMIT ${PAGE_ROWS} OFFSET ${b.page * PAGE_ROWS}`;
}

/** The hidden first column of the Data view's rows when they can be changed: each row's rowid, to say which row. */
export const ROWID = '__mobius_rowid';

/** A value as SQL: NULL, a number as it is, or text in quotes. */
export const sqlLiteral = (v: DbCell): string => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : sqlString(v));

/** What was typed into a cell, as the value to keep: a number in a column of numbers, nothing when a number column is emptied, else the text. */
export function typedValue(text: string, type: string): DbCell {
  if (!/int|real|floa|doub|num|dec/i.test(type)) return text;
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t.replace(/,/g, ''));
  return Number.isFinite(n) && /^[-+]?[\d,]*\.?\d+(e[-+]?\d+)?$/i.test(t) ? n : text;
}

/** A cell as it is typed into: NULL as nothing, numbers in full. */
export const editText = (v: DbCell): string => (v === null ? '' : String(v));

export const updateCellSql = (table: string, column: string, rowid: number, v: DbCell): string => `UPDATE ${quoteIdent(table)} SET ${quoteIdent(column)} = ${sqlLiteral(v)} WHERE rowid = ${rowid}`;
export const deleteRowSql = (table: string, rowid: number): string => `DELETE FROM ${quoteIdent(table)} WHERE rowid = ${rowid}`;
/** A new row: defaults everywhere, except a column that needs a value and has no default, which starts empty (or 0). */
export function addRowSql(table: string, needed: readonly { name: string; type: string }[] = []): string {
  if (needed.length === 0) return `INSERT INTO ${quoteIdent(table)} DEFAULT VALUES`;
  const blank = (type: string) => (/int|real|floa|doub|num|dec/i.test(type) ? '0' : "''");
  return `INSERT INTO ${quoteIdent(table)} (${needed.map((c) => quoteIdent(c.name)).join(', ')}) VALUES (${needed.map((c) => blank(c.type)).join(', ')})`;
}
/** A deleted row put back as it was, at its rowid. */
export const restoreRowSql = (table: string, rowid: number, columns: readonly string[], values: readonly DbCell[]): string =>
  `INSERT INTO ${quoteIdent(table)} (rowid, ${columns.map(quoteIdent).join(', ')}) VALUES (${rowid}, ${values.map(sqlLiteral).join(', ')})`;

/** How many rows the Data view's filter keeps. */
export function countQuery(table: Source, columns: readonly string[], filter: string, where: readonly Cond[] = []): string {
  const which = whereFilter(columns, filter, where);
  // Counting every row needs nothing worked out.
  return `SELECT count(*) FROM ${which || typeof table === 'string' ? fromSql(table) : quoteIdent(table.name)}${which}`;
}

/** What a column's summary shows, under the grid: over every row the filter keeps, not only this page. */
export type Summary = 'none' | 'count' | 'filled' | 'unique' | 'sum' | 'average' | 'min' | 'max';
export const SUMMARIES: readonly { id: Summary; name: string; numbers?: boolean }[] = [
  { id: 'none', name: 'None' },
  { id: 'filled', name: 'Filled' },
  { id: 'unique', name: 'Unique' },
  { id: 'sum', name: 'Sum', numbers: true },
  { id: 'average', name: 'Average', numbers: true },
  { id: 'min', name: 'Smallest', numbers: true },
  { id: 'max', name: 'Largest', numbers: true },
];
const summarySql = (column: string, s: Summary): string => {
  const c = quoteIdent(column);
  switch (s) {
    case 'filled': return `count(NULLIF(CAST(${c} AS TEXT), ''))`;
    case 'unique': return `count(DISTINCT ${c})`;
    case 'sum': return `total(${c})`;
    case 'average': return `avg(${c})`;
    case 'min': return `min(${c})`;
    case 'max': return `max(${c})`;
    default: return 'NULL';
  }
};
/** One row: each picked column's summary, in the order given, over the rows the Data view's filter keeps. */
export function summaryQuery(table: Source, columns: readonly string[], b: Browse, picks: readonly { column: string; summary: Summary }[]): string | null {
  const shown = picks.filter((p) => p.summary !== 'none');
  if (shown.length === 0) return null;
  return `SELECT ${shown.map((p) => summarySql(p.column, p.summary)).join(', ')} FROM ${fromSql(table)}${whereFilter(columns, b.filter, b.where)}`;
}

/** A click on a column's heading: sort up by it, then down, then not at all. */
export function nextSort(now: Browse['sort'], column: string): Browse['sort'] {
  if (now?.column !== column) return { column, desc: false };
  return now.desc ? null : { column, desc: true };
}

/** The line under the Data view: which rows of how many are shown. */
export function pageLine(page: number, shown: number, total: number | null, filtered: boolean): string {
  const of = total === null ? '' : ` of ${total.toLocaleString()}`;
  if (shown === 0) return filtered ? 'No rows match' : 'No rows yet';
  const first = page * PAGE_ROWS + 1;
  const what = total === 1 ? 'row' : 'rows';
  return shown === total ? `${shown.toLocaleString()} ${what}${filtered ? (shown === 1 ? ' matches' : ' match') : ''}` : `${first.toLocaleString()}–${(first + shown - 1).toLocaleString()}${of} ${what}`;
}

export const renameTableSql = (from: string, to: string): string => `ALTER TABLE ${quoteIdent(from)} RENAME TO ${quoteIdent(to)}`;
export const dropTableSql = (table: string): string => `DROP TABLE ${quoteIdent(table)}`;
/** A table's columns as SQLite keeps them: name, type, whether a value is needed, the default, and the key. */
export const structureQuery = (table: string): string => `SELECT name, type, "notnull", dflt_value, pk FROM pragma_table_info(${sqlString(table)})`;
/** The statement that made the table. */
export const createdQuery = (table: string): string => `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ${sqlString(table)}`;

/** The decimals a column of numbers is shown with: as many as its most precise value needs, at most 6; 0 when all are whole. */
export function columnDecimals(rows: readonly DbCell[][], col: number): number {
  let most = 0;
  for (const r of rows) {
    const v = r[col];
    if (typeof v !== 'number' || Number.isInteger(v)) continue;
    const s = String(Math.round(v * 1e6) / 1e6);
    most = Math.max(most, s.includes('.') ? s.length - s.indexOf('.') - 1 : 0);
  }
  return Math.min(most, 6);
}

/** A cell as shown in a column: numbers in a column with decimals all carry the same number of them, in the region's format. */
export function showCellIn(v: DbCell, decimals: number): string {
  if (typeof v === 'number' && decimals > 0) return v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return showCell(v);
}

/** The kinds of column the app offers, as SQLite types: what the person picks when adding one. */
export const COLUMN_TYPES: readonly { type: string; name: string }[] = [
  { type: 'TEXT', name: 'Text' },
  { type: 'INTEGER', name: 'Whole number' },
  { type: 'REAL', name: 'Number' },
  { type: 'DATE', name: 'Date' },
];
export type ColumnKind = 'Text' | 'Number' | 'Date' | 'Yes or no' | 'Choice' | 'Link';
/** What a column holds, in a word for people: its pick list or link first, else what its SQL type means. */
export function columnKind(c: { type: string; choices?: readonly unknown[]; link?: string }): ColumnKind {
  if (c.link) return 'Link';
  if (c.choices?.length) return 'Choice';
  if (/bool/i.test(c.type)) return 'Yes or no';
  if (/date|time/i.test(c.type)) return 'Date';
  return /int|real|floa|doub|num|dec/i.test(c.type) ? 'Number' : 'Text';
}
/** A column or table name as typed: no quotes or control characters, at most 60 letters. */
export const cleanName = (typed: string): string => [...typed.trim()].filter((c) => c !== '"' && !/\p{Cc}/u.test(c)).join('').slice(0, 60).trim();
export const addColumnSql = (table: string, column: string, type: string): string => `ALTER TABLE ${quoteIdent(table)} ADD COLUMN ${quoteIdent(column)} ${COLUMN_TYPES.some((t) => t.type === type) ? type : 'TEXT'}`;
export const renameColumnSql = (table: string, from: string, to: string): string => `ALTER TABLE ${quoteIdent(table)} RENAME COLUMN ${quoteIdent(from)} TO ${quoteIdent(to)}`;
export const dropColumnSql = (table: string, column: string): string => `ALTER TABLE ${quoteIdent(table)} DROP COLUMN ${quoteIdent(column)}`;
/** A new table as Airtable starts one: a key the person never types, a Name and Notes. */
export const newTableSql = (table: string): string => `CREATE TABLE ${quoteIdent(table)} (id INTEGER PRIMARY KEY, Name TEXT, Notes TEXT)`;
/** A name not yet taken (ignoring case): the name, else "name 2", "name 3"… */
export function freeName(base: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((t) => t.toLowerCase()));
  if (!lower.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!lower.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}

/** What the person set up for a table on this device: its conditions, its column summaries, and how its board groups. */
export interface TablePrefs { where: Cond[]; summary: Record<string, Summary>; group: string | null; /** The column the calendar places rows by. */ dateCol?: string | null; /** The column a gallery's card pictures come from; '' for none, null to guess. */ cover?: string | null }
const prefsKey = (db: string, table: string) => `mobius.database.table.${db}/${table}`;
const OPS = new Set(COND_OPS.map((o) => o.op));
const SUMMARY_IDS = new Set(SUMMARIES.map((x) => x.id));
export function tablePrefs(db: string, table: string): TablePrefs {
  try {
    const v = JSON.parse(window.localStorage.getItem(prefsKey(db, table)) ?? '{}') as Partial<TablePrefs>;
    const where = Array.isArray(v.where) ? v.where.filter((c): c is Cond => typeof c?.column === 'string' && OPS.has(c.op) && typeof c.value === 'string').slice(0, 20) : [];
    const summary: Record<string, Summary> = {};
    if (v.summary && typeof v.summary === 'object') for (const [k, x] of Object.entries(v.summary)) if (SUMMARY_IDS.has(x)) summary[k] = x;
    return { where, summary, group: typeof v.group === 'string' ? v.group : null, dateCol: typeof v.dateCol === 'string' ? v.dateCol : null, cover: typeof v.cover === 'string' ? v.cover : null };
  } catch { return { where: [], summary: {}, group: null }; }
}
export function keepTablePrefs(db: string, table: string, prefs: TablePrefs): void {
  try { window.localStorage.setItem(prefsKey(db, table), JSON.stringify(prefs)); } catch { /* Not kept. */ }
}

/** The views of a table that hold rows, which a saved view can open. */
const SAVED_SHOWS = new Set(['data', 'board', 'gallery', 'calendar']);

/** Saved views as the app uses them, from what the file held: anything that is not a view is left out. */
export function cleanSavedViews(raw: unknown): DbSavedView[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: DbSavedView[] = [];
  for (const v of raw as Partial<DbSavedView>[]) {
    if (!v || typeof v !== 'object' || typeof v.id !== 'string' || typeof v.table !== 'string' || typeof v.name !== 'string' || !v.name.trim() || seen.has(v.id)) continue;
    seen.add(v.id);
    const sort = v.sort && typeof v.sort === 'object' && typeof v.sort.column === 'string' ? { column: v.sort.column, desc: v.sort.desc === true } : null;
    const where = Array.isArray(v.where) ? v.where.filter((c): c is Cond => typeof c?.column === 'string' && OPS.has(c.op as CondOp) && typeof c.value === 'string').slice(0, 20).map((c) => ({ column: c.column, op: c.op, value: c.value })) : [];
    const text = (x: unknown) => (typeof x === 'string' ? x : null);
    out.push({ id: v.id, table: v.table, name: v.name.trim().slice(0, 60), show: SAVED_SHOWS.has(v.show ?? '') ? v.show! : 'data', sort, filter: typeof v.filter === 'string' ? v.filter.slice(0, 200) : '', where, group: text(v.group), dateCol: text(v.dateCol), cover: text(v.cover) });
  }
  return out.slice(0, 100);
}

/** What is on screen now, as a view to save under `name`. A view that holds no rows (Form, Structure, SQL) saves as Data. */
export function savedViewOf(id: string, name: string, table: string, show: string, browse: Browse, prefs: TablePrefs): DbSavedView {
  return { id, table, name: name.trim().slice(0, 60), show: (SAVED_SHOWS.has(show) ? show : 'data') as DbSavedView['show'], sort: browse.sort && { column: browse.sort.column, desc: browse.sort.desc }, filter: browse.filter, where: prefs.where.map((c) => ({ column: c.column, op: c.op, value: c.value })), group: prefs.group, dateCol: prefs.dateCol ?? null, cover: prefs.cover ?? null };
}

/** Whether what is on screen is still what a saved view says. */
export function isSavedView(v: DbSavedView, show: string, browse: Browse, prefs: TablePrefs): boolean {
  const [kept] = cleanSavedViews([v]);
  return kept !== undefined && JSON.stringify(savedViewOf(v.id, v.name, v.table, show, browse, prefs)) === JSON.stringify(kept);
}

/** Rows the board shows: every row the filter and conditions keep (up to a thousand), each with its rowid first. */
export const BOARD_ROWS = 1000;
export function boardQuery(table: Source, columns: readonly string[], b: Browse): string {
  return `${allFrom(table, true)}${whereFilter(columns, b.filter, b.where)} LIMIT ${BOARD_ROWS}`;
}

/** Each value a column holds anywhere in the table (at most 50): a board's lanes. */
export const laneValuesQuery = (table: Source, column: string): string =>
  `SELECT DISTINCT ${quoteIdent(column)} FROM ${fromSql(table)} WHERE ${quoteIdent(column)} IS NOT NULL AND CAST(${quoteIdent(column)} AS TEXT) <> '' LIMIT 50`;

/** The column a board groups by when none was picked: the first text column with a few values that come again. The first
 *  of all names the rows, so it has to repeat a good deal; where nothing repeats, another than that one is taken. */
export function boardGroupFor(columns: readonly { name: string; type: string }[], rows: readonly DbCell[][]): string | null {
  const textCols = columns.map((c, i) => ({ ...c, i })).filter((c) => !/int|real|floa|doub|num|dec/i.test(c.type) && !/^id$/i.test(c.name))
    .map((c) => { const held = rows.map((r) => r[c.i]).filter((v) => v !== null && v !== ''); return { name: c.name, held: held.length, kinds: new Set(held).size }; });
  const again = textCols.find((c, n) => c.kinds > 0 && c.kinds <= 12 && (n === 0 ? c.kinds * 2 <= c.held : c.kinds < c.held));
  if (again) return again.name;
  const rest = textCols.slice(1).sort((a, b) => a.kinds - b.kinds);
  return rest[0]?.name ?? textCols[0]?.name ?? columns[0]?.name ?? null;
}

/** The cell Tab goes to from one being typed into (by -1: back), over columns that take typing; null past the ends. */
export function nextCell(from: { row: number; col: number }, by: 1 | -1, rows: number, takes: readonly boolean[]): { row: number; col: number } | null {
  let { row, col } = from;
  if (!takes.includes(true)) return null;
  do {
    col += by;
    if (col < 0) { row -= 1; col = takes.length - 1; } else if (col >= takes.length) { row += 1; col = 0; }
  } while (!takes[col]);
  return row >= 0 && row < rows ? { row, col } : null;
}

/** A board's lanes: each value the group column holds, in order of name (numbers as numbers), with empty values last. */
export function boardLanes(rows: readonly DbCell[][], col: number, known: readonly DbCell[] = [], order?: readonly string[]): { value: DbCell; rows: number[] }[] {
  const lanes = new Map<string, { value: DbCell; rows: number[] }>();
  // Values the column holds in rows the filter hides still get a lane, so a card can be moved there.
  for (const v of known) if (v !== null && v !== '') lanes.set(`${typeof v}:${v}`, { value: v, rows: [] });
  rows.forEach((r, i) => {
    const v = r[col] ?? null;
    const key = v === null || v === '' ? '\u0000' : `${typeof v}:${v}`;
    const lane = lanes.get(key) ?? { value: v === '' ? null : v, rows: [] };
    lane.rows.push(i);
    lanes.set(key, lane);
  });
  const empty = lanes.get('\u0000');
  lanes.delete('\u0000');
  // A pick-list column's lanes go in the order of its choices, any other values after them.
  const rank = (v: DbCell) => { const i = order?.indexOf(String(v)) ?? -1; return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
  const named = [...lanes.values()].sort((a, b) => rank(a.value) - rank(b.value) || String(a.value).localeCompare(String(b.value), undefined, { numeric: true }));
  return empty ? [...named, empty] : named;
}

/** The colours a choice can take, in the order new choices get them (grey last, for "none of these"). */
export const CHOICE_COLOURS: readonly DbChoice['colour'][] = ['blue', 'green', 'amber', 'violet', 'red', 'teal', 'pink', 'yellow', 'coral', 'stone'];
export const MAX_CHOICES = 50;
/** Choices for a column made a pick list: each different value it holds (at most 50, most used first, else as met), coloured in turn. */
export function choicesFrom(values: readonly DbCell[]): DbChoice[] {
  const count = new Map<string, number>();
  for (const v of values) { const t = v === null ? '' : String(v).trim(); if (t) count.set(t, (count.get(t) ?? 0) + 1); }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_CHOICES)
    .map(([name], i) => ({ name, colour: CHOICE_COLOURS[i % CHOICE_COLOURS.length]! }));
}
/** The choice a cell holds, or null (empty, or a value that is not one of them). */
export const choiceOf = (choices: readonly DbChoice[] | undefined, v: DbCell): DbChoice | null => (v === null || !choices ? null : choices.find((c) => c.name === String(v)) ?? null);
/** A new choice's colour: the first not yet used, else in turn. */
export const nextChoiceColour = (choices: readonly DbChoice[]): DbChoice['colour'] => CHOICE_COLOURS.find((c) => !choices.some((x) => x.colour === c)) ?? CHOICE_COLOURS[choices.length % CHOICE_COLOURS.length]!;
/** A column's values, most used first, for making it a pick list. */
export const choiceValuesQuery = (table: string, column: string): string =>
  `SELECT ${quoteIdent(column)} FROM ${quoteIdent(table)} WHERE ${quoteIdent(column)} IS NOT NULL AND CAST(${quoteIdent(column)} AS TEXT) <> '' GROUP BY ${quoteIdent(column)} ORDER BY count(*) DESC, ${quoteIdent(column)} LIMIT ${MAX_CHOICES}`;
/** Renaming a choice renames it in every row that holds it. */
export const renameChoiceSql = (table: string, column: string, from: string, to: string): string => `UPDATE ${quoteIdent(table)} SET ${quoteIdent(column)} = ${sqlString(to)} WHERE ${quoteIdent(column)} = ${sqlString(from)}`;

// Calendar view: rows placed on a month by a column of dates (ISO, as SQLite keeps them: 2026-12-07, or with a time).

/** A cell's day (YYYY-MM-DD) and whatever follows it (a time), or null when it does not start with a date. */
export function dayOf(v: DbCell): { day: string; rest: string } | null {
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(.*)$/.exec(v.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return null;
  return { day: `${m[1]}-${m[2]}-${m[3]}`, rest: m[4]! };
}
/** A cell moved to `day`, keeping its time. */
export const withDay = (v: DbCell, day: string): string => `${day}${dayOf(v)?.rest ?? ''}`;

/** The column a calendar places rows by when none was picked: one typed as a date, else one whose values are dates. */
export function calendarColumnFor(columns: readonly { name: string; type: string }[], rows: readonly DbCell[][]): string | null {
  const typed = columns.find((c) => /date|time/i.test(c.type));
  if (typed) return typed.name;
  let best: { name: string; n: number } | null = null;
  columns.forEach((c, i) => {
    const n = rows.filter((r) => dayOf(r[i] ?? null) !== null).length;
    if (n > 0 && (!best || n > best.n)) best = { name: c.name, n };
  });
  return (best as { name: string } | null)?.name ?? null;
}

const iso = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
/** The month's weeks, Monday first, as days (YYYY-MM-DD) from the Monday on or before the 1st to the Sunday on or after its last day. */
export function monthDays(year: number, month: number): string[] {
  const first = new Date(Date.UTC(year, month, 1));
  const start = new Date(first);
  start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
  const last = new Date(Date.UTC(year, month + 1, 0));
  const end = new Date(last);
  end.setUTCDate(last.getUTCDate() + ((7 - last.getUTCDay()) % 7));
  const out: string[] = [];
  for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) out.push(iso(d));
  return out;
}
/** The month (year, 0-11) a day falls in, and the one `by` months on. */
export function monthOf(day: string, by = 0): { year: number; month: number } {
  const d = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + by, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
}

/**
 * Cells copied from Sheets, Excel or another grid: tab between cells, a new line between rows, a cell with a tab,
 * line break or quote wrapped in quotes (quotes doubled), as Excel writes them. A last empty line is no row.
 */
export function pastedCells(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const t = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

/** One statement that sets many cells of a table by rowid (a CASE per column), so a paste is one change to undo. */
export function updateCellsSql(table: string, cells: readonly { rowid: number; column: string; value: DbCell }[]): string {
  const byColumn = new Map<string, { rowid: number; value: DbCell }[]>();
  for (const c of cells) byColumn.set(c.column, [...(byColumn.get(c.column) ?? []), c]);
  const sets = [...byColumn].map(([column, list]) => `${quoteIdent(column)} = CASE rowid ${list.map((c) => `WHEN ${c.rowid} THEN ${sqlLiteral(c.value)}`).join(' ')} ELSE ${quoteIdent(column)} END`);
  const ids = [...new Set(cells.map((c) => c.rowid))];
  return `UPDATE ${quoteIdent(table)} SET ${sets.join(', ')} WHERE rowid IN (${ids.join(', ')})`;
}

/** New rows in one statement; every row gives the same columns. */
export function insertRowsSql(table: string, columns: readonly string[], rows: readonly DbCell[][]): string {
  return `INSERT INTO ${quoteIdent(table)} (${columns.map(quoteIdent).join(', ')}) VALUES ${rows.map((r) => `(${r.map(sqlLiteral).join(', ')})`).join(', ')}`;
}

// Form view: a new row from a form, as Airtable's forms.

/** A new row with the given values (columns left out take their defaults). */
export function insertRowSql(table: string, values: readonly { column: string; value: DbCell }[]): string {
  if (values.length === 0) return `INSERT INTO ${quoteIdent(table)} DEFAULT VALUES`;
  return `INSERT INTO ${quoteIdent(table)} (${values.map((v) => quoteIdent(v.column)).join(', ')}) VALUES (${values.map((v) => sqlLiteral(v.value)).join(', ')})`;
}
/** The columns a form asks for: every column but an integer key (SQLite fills it in). */
export const formColumns = <T extends { name: string; type: string; pk?: boolean; works?: unknown }>(columns: readonly T[]): T[] =>
  columns.filter((c) => !c.works && !(c.pk && /int/i.test(c.type)) && !(/^id$/i.test(c.name) && /^integer$/i.test(c.type.trim())));

/** A cell that looks like a picture: a blob (shown as its size), a data: picture, or the path of a picture file. */
export function looksLikePicture(v: DbCell): boolean {
  if (typeof v !== 'string') return false;
  const t = v.trim();
  return /^\(\d+ bytes\)$/.test(t) || /^data:image\/(png|jpeg|gif|webp)/i.test(t) || (/\.(png|jpe?g|gif|webp)$/i.test(t) && !/^[a-z]+:|^[\\/]|\.\./i.test(t));
}

/** The column a gallery takes its pictures from: a BLOB column, else the one with the most picture-like values. */
export function coverColumnFor(columns: readonly { name: string; type: string; works?: unknown }[], rows: readonly DbCell[][]): string | null {
  let best: { name: string; n: number } | null = null;
  columns.forEach((c, i) => {
    if (c.works) return;
    const n = rows.filter((r) => looksLikePicture(r[i] ?? null)).length;
    if (n > 0 && (!best || n > best.n)) best = { name: c.name, n };
  });
  const found = (best as { name: string } | null)?.name;
  return found ?? columns.find((c) => /blob/i.test(c.type))?.name ?? null;
}
