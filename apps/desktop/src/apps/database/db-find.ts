import type { DbCell, DbColumn } from '@mobius/shared';
import { parseWhen } from '../../common/time/when-said';
import { addDays, isoDay, localDate, weekStart } from '../../common/time/calendar-view';
import { dateWords, DUE, looksOf, MONEY, stateMeaning, type ColumnLook } from './db-look';
import { COND_OPS, dayOf, type Cond } from './db-view';

/**
 * Finding rows in words, with no model: what is typed is matched against what the table holds, so "late parts from
 * Veltro" is State is Late and Supplier is Veltro. Words that match nothing the table is known to hold look in every
 * column, as the filter always did.
 */
export interface KnownColumn { name: string; kind: 'words' | 'state' | 'link' | 'number' | 'date'; title?: boolean }
/** A value a column holds: as it is kept, and as people say it (a linked row by its name). */
export interface KnownValue { column: string; value: string; said: string }
export interface Known { /** Two things true of one row, to show what can be asked: "late" and "Veltro". */ example: { state?: string; place?: string }; table: string; columns: readonly KnownColumn[]; values: readonly KnownValue[] }
export interface Found { where: Cond[]; text: string }

const NUMBER = /int|real|floa|doub|num|dec/i;
/** Columns whose values something is from. */
const PLACE = /supplier|vendor|maker|brand|city|country|company|client|customer|team|store|source/i;
/** Longer than this is a note, not a name anyone would type. */
const NAME_LONG = 60;

/** What a table holds that can be said, from its first rows; `labels` names the rows its link columns point at. */
export function knownOf(table: string, names: readonly string[], columns: readonly DbColumn[], rows: readonly DbCell[][], labels: Readonly<Record<string, Readonly<Record<string, string>>>> = {}): Known {
  const looks = looksOf(names, columns, rows);
  const out: KnownColumn[] = [];
  const values: KnownValue[] = [];
  names.forEach((name, j) => {
    const c = columns.find((x) => x.name === name);
    const look: ColumnLook['look'] = looks[j]!.look;
    if (look === 'key') return;
    const kind = c?.link ? 'link' : look === 'state' ? 'state' : look === 'date' ? 'date' : (c && NUMBER.test(c.type)) || rows.some((r) => typeof r[j] === 'number') ? 'number' : 'words';
    out.push({ name, kind, ...(look === 'title' ? { title: true } : {}) });
    if (kind === 'number' || kind === 'date' || (look === 'title' && kind === 'words')) return;
    const seen = new Set<string>(kind === 'state' ? looks[j]!.states!.map((s) => s.name) : []);
    for (const r of rows) if (r[j] !== null && r[j] !== undefined && r[j] !== '') seen.add(String(r[j]));
    for (const value of seen) {
      // A name in a link column that no row was found for is still what people see there.
      const said = c?.link && /^\d+$/.test(value) ? labels[c.link]?.[value] : value;
      if (said && said.length <= NAME_LONG) values.push({ column: name, value, said });
    }
  });
  // Something gone wrong is what people come to find; else what the first row has.
  const at = (test: (c: KnownColumn) => boolean) => { const c = out.find(test); return c ? names.indexOf(c.name) : -1; };
  const s = at((c) => c.kind === 'state'), p = at((c) => (c.kind === 'link' || c.kind === 'words') && PLACE.test(c.name));
  const said = (j: number, r: readonly DbCell[] | undefined) => values.find((v) => v.column === names[j] && r && v.value === String(r[j] ?? ''))?.said;
  const row = rows.find((r) => stateMeaning(String(r[s] ?? '')) === 'red') ?? rows.find((r) => said(s, r)) ?? rows[0];
  const state = said(s, row), place = said(p, row);
  return { table, columns: out, values, example: { ...(state ? { state: state.toLowerCase() } : {}), ...(place ? { place } : {}) } };
}

