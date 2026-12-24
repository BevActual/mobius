import type { DbColumn, DbTable, DbWork } from '@mobius/shared';
import { COND_OPS, freeName, type CondOp } from './db-view';

/** A formula as people type one: `Qty × Unit price`. The core keeps columns in brackets, `[Qty] × [Unit price]`. */
const WORD = /[\p{L}\p{N}_]/u;

export interface Part { text: string; /** The column these words name. */ column?: string }

/** What was typed, cut where a column's name starts and ends: the longest name counts, whatever its case, and words in quotes are only words. */
export function partsOf(typed: string, columns: readonly string[]): Part[] {
  const names = [...columns].filter(Boolean).sort((a, b) => b.length - a.length);
  const out: Part[] = [];
  let plain = '';
  const flush = () => { if (plain) out.push({ text: plain }); plain = ''; };
  for (let i = 0; i < typed.length;) {
    const ch = typed[i]!;
    if (ch === '"' || ch === '“') {
      const end = typed.slice(i + 1).search(/["”]/);
      const to = end < 0 ? typed.length : i + end + 2;
      plain += typed.slice(i, to);
      i = to;
      continue;
    }
    if (ch === '[') {
      const end = typed.indexOf(']', i);
      const inside = end < 0 ? '' : typed.slice(i + 1, end).trim().toLowerCase();
      const name = names.find((n) => n.toLowerCase() === inside);
      if (name) { flush(); out.push({ text: typed.slice(i, end + 1), column: name }); i = end + 1; continue; }
      const to = end < 0 ? typed.length : end + 1;
      plain += typed.slice(i, to);
      i = to;
      continue;
    }
    const before = typed[i - 1];
    const starts = before === undefined || !WORD.test(before) || !WORD.test(ch);
    const name = starts ? names.find((n) => {
      if (typed.slice(i, i + n.length).toLowerCase() !== n.toLowerCase()) return false;
      const after = typed.slice(i + n.length);
      // `Max(` is the function, not a column called Max.
      return !(after && WORD.test(after[0]!) && WORD.test(n[n.length - 1]!)) && !/^\s*\(/.test(after);
    }) : undefined;
    if (name) { flush(); out.push({ text: typed.slice(i, i + name.length), column: name }); i += name.length; } else { plain += ch; i += 1; }
  }
  flush();
  return out;
}

export const formulaOf = (typed: string, columns: readonly string[]): string => partsOf(typed, columns).map((p) => (p.column ? `[${p.column}]` : p.text)).join('').trim();

/** A kept formula without its brackets, where it still reads the same that way. */
export function typedOf(formula: string, columns: readonly string[]): string {
  const open = formula.replace(/\[([^\]]*)\]/g, '$1');
  return formulaOf(open, columns) === formula ? open : formula;
}

/** Signs as they are read: 2 * 3 is 2 × 3. */
export const prettySigns = (typed: string): string => typed.replace(/ \* /g, ' × ').replace(/ \/ /g, ' ÷ ');

export const HOWS = [
  { id: 'sum', name: 'Add up' }, { id: 'count', name: 'Count' }, { id: 'average', name: 'Average' }, { id: 'min', name: 'Smallest' }, { id: 'max', name: 'Largest' },
] as const;
export type How = (typeof HOWS)[number]['id'];

export const workedOut = (c: DbColumn): boolean => c.works !== undefined;
/** The columns a table keeps, without the ones that work themselves out. */
export const ownColumns = <T extends DbColumn>(columns: readonly T[]): T[] => columns.filter((c) => !workedOut(c));

/** Every column in another table that links to this one. */
export const linksTo = (tables: readonly DbTable[], table: string): { table: string; link: string }[] =>
  tables.flatMap((t) => t.columns.filter((c) => c.link === table).map((c) => ({ table: t.name, link: c.name })));

/** What a computed column does, in a line. */
export function saysOf(w: DbWork): string {
  if (w.kind === 'work') return (w.formula ?? '').replace(/\[([^\]]*)\]/g, '$1');
  if (w.kind === 'look') return `${w.column} of its ${w.link}`;
  const how = HOWS.find((h) => h.id === w.how)?.name ?? 'Add up';
  const where = w.where ? `, where ${w.where.column} ${COND_OPS.find((o) => o.op === w.where!.op)?.name ?? ''} ${w.where.value}`.trimEnd() : '';
  return w.how === 'count' ? `How many ${w.table} link here${where}` : `${how} ${w.column} of the ${w.table} that link here${where}`;
}

/** A name to give a column not named yet: the one it looks up, the table it counts, or what it adds up. */
export function nameFor(w: DbWork, taken: readonly string[]): string {
  const base = w.kind === 'look' ? w.column : w.kind === 'add' ? (w.how === 'count' ? w.table : `${w.how === 'sum' ? 'Total' : HOWS.find((h) => h.id === w.how)?.name ?? ''} ${w.column ?? ''}`.trim()) : '';
  return base ? freeName(base, [...taken]) : '';
}

/** What Mobius is asked for a formula said in words. It gets the columns' names and kinds, and nothing in the rows. */
export function wordsPrompt(words: string, table: string, columns: readonly DbColumn[]): string {
  return [
    `Write one formula for a new column in the table "${table}" that gives: ${words.trim()}`,
    `Its columns: ${columns.map((c) => `[${c.name}]${c.type ? ` (${c.type})` : ''}`).join(', ')}.`,
    'A formula may use only: columns in square brackets, numbers, "words in quotes", + - * / & (joins words), = <> < > <= >=, brackets, and IF(test, then, otherwise), AND, OR, NOT, ROUND(number, places), ABS, MIN, MAX, DAYS(from, to), YEAR, MONTH, TODAY.',
    'Answer with the formula alone on one line, with nothing before or after it. Use no tools.',
  ].join('\n');
}

/** The formula in Mobius's answer: its first line that is one. */
export function formulaIn(answer: string): string | null {
  const lines = answer.replace(/```\w*/g, '').split('\n').map((l) => l.trim().replace(/^`+|`+$/g, '').replace(/^=\s*/, '').trim()).filter(Boolean);
  return lines.find((l) => /\[[^\]]+\]/.test(l)) ?? (lines.length === 1 ? lines[0]! : null);
}

export const isOp = (v: string): v is CondOp => COND_OPS.some((o) => o.op === v);
