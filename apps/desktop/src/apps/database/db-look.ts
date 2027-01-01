import type { DbCell, DbChoice } from '@mobius/shared';
import { CHOICE_COLOURS, choicesFrom, columnDecimals, dayOf, showCellIn } from './db-view';

/**
 * How a table's values are drawn, worked out from what they hold: states as colored pills, dates as people write them,
 * and the column that names each row. Only the drawing: the values in the database stay as they are.
 */
type Column = { name: string; type: string; choices?: readonly DbChoice[]; works?: unknown };

const NUMBER = /int|real|floa|doub|num|dec/i;
const isNumber = (c: Column) => NUMBER.test(c.type);
const isKey = (c: Column) => /^id$/i.test(c.name);

/** Columns whose name says they hold one of a few states. */
const STATES = /^(status|state|stage|phase|priority|severity|progress|result|outcome|health|condition|level|type|kind|category|tag)$/i;
/** What a state means, by its words, and the color that says so. */
const MEANINGS: readonly [RegExp, DbChoice['colour']][] = [
  [/^(not started|to ?do|backlog|draft|new|open|idea|none|low|unknown|n\/a)$/i, 'stone'],
  [/\b(cancell?ed|rejected|blocked|failed|overdue|late|lost|critical|urgent|unpaid|broken|expired)\b/i, 'red'],
  [/\b(received|done|complete[d]?|approved|paid|shipped|delivered|passed|active|won|resolved|closed|finished|ready|yes|live)\b/i, 'green'],
  [/\b(in transit|in progress|doing|started|building|sent|under way|running|testing)\b/i, 'blue'],
  [/\b(ordered|pending|waiting|on hold|paused|scheduled|planned|review|high|quoted)\b/i, 'amber'],
  [/\b(medium|normal)\b/i, 'yellow'],
];
const COURSE: readonly DbChoice['colour'][] = ['stone', 'amber', 'blue', 'yellow', 'green', 'red'];
/** The most different values a column can hold and still read as a set of states. */
const FEW = 12;

/** The color that says what a state means, for the states everybody knows: green is done, red has gone wrong. */
export const stateMeaning = (name: string): DbChoice['colour'] | undefined => MEANINGS.find(([words]) => words.test(name.trim()))?.[1];

/** A column's states with their colors: the ones it was given, or the ones its values show it has. */
export function statesOf(column: Column, values: readonly DbCell[]): readonly DbChoice[] | undefined {
  if (column.choices?.length) return column.choices;
  if (isNumber(column) || isKey(column)) return undefined;
  const filled = values.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  const found = choicesFrom(filled);
  if (found.length === 0 || found.length > FEW || found.some((c) => c.name.length > 24) || dayOf(filled[0]!)) return undefined;
  const known = found.filter((c) => stateMeaning(c.name)).length;
  // By its name, as long as its values repeat; or by its values, when each one is a state everybody knows.
  if (!(STATES.test(column.name.trim()) && (known > 0 || found.length < filled.length)) && !(known === found.length && found.length > 1)) return undefined;
  // In the order work goes (not started, waiting, under way, done, gone wrong), then of name, so a state keeps its
  // place and its color from page to page.
  const spare = CHOICE_COLOURS.filter((c) => !found.some((f) => stateMeaning(f.name) === c));
  let next = 0;
  const step = (c: DbChoice) => { const at = COURSE.indexOf(stateMeaning(c.name) ?? 'yellow'); return at < 0 ? COURSE.length : at; };
  return [...found].sort((a, b) => step(a) - step(b) || a.name.localeCompare(b.name)).map((c) => ({ name: c.name, colour: stateMeaning(c.name) ?? spare[next++ % spare.length]! }));
}

/** Which column names each row: the first that holds words, not the key nor one in `not`. -1 with none. */
export const titleColumn = (names: readonly string[], columns: readonly Column[], not: readonly number[] = []): number =>
  names.findIndex((name, j) => { const c = columns.find((x) => x.name === name) ?? { name, type: '' }; return !not.includes(j) && !isKey(c) && !isNumber(c); });

/** A date as people write it: `Dec 17`, with its year when that is not this year, and its time when it has one. */
export function dateWords(v: DbCell, now = new Date()): string | null {
  const d = dayOf(v);
  if (!d) return null;
  const [y, m, day] = d.day.split('-').map(Number) as [number, number, number];
  const words = new Date(y, m - 1, day).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(y === now.getFullYear() ? {} : { year: 'numeric' }) });
  const time = /^[T ](\d{2}):(\d{2})/.exec(d.rest);
  if (time) return `${words}, ${new Date(y, m - 1, day, Number(time[1]), Number(time[2])).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
  return d.rest.trim() === '' ? words : null;
}

/** Columns of days something has to be done by. */
export const DUE = /due|deadline|expir|renew|until/i;
/** Columns of money, by their name. */
export const MONEY = /price|cost|amount|total|paid|fee|budget|spent|salary|rent/i;

export type Look = 'key' | 'title' | 'date' | 'state' | 'plain';
export interface ColumnLook { look: Look; states?: readonly DbChoice[]; decimals: number }

/** Every column's look, from the rows on screen. */
export function looksOf(names: readonly string[], columns: readonly Column[], rows: readonly DbCell[][]): ColumnLook[] {
  const title = titleColumn(names, columns);
  return names.map((name, j) => {
    const c = columns.find((x) => x.name === name) ?? { name, type: '' };
    const most = columnDecimals(rows, j);
    // Money has two decimals, whatever this page happens to hold.
    // What was worked out has as many as it takes to read, not every place a division gives.
    const enough = c.works && most > 2 ? (rows.some((r) => typeof r[j] === 'number' && Math.abs(r[j]) >= 1) ? 2 : Math.min(most, 4)) : most;
    const decimals = most === 1 && MONEY.test(name) ? 2 : enough;
    if (isKey(c)) return { look: 'key', decimals };
    if (j === title && !c.choices?.length) return { look: 'title', decimals };
    const values = rows.map((r) => r[j] ?? null);
    const states = statesOf(c, values);
    if (states) return { look: 'state', states, decimals };
    const filled = values.filter((v) => v !== null && v !== '');
    return { look: filled.length > 0 && filled.every((v) => dateWords(v) !== null) ? 'date' : 'plain', decimals };
  });
}

/** A value in words, as its column shows it. */
export const wordsIn = (v: DbCell, look: ColumnLook | undefined): string => (look?.look === 'date' ? dateWords(v) : null) ?? showCellIn(v, look?.decimals ?? 0);

/** The column of states a board or a calendar is colored by, or -1. */
export const stateColumn = (looks: readonly ColumnLook[]): number => looks.findIndex((l) => l.look === 'state');
