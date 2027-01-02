/** A food from the table (USDA). `per100` holds only what is known, by nutrient id; `grams` is one ordinary portion, `one` its words. */
export interface HealthFood { id: string; name: string; usda: string; grams: number; one: string; weights: { grams: number; word: string }[]; per100: Record<string, number> }

/** Somewhere on Earth that a name led to. `where` is what it is in; `kind` is OpenStreetMap's word for it, or `city` for one that comes with Mobius. */
export interface FoundPlace { name: string; where: string; lat: number; lon: number; kind: string }

/** Sheets and databases. */
import type { MobiusBridge } from '../ipc';
import type { NotesFailure } from './notes';
import type { WayHere } from './ways';

/** A sheet in the Sheets app: each cell as typed (`cells`, a formula starts with =) and as worked out (`values`). */
/** A chart on a sheet, kept in the workbook's .charts.json: drawn from `range` (first row the series names, first column the categories), its corner at the cell `at`. */
export interface SheetChart { sheet: string; /** Columns stand, bars lie: a row for each name. */ kind: 'column' | 'bar' | 'line' | 'area'; range: string; at: string; title?: string }
/** A chart to add or replace at the cell `at`, or take away there with `remove`. */
export type ChartChange = { at: string; remove: true } | { at: string; kind: SheetChart['kind']; range: string; title?: string };
/** Colours a conditional-formatting rule may paint with. */
export type RuleTone = 'red' | 'amber' | 'yellow' | 'green' | 'teal' | 'blue' | 'violet' | 'pink' | 'stone' | 'ink';
/** When a rule paints a cell: compared with `value` (and `value2` for between), empty or not, or `scale` (a colour scale, lightest to `fill` over the range's numbers). */
export type RuleWhen = 'gt' | 'lt' | 'between' | 'eq' | 'neq' | 'contains' | 'blank' | 'notBlank' | 'scale';
/** A conditional-formatting rule, kept in the workbook's .rules.json; earlier rules win over later ones. */
export interface SheetRule { sheet?: string; id: string; range: string; when: RuleWhen; value?: string; value2?: string; fill: RuleTone; ink?: RuleTone }
export type RuleChange = { id: string; remove: true } | (Omit<SheetRule, 'id' | 'sheet'> & { id?: string });
export interface SheetData { /** When it was read from the other way being tried, not the real one (ipc/ways.ts). */ way?: WayHere; workbook: string; sheet: string; sheets: string[]; cells: string[][]; values: string[][]; version: string; /** The sheet's charts (older cores send none). */ charts?: SheetChart[]; /** The sheet's conditional-formatting rules (older cores send none). */ rules?: SheetRule[]; /** Its cells' own styles, by cell (A1). */ styles?: SheetStyles; /** How the sheet is shown, when the workbook keeps it (else what this device remembers). */ view?: SheetView; /** The workbook's named cells and ranges, by name (older cores send none). */ names?: SheetName[] }
/** References broken by taking out a row or column, only for handing back to the core. */
export type SheetLost = Record<string, unknown>;
/** What setting cells came to, for a window that has the rest: the sheet's size after it, and each cell worked out again as shown, `[row, column, shown]`. */
export interface SheetReached { workbook: string; sheet: string; version: string; rows: number; cols: number; values: [number, number, string][] }
/** A named cell or range of a workbook: "Rate" is B2 of "Budget". Formulas use it as `=Rate*12`. */
export interface SheetName { name: string; sheet: string; range: string }
/** Names a cell or range (or points a name somewhere else), or takes a name away. */
export type NameChange = { name: string; sheet?: string; range: string } | { name: string; remove: true };
/** How a sheet is shown, kept with its workbook so it syncs and goes to Excel: columns count from 0. */
export interface SheetView { formats?: Record<string, 'number' | 'currency' | 'percent' | 'date'>; widths?: Record<string, number>; header?: boolean; freeze?: boolean; /** Rows (from 0) with a height of their own, in pixels. */ heights?: Record<string, number>; /** Merged blocks, such as "A1:C1" (Excel's merged cells). */ merges?: string[]; /** Protected (Excel's Protect Sheet): its cells can't be changed until it is unprotected. */ protect?: boolean }
/** A cell's own style: bold, italic, underline, a fill and a text colour (the rules' colours), and its alignment. */
export interface CellStyle { b?: boolean; i?: boolean; u?: boolean; fill?: RuleTone; ink?: RuleTone; align?: 'left' | 'center' | 'right'; /** Sides with a thin line, in the order t, r, b, l (such as "tb"). */ border?: string; /** A dropdown: the choices the cell is picked from. */ pick?: string[]; /** A checkbox: the cell is TRUE or FALSE. */ check?: boolean; /** Left open: it can still be changed while its sheet is protected (Excel's Locked, off). */ open?: boolean }
export type SheetStyles = Record<string, CellStyle>;
export interface WorkbookInfo { name: string; sheets: string[] }
export interface SheetsChanged { workbook: string | null; /** The sheet the person's change was to, and its version after it. */ sheet?: string | null; version?: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }
/** The Database app: SQLite files in `databases/`, their tables, and what a query gave. */
/** A pick-list column's choice: its name, as written in the cells, and its colour. */
export interface DbChoice { name: string; colour: 'stone' | 'red' | 'amber' | 'yellow' | 'green' | 'teal' | 'blue' | 'violet' | 'pink' | 'coral' }
/** A column that works itself out: a formula over its own row (`work`), a column of the row a link points at (`look`), or the rows of another table that link here, added up (`add`). */
export interface DbWork {
  name: string; kind: 'work' | 'look' | 'add';
  /** work: columns in square brackets, such as `[Qty] * [Unit price]`. */
  formula?: string;
  /** look: this table's link column. add: the other table's link column that points here. */
  link?: string;
  /** The column looked up or added up. */
  column?: string;
  table?: string; how?: 'sum' | 'count' | 'average' | 'min' | 'max';
  where?: { column: string; op: string; value: string } | null;
}
export interface DbColumn { /** A column that works itself out, which the table does not keep: what it does, and its SQL, or why it does not work out any more. */ works?: DbWork & { sql?: string; error?: string }; name: string; type: string; /** A pick-list column's choices, kept beside the database (older cores send none). */ choices?: DbChoice[]; /** A link column: the table whose rows it points at by rowid (older cores send none). */ link?: string }
/** A row another table can link to: its rowid and the text that names it. */
export interface DbLinkRow { rowid: number; label: string }
/** What linking a column of names found: how many different names, how many are one row's, those no row has, and those several rows have. `by`: the column they were found in, when it is not the one that names the rows. */
export interface DbLinked { ok: true; names: number; found: number; missing: string[]; missingCount: number; twice: string[]; by?: string; /** Once linked: what the changed cells held, and the rows added. */ was?: [number, DbCell][]; added?: number[] }
export interface DbLinkBack { was: [number, DbCell][]; to: string | null; from?: string; added?: number[] }
export interface DbTable { name: string; columns: DbColumn[]; rows: number }
/** A database, named `Folder/Name` when it is in a folder of databases/. `list`: kept as a list (a file that merges row by row, so a team can change it at once). */
export interface DbInfo { name: string; modified: number; tables: DbTable[]; list?: boolean }
/** A view saved for a table under a name: how its rows are shown, sorted and narrowed. A list's views are in its file, so its team shares them. */
export interface DbSavedView { id: string; table: string; name: string; show: 'data' | 'board' | 'gallery' | 'calendar'; sort: { column: string; desc: boolean } | null; filter: string; where: { column: string; op: string; value: string }[]; group: string | null; dateCol: string | null; cover: string | null }
export type DbCell = string | number | null;
/** What a turn did to one table: `was` is its name before when it has another now. Rows are named by their rowid now. */
export interface DbTableChange {
  table: string; was: string | null;
  columns: { added: string[]; gone: string[]; renamed: [string, string] | null };
  /** `name` is the first one's, when it has a name. */
  added: { count: number; name: string | null; rows: number[] };
  /** The columns changed in each row, by its rowid. */
  changed: { count: number; name: string | null; cells: Record<string, string[]> };
  removed: { count: number; name: string | null };
}
/** What a turn did to a database: tables made, tables gone, and what changed in the others. */
export interface DbTurnChange { ok: true; made: { table: string; rows: number }[]; gone: string[]; tables: DbTableChange[] }
export type DbResult = { ok: true; columns: string[]; rows: DbCell[][]; changed: number; truncated: boolean; ms: number } | NotesFailure;
export type DbTableRead = Extract<DbResult, { ok: true }> & { count: number; total?: number | null };
export interface DbChange { name: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }
export interface CellChange { row: number; col: number; text: string }