interface Word { said: string; from: number; to: number }
const wordsOf = (text: string): Word[] => [...text.matchAll(/[<>]|[$€£]?[\p{L}\p{N}](?:[\p{L}\p{N}.,'’&/#+-]*[\p{L}\p{N}#+])?/gu)].map((m) => ({ said: m[0].toLowerCase().replaceAll('’', "'"), from: m.index, to: m.index + m[0].length }));
const plain = (text: string): string => wordsOf(text).map((w) => w.said).join(' ');
const single = (w: string): string => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

const NOISE = new Set('show find list get give see me us all any every the a an only just row rows with from by in of on for to at and that which who whose where what are is was were have has had my our please their its those these'.split(' '));
const NOT = new Set(['not', 'except', "isn't", "aren't", 'excluding']);
const NONE = new Set(['no', 'without', 'missing', 'empty', 'blank']);
const MORE: readonly string[][] = [['more', 'than'], ['greater', 'than'], ['over'], ['above'], ['>']];
const LESS: readonly string[][] = [['less', 'than'], ['fewer', 'than'], ['under'], ['below'], ['<']];

const numberSaid = (w: string | undefined): { value: number; money: boolean } | null => {
  const m = /^([$€£]?)(\d[\d,]*(?:\.\d+)?)(k?)$/.exec(w ?? '');
  return m ? { value: Number(m[2]!.replaceAll(',', '')) * (m[3] ? 1000 : 1), money: m[1] !== '' } : null;
};

/** The first and last day of what the words from `at` say, and how many words that took. */
function daysAt(words: readonly Word[], at: number, now: Date): { from: Date; to: Date; took: number } | null {
  const one = words[at]?.said, two = words[at + 1]?.said;
  const day = (d: Date, took: number) => ({ from: d, to: d, took });
  if (one === 'today') return day(now, 1);
  if (one === 'yesterday') return day(addDays(now, -1), 1);
  if (one === 'tomorrow') return day(addDays(now, 1), 1);
  const by = one === 'this' ? 0 : one === 'next' ? 1 : one === 'last' ? -1 : null;
  if (by !== null && two === 'week') { const from = addDays(weekStart(now), 7 * by); return { from, to: addDays(from, 6), took: 2 }; }
  if (by !== null && two === 'month') return { from: new Date(now.getFullYear(), now.getMonth() + by, 1), to: new Date(now.getFullYear(), now.getMonth() + by + 1, 0), took: 2 };
  for (let took = Math.min(4, words.length - at); took > 0; took--) {
    const said = words.slice(at, at + took).map((w) => w.said).join(' ');
    // A bare number is a number.
    if (/^\d+$/.test(said)) continue;
    const got = parseWhen(`x ${said}`, now);
    if (got?.text !== 'x' || got.repeat || got.to) continue;
    let d = localDate(got.due);
    // Rows look back as often as ahead: with no year said, the nearer one is meant.
    if (/[a-z]{3}/.test(said) && /\d/.test(said) && !/\d{4}/.test(said)) {
      const before = new Date(d.getFullYear() - 1, d.getMonth(), d.getDate());
      if (now.getTime() - before.getTime() < d.getTime() - now.getTime()) d = before;
    }
    return day(d, took);
  }
  return null;
}

/** What the words ask for: conditions on columns, and the words left to look for in every column. */
export function findIn(typed: string, known: Known, now = new Date()): Found {
  const words = wordsOf(typed);
  const where: Cond[] = [];
  const left: { word: Word; at: number }[] = [];
  const add = (column: string, op: Cond['op'], value = '') => { if (!where.some((c) => c.column === column && c.op === op && c.value === value)) where.push({ column, op, value }); };
  const values = new Map<string, KnownValue[]>();
  for (const v of known.values) { const k = plain(v.said); if (k) values.set(k, [...(values.get(k) ?? []), v]); }
  const names = new Map(known.columns.map((c) => [plain(c.name.replaceAll('_', ' ')), c]));
  const table = plain(known.table.replaceAll('_', ' '));
  const longest = <T>(at: number, from: ReadonlyMap<string, T>): { hit: T; took: number } | null => {
    for (let took = Math.min(6, words.length - at); took > 0; took--) {
      const said = words.slice(at, at + took).map((w) => w.said).join(' ');
      const hit = from.get(said) ?? (took === 1 ? from.get(single(said)) : undefined);
      if (hit !== undefined) return { hit, took };
    }
    return null;
  };
  const starts = (at: number, all: readonly string[][]) => all.find((w) => w.every((x, i) => words[at + i]?.said === x))?.length ?? 0;
  const dates = known.columns.filter((c) => c.kind === 'date');
  const dateColumn = (said: KnownColumn | null) => (said?.kind === 'date' ? said : dates.find((c) => DUE.test(c.name)) ?? dates[0])?.name;
  const numbers = known.columns.filter((c) => c.kind === 'number');
  const numberColumn = (said: KnownColumn | null, money: boolean): string | undefined => {
    if (said?.kind === 'number') return said.name;
    if (numbers.length === 1) return numbers[0]!.name;
    const priced = numbers.filter((c) => MONEY.test(c.name));
    // With several columns of numbers, only the one of money can be meant without its name.
    const one = priced.length > 1 && money ? priced.filter((c) => /price|cost/i.test(c.name)) : priced;
    return one.length === 1 ? one[0]!.name : undefined;
  };
  const between = (column: string, a: Date, b: Date) => {
    if (isoDay(a) === isoDay(b)) add(column, 'is', isoDay(a));
    else { add(column, 'gt', isoDay(addDays(a, -1))); add(column, 'lt', isoDay(addDays(b, 1))); }
  };
  let column: KnownColumn | null = null, named: Word | null = null, not = false;
  for (let at = 0; at < words.length;) {
    const w = words[at]!.said;
    if (NONE.has(w)) {
      const skip = /^(?:an?|any|the)$/.test(words[at + 1]?.said ?? '') ? 1 : 0;
      const of = longest(at + 1 + skip, names);
      if (of) { add(of.hit.name, 'empty'); at += 1 + skip + of.took; column = null; continue; }
      if (column) { add(column.name, not ? 'filled' : 'empty'); at += 1; column = null; not = false; continue; }
    }
    if (NOT.has(w)) { not = true; at += 1; continue; }
    // A value the table holds, in the column just named or wherever it is.
    const value = longest(at, values);
    if (value) {
      const here: KnownValue[] = column ? value.hit.filter((v) => v.column === column!.name) : [];
      const from = here.length ? here : value.hit;
      const states = from.filter((v) => known.columns.find((c) => c.name === v.column)?.kind === 'state');
      const pick = from.length === 1 ? from[0]! : states.length === 1 ? states[0]! : null;
      if (pick) { add(pick.column, not ? 'isNot' : 'is', pick.value); at += value.took; column = null; not = false; continue; }
    }
    const more = starts(at, MORE), less = more ? 0 : starts(at, LESS);
    if (more || less) {
      const n = numberSaid(words[at + more + less]?.said);
      const after = n ? longest(at + more + less + 1, names) : null;
      const of = n && numberColumn(after?.hit.kind === 'number' ? after.hit : column, n.money);
      if (n && of) { add(of, more ? 'gt' : 'lt', String(n.value)); at += more + less + 1 + (after?.hit.name === of ? after.took : 0); column = null; continue; }
    }
    const n = column?.kind === 'number' ? numberSaid(w) : null;
    if (n) { add(column!.name, not ? 'isNot' : 'is', String(n.value)); at += 1; column = null; not = false; continue; }
    const on = dateColumn(column);
    if (on) {
      const side = ({ before: 'before', by: 'by', until: 'by', after: 'after', since: 'since', from: 'since' } as Record<string, string>)[w];
      const days = daysAt(words, side ? at + 1 : at, now);
      if (days) {
        if (side === 'before') add(on, 'lt', isoDay(days.from));
        else if (side === 'by') add(on, 'lt', isoDay(addDays(days.to, 1)));
        else if (side === 'after') add(on, 'gt', isoDay(days.to));
        else if (side === 'since') add(on, 'gt', isoDay(addDays(days.from, -1)));
        else between(on, days.from, days.to);
        at += days.took + (side ? 1 : 0); column = null; continue;
      }
      const past = w === 'overdue' || w === 'late' ? 1 : w === 'past' && words[at + 1]?.said === 'due' ? 2 : 0;
      if (past) {
        add(on, 'lt', isoDay(now));
        // What is done is not late.
        for (const v of known.values) if (known.columns.find((c) => c.name === v.column)?.kind === 'state' && stateMeaning(v.said) === 'green') add(v.column, 'isNot', v.value);
        at += past; column = null; continue;
      }
    }
    const col = w === table ? null : longest(at, names);
    if (col) { column = col.hit; named = words[at]!; at += col.took; continue; }
    if (NOISE.has(w) || w === table || single(w) === single(table)) { at += 1; continue; }
    left.push({ word: words[at]!, at });
    at += 1;
  }
  // The start of a linked row's name, which its own column keeps only as a number.
  const links = known.values.filter((v) => known.columns.find((c) => c.name === v.column)?.kind === 'link');
  const rest = left.filter(({ word, at }) => {
    if (word.said.length < 3 || left.some((x) => Math.abs(x.at - at) === 1)) return true;
    const hits = links.filter((v) => plain(v.said).startsWith(word.said));
    if (hits.length !== 1) return true;
    add(hits[0]!.column, 'is', hits[0]!.value);
    return false;
  });
  // Words side by side stay together as they were typed: "side glass", not each word anywhere.
  const text = rest.length === 0 ? '' : typed.slice(rest[0]!.word.from, rest[rest.length - 1]!.word.to);
  const together = rest.every((x, i) => i === 0 || typed.slice(rest[i - 1]!.word.to, x.word.from).trim() === '' || x.at === rest[i - 1]!.at + 1);
  // A column's name and nothing said about it is a word to look for.
  if (rest.length === 0 && where.length === 0 && column && named) return { where, text: typed.slice(named.from, named.from + 60).trim() };
  return { where, text: together ? text : rest.map((x) => typed.slice(x.word.from, x.word.to)).join(' ') };
}

/** A condition in words: "Supplier is Veltro", "Due is before Jan 5". */
export function condWords(c: Cond, known: Known | null): string {
  const kind = known?.columns.find((x) => x.name === c.column)?.kind;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(c.value.trim()) && dayOf(c.value) ? dateWords(c.value) : null;
  const value = kind === 'link' ? known!.values.find((v) => v.column === c.column && v.value === c.value)?.said ?? c.value : date ?? c.value;
  if (date && c.op === 'gt') return `${c.column} is after ${value}`;
  if (date && c.op === 'lt') return `${c.column} is before ${value}`;
  const op = COND_OPS.find((o) => o.op === c.op)!;
  return op.needsValue ? `${c.column} ${op.name} ${value}` : `${c.column} ${op.name}`;
}

/** Something this table can be asked, from its own first rows; a plain line when nothing stands out. */
export function exampleFor(known: Known | null): string {
  if (!known) return 'Find in words';
  const table = known.table.replaceAll('_', ' ').toLowerCase();
  const { state, place } = known.example;
  const lines = [state && place && `Show ${state} ${table} from ${place}`, state && `Show ${state} ${table}`, `Find in ${table}`];
  return lines.find((l): l is string => typeof l === 'string' && l.length <= 40) ?? 'Find in words';
}