/** What a sheet's column comes to with some of its numbers tried (Sheets::what_if). */
export interface SheetWhatIf {
  workbook: string; sheet: string; version: string; values: string; column: number; format: string | null; money: string | null; protected: boolean;
  /** `behind`: the typed number a bar comes from, its own cell or one its formula uses; null when it can't be tried. */
  rows: { row: number; name: string; value: number; behind: { row: number; col: number; name: string; value: number | null; format: string | null } | null }[];
  /** The bars left out of a long column, as one. */
  rest: { count: number; value: number } | null;
  total: { name: string; value: number | null } | null;
  limit: { name: string; value: number | null } | null;
  cells: (CellChange & { was: string })[];
}

export interface MoneyBroker { connected: boolean; key?: string }
export interface MoneyOrder {
  id: string; symbol: string; side: 'buy' | 'sell'; status: string; kind: 'now' | 'limit' | 'stop';
  shares: number | null; dollars: number | null; /** The price it waits for. */ price: number | null;
  /** Shares done so far, and what each came to on average. */
  filled: number; filledAt: number | null; at: string | null; done: string | null;
}
/** A practice account: pretend money, in dollars. */
export interface MoneyPractice {
  worth: number | null; cash: number | null; before: number | null; blocked: boolean;
  holds: { symbol: string; name: string | null; shares: number; paid: number; worth: number | null; price: number | null; before: number | null }[];
  waiting: MoneyOrder[]; orders: MoneyOrder[];
  open: boolean | null; opens: string | null; closes: string | null;
}

/** How likely the people betting on a prediction market think an answer is, from 0 to 1. */
export interface MoneyChance {
  chance: number | null;
  /** Few are trading it, so the chance is only a rough one. */
  rough: boolean;
  over: boolean; result: 'yes' | 'no' | null;
  /** What yes came to when it was settled as neither, such as a game that was not played. */
  settled?: number;
}
/** One answer of a question there: `name` says it whole, `answer` beside the others of its event ("By March"). */
export interface MoneyAnswer extends MoneyChance { slug: string; name: string; answer: string }

/** A buying rule as it is followed (crates/mobius-host/src/apps/money/plan.rs). Amounts are dollars, changes percent. */
export interface MoneyRule {
  of: { kind: 'traded'; most: number } | { kind: 'these'; symbols: string[] };
  when: MoneyRuleWhen[];
  buy: number; limit: number;
  sell: { days?: number; down?: number; up?: number };
}
export type MoneyRuleWhen =
  | { kind: 'moved'; by: number; days: number } | { kind: 'edge'; high: boolean; days: number } | { kind: 'average'; above: boolean; days: number }
  | { kind: 'sales'; by: number } | { kind: 'monthly' };
/** A long question still being worked out: ask again. */
export interface MoneyWorking { working: number; doing: string }
export interface MoneyMatches { on: string; looked: number; matches: { symbol: string; name: string; price: number | null; facts: number[]; /** It only began to fit on that day. */ fresh: boolean }[] }
export interface MoneyStretch { from: string; /** Gains, as parts. */ rule: number; fund: number; sales: number }
export interface MoneyTested {
  /** Day, what the rule's money was worth, what the same in the fund was. */
  line: [string, number, number][];
  first: MoneyStretch; last: MoneyStretch;
  worst: [number, number]; buys: number; sales: number; won: number; half: number; costs: number; looked: number; gone: number;
  /** How many versions of this rule were tested so far. */
  tried: number; fund: string;
}
export interface MoneyRun {
  book: string; id: string; name: string; rule: MoneyRule; does: 'tell' | 'practice'; floor: number; started: string; looked: string | null; stopped: string | null;
  used: number; made: number; line: [string, number, number][];
  /** The newest first. */
  record: { at: string; what: 'bought' | 'sold' | 'skipped' | 'fits' | 'note'; symbol?: string; name?: string; sum?: number; facts?: number[]; why?: 'days' | 'down' | 'up' | 'gone'; words?: string }[];
  found: { symbol: string; name: string; price: number | null; facts: number[] }[];
  holds: { symbol: string; name: string; shares: number; paid: number; worth: number; on: string; waits: boolean }[];
}

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface SheetsBridge {
  /** The Sheets app: workbooks of CSV sheets in `sheets/<workbook>/`. Only the Tauri shell has it. */
  sheets?: {
    list(): Promise<WorkbookInfo[] | NotesFailure>;
    read(workbook: string, sheet: string): Promise<SheetData | NotesFailure>;
    /** Refused with `conflict` when the sheet changed since `version`. With `part`, the answer may be only what the change reached. */
    set(workbook: string, sheet: string, cells: CellChange[], version: string | null, part?: false): Promise<SheetData | NotesFailure>;
    set(workbook: string, sheet: string, cells: CellChange[], version: string | null, part: true): Promise<SheetData | SheetReached | NotesFailure>;
    /** Puts a row or column in or takes one out; formulas, names, rules and charts of the workbook go on pointing at the same cells. What taking one out broke is told as `lost`: hand it back when putting it in again (Undo). */
    shift(workbook: string, sheet: string, what: 'row' | 'column', at: number, insert: boolean, lost?: SheetLost): Promise<(SheetData & { lost?: SheetLost }) | NotesFailure>;
    createWorkbook(name: string): Promise<{ name: string; sheet: string } | NotesFailure>;
    /** Refused when another workbook has that name. `sheet` is its first sheet. */
    renameWorkbook?(workbook: string, name: string): Promise<{ name: string; sheet: string } | NotesFailure>;
    addSheet(workbook: string, name: string): Promise<{ workbook: string; sheet: string } | NotesFailure>;
    renameSheet(workbook: string, sheet: string, name: string): Promise<{ workbook: string; sheet: string } | NotesFailure>;
    removeSheet(workbook: string, sheet: string): Promise<{ workbook: string; removed: string } | NotesFailure>;
    /** What the cells that differ come to while a filter hides `hidden` (rows, first and last of each run), and the workbook's other sheets have `others` (by sheet, each filtered column with the values it hides): SUBTOTAL and what looks at one. Writes nothing. */
    filtered?(workbook: string, sheet: string, hidden: readonly (readonly [number, number])[], others: Record<string, Record<number, string[]>>): Promise<{ version: string; values: [number, number, string][] } | NotesFailure>;
    /** A column as bars, worked out by the workbook's own formulas with `moves` tried: `[row, number]`, a bar's row and the number behind it. Writes nothing; `cells` are the changes to write. */
    whatIf?(workbook: string, sheet: string, asked: { values: string; change?: string; limit?: string }, moves: readonly (readonly [number, number])[]): Promise<SheetWhatIf | NotesFailure>;
    /** Goal Seek: the number for the `changing` cell ("B3") that makes `target`'s formula come to `want`. Writes nothing. */
    goalSeek?(workbook: string, sheet: string, target: string, want: number, changing: string): Promise<{ value: number; text: string } | NotesFailure>;
    /** Copies a sheet and its charts into a new tab just after it ("Budget copy"). */
    duplicateSheet?(workbook: string, sheet: string): Promise<{ workbook: string; sheet: string } | NotesFailure>;
    /** An Excel file (base64) as a new workbook named after it; `cut` when part of it was past Sheets' limits. */
    importXlsx?(name: string, base64: string): Promise<{ name: string; sheet: string; sheets: string[]; cut: boolean } | NotesFailure>;
    /** A CSV or tab-separated file's text as a new workbook of one sheet named after it; `cut` as for Excel. */
    importCsv?(name: string, text: string): Promise<{ name: string; sheet: string; sheets: string[]; cut: boolean } | NotesFailure>;
    /** The workbook as an Excel file in the workspace's Exports folder. */
    exportXlsx?(workbook: string): Promise<{ workbook: string; saved: string; name: string } | NotesFailure>;
    /** One read-only SQL statement on a workbook: each sheet it names is a table (its first row the column names), and
     * `"Sheet!A1:D40"` a table of that range. For Notebook's `%%sql sheet:<workbook>`. */
    sql?(workbook: string, query: string): Promise<DbResult>;
    /** Moves a tab to place `to`, counted from 0; answers the new order. */
    moveSheet?(workbook: string, sheet: string, to: number): Promise<{ workbook: string; sheet: string; sheets: string[] } | NotesFailure>;
    /** The person's chart changes on a sheet: each placed at a cell (one already there is replaced), or `remove: true`. */
    charts?(workbook: string, sheet: string, charts: ChartChange[]): Promise<SheetData | NotesFailure>;
    /** Adds, changes (by id) or removes conditional-formatting rules on one sheet. */
    rules?(workbook: string, sheet: string, rules: RuleChange[]): Promise<SheetData | NotesFailure>;
    /** Names cells or ranges of the workbook, or takes names away; gives the sheet back. */
    names?(workbook: string, sheet: string, names: NameChange[]): Promise<SheetData | NotesFailure>;
    /** Every styled cell of a sheet (what is left out is plain); gives the sheet back. */
    styles?(workbook: string, sheet: string, styles: SheetStyles): Promise<SheetData | NotesFailure>;
    /** The whole of how a sheet is shown (number formats, widths, header row, frozen column), kept with the workbook. */
    view?(workbook: string, sheet: string, view: SheetView): Promise<{ workbook: string; sheet: string; view: SheetView } | NotesFailure>;
    onChanged(listener: (change: SheetsChanged) => void): () => void;
  };
  /** The Maps app: maps kept like notes, as JSON in `maps/<folder>/<map>.json` (places, lines, the sheets shown as points). Only the Tauri shell has it. */
  maps?: NonNullable<MobiusBridge['notes']> & {
    /** One tile of the streets (a vector tile, base64), from this computer or fetched and kept. Empty where there is nothing. */
    tile(z: number, x: number, y: number): Promise<{ ok: true; base64: string } | { ok: false; message: string }>;
    /** The world's cities that come with Mobius, a line each: name, region, country, latitude, longitude, people, time zone, rank, capital. */
    cities(): Promise<string>;
    /** Looks a place up at OpenStreetMap. Only when the person asked for it (Enter), never while typing. */
    find(words: string): Promise<{ ok: true; places: FoundPlace[] } | { ok: false; message: string }>;
    /** How many bytes of streets are kept on this computer, and letting go of them. */
    kept(): Promise<number>;
    forget(): Promise<{ ok: true } | { ok: false; message: string }>;
  };
  /** The Health app: records kept like notes, as JSON in `health/<folder>/<record>.json` (goals, saved meals, routines), what happened beside each as CSV, one file a year of each kind (`food-2026`, `sets-2026`, `numbers-2026`). Only the Tauri shell has it. */
  health?: NonNullable<MobiusBridge['notes']> & {
    years(path: string): Promise<{ name: string; text: string }[] | { ok: false; message: string }>;
    setYear(path: string, name: string, text: string): Promise<{ ok: true } | { ok: false; message: string }>;
    /** What was said to have been eaten, taken from the food table on this computer. A null food is one it doesn't have. */
    readMeal(words: string): Promise<{ meal?: string | null; foods: { words: string; food: HealthFood | null; grams: number; sure: boolean }[] }>;
    foods(words: string): Promise<HealthFood[]>;
    food(id: string): Promise<HealthFood | null>;
    /** Foods with a lot of a nutrient, for an ordinary portion. */
    richIn(nutrient: string): Promise<{ name: string; one: string; amount: number }[]>;
  };
  /** The Money app: books kept like notes, as JSON in `money/<folder>/<book>.json` (accounts, categories, budgets, rules), each year's transactions beside it as CSV. Only the Tauri shell has it. */
  money?: NonNullable<MobiusBridge['notes']> & {
    /** The book's transactions, one CSV a year (`<book> files/<year>.csv`), oldest year first. */
    years(path: string): Promise<{ year: string; text: string }[] | NotesFailure>;
    /** Writes one year's CSV, taking the place of what was there. */
    setYear(path: string, year: string, text: string): Promise<{ ok: true } | NotesFailure>;
    /** The words on a receipt (a PDF or a picture), line by line, read on this computer; nothing is kept. */
    readReceipt?(name: string, base64: string): Promise<{ lines: string[] } | NotesFailure>;
    /** Investing: whether a practice account at a broker is connected, and the end of its key's name. The key itself is never told. */
    broker?(): Promise<MoneyBroker | NotesFailure>;
    connectBroker?(id: string, secret: string): Promise<MoneyBroker | NotesFailure>;
    disconnectBroker?(): Promise<MoneyBroker | NotesFailure>;
    /** The latest prices by company, in dollars. One the broker doesn't know is left out. */
    quotes?(symbols: string[]): Promise<Record<string, { price: number; before: number | null; at: string | null; day: string | null }> | NotesFailure>;
    /** `[time, closing price, shares traded]` by company since a day, splits worked in. */
    bars?(symbols: string[], every: '5Min' | '30Min' | '1Day', from: string): Promise<Record<string, [string, number, number][]> | NotesFailure>;
    splits?(symbols: string[], from: string): Promise<{ symbol: string; on: string; times: number }[] | NotesFailure>;
    findCompanies?(words: string): Promise<{ symbol: string; name: string; /** Whether parts of a share can be bought. */ parts: boolean }[] | NotesFailure>;
    /** The practice account, with pretend money. */
    practice?(): Promise<MoneyPractice | NotesFailure>;
    /** `[time in ms, worth in dollars]`. */
    practiceLine?(range: string): Promise<[number, number][] | NotesFailure>;
    /** Places an order with pretend money. The same `id` is never placed twice. */
    practiceOrder?(order: { id: string; symbol: string; side: 'buy' | 'sell'; kind: 'now' | 'limit' | 'stop'; shares?: number; dollars?: number; price?: number }): Promise<MoneyOrder | NotesFailure>;
    /** Takes back an order that waits, or all of them. */
    cancelPractice?(id?: string): Promise<{ ok: true } | NotesFailure>;
    /** What fits a rule at the last closing prices. */
    ruleMatches?(rule: MoneyRule): Promise<MoneyMatches | MoneyWorking | NotesFailure>;
    /** What a rule would have done since 2016. `id` is the rule's own, so its versions are counted. */
    ruleTest?(id: string, rule: MoneyRule): Promise<MoneyTested | MoneyWorking | NotesFailure>;
    /** The rules the person started: from one book, or all. */
    rulesRunning?(book?: string): Promise<MoneyRun[] | NotesFailure>;
    /** Starts a rule, or goes on with a changed one. It places practice orders only after it was tested as it is. */
    runRule?(run: { book: string; id: string; name: string; rule: MoneyRule; does: 'tell' | 'practice'; floor?: number }): Promise<MoneyRun | NotesFailure>;
    /** Stops a rule at once and takes back its orders that wait; `problem` when one could not be. */
    stopRule?(book: string, id: string): Promise<{ ok: true; problem: string | null } | NotesFailure>;
    stopRules?(): Promise<{ ok: true; problem: string | null } | NotesFailure>;
    removeRule?(book: string, id: string): Promise<{ ok: true } | NotesFailure>;
    onRules?(listener: () => void): () => void;
    /** Whether this version shows what people expect, from a prediction market. It is read only: no bets. */
    questions?(): Promise<{ on: boolean } | NotesFailure>;
    findQuestions?(words: string): Promise<(MoneyAnswer & { event: string })[] | NotesFailure>;
    /** All the answers of one event, each with how it is decided, and how many shares of one of them (`slug`) were traded. */
    question?(event: string, slug: string): Promise<{ title: string | null; traded: number | null; answers: (MoneyAnswer & { rules: string | null; ends: string | null; /** What yes and no cost now; null when nobody offers it. */ yes: number | null; no: number | null })[] } | NotesFailure>;
    /** By question; one the market no longer has is left out. */
    chances?(slugs: string[]): Promise<Record<string, MoneyChance> | NotesFailure>;
    /** `[time in ms, chance]` by question, oldest first. */
    chanceLines?(slugs: string[], span: 'day' | 'week' | 'month' | 'all'): Promise<Record<string, [number, number][]> | NotesFailure>;
  };
  /** The Views app: dashboards kept like notes, as JSON in `views/<folder>/<view>.json`. Only the Tauri shell has it. */
  views?: NonNullable<MobiusBridge['notes']>;
  databases?: {
    list(): Promise<DbInfo[]>;
    create(name: string): Promise<{ ok: true; name: string } | NotesFailure>;
    remove(name: string): Promise<{ ok: true } | NotesFailure>;
    /** A new, empty list: a database a team can change at once. */
    createList?(name: string): Promise<{ ok: true; name: string } | NotesFailure>;
    /** A database or list under another name, or in a folder of databases/ (`Leads` to `Team/Leads`). */
    rename?(name: string, to: string): Promise<{ ok: true; name: string } | NotesFailure>;
    /** The views saved for a database's tables, and setting them all. What comes back is checked by the app before use. */
    views?(name: string): Promise<{ ok: true; views: unknown[] } | NotesFailure>;
    setViews?(name: string, views: DbSavedView[]): Promise<{ ok: true } | NotesFailure>;
    /** Keeps a database as a list from now on (`list`), or a list as a plain database again. */
    setKind?(name: string, list: boolean): Promise<{ ok: true; name: string; list: boolean } | NotesFailure>;
    /** A CSV as a new table; the first row names the columns. */
    importCsv(name: string, table: string, csv: string): Promise<{ ok: true; table: string; columns: string[]; rows: number } | NotesFailure>;
    /** One statement, which may change the database; at most 1000 rows come back. */
    query(name: string, sql: string): Promise<DbResult>;
    /** Every row of a table to workspace/Exports as a .csv or .xlsx file; gives its path in the workspace. */
    export?(name: string, table: string, format: 'csv' | 'xlsx'): Promise<{ ok: true; saved: string } | NotesFailure>;
    /** One statement on a read-only connection (a view's tile): a statement that would change anything is refused. */
    read?(name: string, sql: string): Promise<DbResult>;
    /** Makes a column a pick list with these choices, or a plain column again with none. */
    setChoices?(name: string, table: string, column: string, choices: DbChoice[]): Promise<{ ok: true } | NotesFailure>;
    /** Pictures for a gallery: by rowid, the `data:` picture a column holds (a picture blob, a data: address, or a picture file's path in the workspace). */
    covers?(name: string, table: string, column: string, rowids: number[]): Promise<{ ok: true; covers: Record<string, string> } | NotesFailure>;
    /** Make a column point at another table's rows ('' = plain column again). */
    setLink?(name: string, table: string, column: string, to: string): Promise<{ ok: true } | NotesFailure>;
    /**
     * Makes a column point at another table's rows, its names becoming the rows they name; `add` gives a name no row has
     * a row of its own. Without `keep` nothing changes: it only says what would be found.
     */
    linkNames?(name: string, table: string, column: string, to: string, add: boolean, keep: boolean): Promise<DbLinked | NotesFailure>;
    /** Makes a link column plain again; one of words holds the rows' names once more. */
    unlinkNames?(name: string, table: string, column: string): Promise<{ ok: true; was: [number, DbCell][]; to: string | null } | NotesFailure>;
    /** Takes back a linkNames or an unlinkNames: what the cells held, the rows added to `from`, and the table it linked to. */
    linkBack?(name: string, table: string, column: string, back: DbLinkBack): Promise<{ ok: true } | NotesFailure>;
    /** The rows of a table these names name, by name: only those that one row has. */
    rowsNamed?(name: string, table: string, names: string[]): Promise<{ ok: true; rows: Record<string, number> } | NotesFailure>;
    /** A table for a dashboard: its first rows with what works itself out, links by name, how many rows, and `total` added up over them all. */
    readTable?(name: string, table: string, rows: number, total: string | null): Promise<DbTableRead | NotesFailure>;
    /** Adds a column that works itself out, changes the one called `was`, or takes it away (null). Refused with why when it does not work out. */
    setWork?(name: string, table: string, was: string, work: DbWork | null): Promise<{ ok: true; name?: string } | NotesFailure>;
    /** What one would come to for the first rows: each row's name and its value. Keeps nothing. */
    tryWork?(name: string, table: string, was: string, work: DbWork): Promise<{ ok: true; type: string; rows: [DbCell, DbCell][] } | NotesFailure>;
    /** After a column (or with null, the table) was renamed: columns that work themselves out follow. A table gone has no new name. */
    worksFollow?(name: string, table: string, from: string | null, to: string): Promise<{ ok: true } | NotesFailure>;
    /** Rows of a table whose name matches q, for picking a link. */
    linkRows?(name: string, table: string, q: string): Promise<{ ok: true; rows: DbLinkRow[] } | NotesFailure>;
    /** The names of the given rows of a table. */
    linkLabels?(name: string, table: string, rowids: number[]): Promise<{ ok: true; labels: Record<string, string> } | NotesFailure>;
    /** Rows in other tables whose link columns point at this row. */
    linkedFrom?(name: string, table: string, rowid: number): Promise<{ ok: true; rows: { table: string; column: string; rowid: number; label: string }[] } | NotesFailure>;
    onChanged(listener: (change: DbChange) => void): () => void;
  };
}
