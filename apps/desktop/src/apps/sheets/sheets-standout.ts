import { hasFooter, numberIn, refsIn, worthOf, type Range } from './sheets-view';
import { pivotFields, tableAround } from './sheets-pivot';
import { apartChance, chiSquareTail, overlapChance, ranks, sameWayChance, shuffled, steady, together, togetherChance } from './sheets-chance';

/**
 * What stands out in a table (docs/guide/what-stands-out.md): every pair of columns is looked at in two thirds of the
 * rows, and what looks like something there is tried in the third kept back. Looking at many pairs always turns something
 * up, so it says how many were looked at and how many would look like something by chance alone. Which rows are kept back
 * depends only on how many there are, so looking again can't change the answer. No AI model has a part in it.
 */

/** At most this many columns and rows, and names in one column. */
export const MAX_COLUMNS = 30;
export const MAX_ROWS = 20_000;
export const MAX_NAMES = 12;
/** A pair needs this many rows with both filled in, and a group this many of them. */
export const FEWEST_ROWS = 24;
const FEWEST_IN_GROUP = 6;
/** Looks like something: chance alone would do it less than 1 time in 20, and it isn't too small to matter. */
const LOOKS = 0.05;
const SMALLEST = 0.1;

export interface Column {
  /** Its place in the table, from 0. */
  at: number;
  name: string;
  /** Its number in each row, or which of its names is there; null where it is empty or can't be read. */
  values: (number | null)[];
  names: string[] | null;
  /** Its numbers are days or times. */
  when?: boolean;
}

export type Claim =
  /** Where a is higher, b is higher too (way 1) or lower (-1). */
  | { is: 'along'; way: 1 | -1 }
  /** Column b is higher in group `high` of column a than in group `low`. */
  | { is: 'apart'; high: number; low: number }
  /** Rows in group `where` of column a are more often `more` in column b. */
  | { is: 'often'; where: number; more: number };

export interface Find {
  a: Column;
  b: Column;
  claim: Claim;
  /** held: there in the rows kept back too. unsure: about as strong there, but too few rows to tell. gone: not there. */
  state: 'held' | 'unsure' | 'gone';
  /** How strong it is in the rows it was found in, and in those kept back: 0 to 1, below 0 when it goes the other way. */
  found: number;
  kept: number;
  /** The chance of the rows kept back showing it this strongly when there is nothing to it. */
  chance: number;
  /** Something else that could be behind it, in words. */
  but?: string;
  /** The rows it was read from (0 = the table's first), and whether each was kept back. */
  rows: { row: number; kept: boolean }[];
}

export interface StandsOut {
  finds: Find[];
  /** Pairs looked at; and pairs left out since one column is worked out from the other. */
  looked: number;
  worked: number;
  /** Columns left out since they say the same as another in other units, such as inches beside cm. */
  echoes: { name: string; of: string }[];
  rows: number;
  /** The sheet's row of the table's first row, 0 = row 1. */
  first: number;
}

/** A column's name in a sentence, without the unit after it: `Period (s)` is Period. */
export const plainName = (c: Column) => c.name.replace(/\s*[([][^()[\]]{1,12}[)\]]\s*$/, '') || c.name;

/** The table to look at: the one around the chosen cell, or else the first on the sheet; without its row of totals. */
export function tableFor(cells: readonly (readonly string[])[], r: number, c: number): Range | null {
  let table = tableAround(cells, r, c);
  for (let y = 0; !table && y < cells.length; y++) { const x = cells[y]!.findIndex((t) => t !== ''); if (x >= 0) table = tableAround(cells, y, x); }
  return table && table.r1 === cells.length - 1 && table.r1 > table.r0 + 1 && hasFooter(cells) ? { ...table, r1: table.r1 - 1 } : table;
}

/** The columns that can be looked at: numbers and days, or a few names that come back. */
export function columnsOf(values: readonly (readonly string[])[], table: Range): { columns: Column[]; first: number } {
  // A table whose first row is all numbers has no headings.
  const top = (values[table.r0] ?? []).slice(table.c0, table.c1 + 1).filter((t) => t.trim());
  const first = top.length > 0 && top.every((t) => worthOf(t) !== null) ? table.r0 : table.r0 + 1;
  const names = pivotFields(first === table.r0 ? [] : values, first === table.r0 ? { ...table, r0: 0 } : table);
  const columns = names.flatMap((name, at): Column[] => {
    const texts = Array.from({ length: Math.max(0, table.r1 - first + 1) }, (_, i) => (values[first + i]?.[table.c0 + at] ?? '').trim());
    const filled = texts.filter(Boolean), numbers = texts.map((t) => (t ? worthOf(t) : null)), read = numbers.filter((n) => n !== null).length;
    const kinds = new Map<string, string>();
    for (const t of filled) if (!kinds.has(t.toLowerCase())) kinds.set(t.toLowerCase(), t);
    if (kinds.size < 2) return [];
    if (read > filled.length * 0.8 && kinds.size > 2) return [{ at, name, values: numbers, names: null, ...(filled.some((t) => worthOf(t) !== null && numberIn(t) === null) ? { when: true } : {}) }];
    if (kinds.size > MAX_NAMES || kinds.size > filled.length / 3) return [];
    const keys = [...kinds.keys()].sort((x, y) => (worthOf(x) ?? 0) - (worthOf(y) ?? 0) || x.localeCompare(y));
    return [{ at, name, values: texts.map((t) => (t ? keys.indexOf(t.toLowerCase()) : null)), names: keys.map((k) => kinds.get(k)!) }];
  });
  return { columns, first };
}

/** For each column of the table, the columns its formulas are worked out from, near or far. */
function workedFrom(cells: readonly (readonly string[])[], table: Range): Set<number>[] {
  const direct = Array.from({ length: table.c1 - table.c0 + 1 }, (_, c) => {
    const out = new Set<number>();
    for (let r = table.r0; r <= table.r1; r++) for (const g of refsIn(cells[r]?.[table.c0 + c] ?? '')) for (let x = Math.max(g.c0, table.c0); x <= Math.min(g.c1, table.c1); x++) if (g.r1 >= table.r0 && g.r0 <= table.r1) out.add(x - table.c0);
    return out;
  });
  return direct.map((_, c) => {
    const seen = new Set<number>([c]), next = [c];
    while (next.length) for (const x of direct[next.pop()!]!) if (!seen.has(x)) { seen.add(x); next.push(x); }
    return seen;
  });
}

/** Without the columns that only say another again; of two alike, the one that was measured stays rather than the one worked out. */
function withoutEchoes(all: readonly Column[], from: readonly Set<number>[]): { columns: Column[]; echoes: StandsOut['echoes'] } {
  const kept: Column[] = [], echoes: StandsOut['echoes'] = [];
  for (const c of [...all].sort((p, q) => Number(from[p.at]!.size > 1) - Number(from[q.at]!.size > 1) || p.at - q.at)) {
    const of = c.names ? undefined : kept.find((k) => {
      if (k.names) return false;
      const both = c.values.flatMap((v, r) => (v !== null && k.values[r] !== null ? [r] : []));
      return both.length >= FEWEST_ROWS && Math.abs(together(both.map((r) => c.values[r]!), both.map((r) => k.values[r]!)) ?? 0) > 0.99999;
    });
    if (of) echoes.push({ name: plainName(c), of: plainName(of) }); else kept.push(c);
  }
  return { columns: kept.sort((p, q) => p.at - q.at), echoes };
}

interface Seen { x: number[]; y: number[] }
const share = (s: Seen, where: (x: number) => boolean, more: number) => { let n = 0, hit = 0; s.x.forEach((x, i) => { if (where(x)) { n++; if (s.y[i] === more) hit++; } }); return n ? hit / n : 0; };

/** How strongly the rows show a claim: 1 fully, 0 not at all, below 0 the other way. */
function strength(claim: Claim, s: Seen): number {
  if (claim.is === 'along') return (together(ranks(s.x), ranks(s.y)) ?? 0) * claim.way;
  if (claim.is === 'often') return share(s, (x) => x === claim.where, claim.more) - share(s, (x) => x !== claim.where, claim.more);
  const two = pairOf(claim, s), high = two.x.reduce((a, b) => a + b, 0), low = two.x.length - high;
  if (!high || !low) return 0;
  const place = ranks(two.y);
  return (2 * (place.reduce((a, p, i) => a + p * two.x[i]!, 0) / high - (high + 1) / 2)) / low - 1;
}
/** Only the rows of the two groups a claim is about: x is 1 in the high one. */
function pairOf(claim: { high: number; low: number }, s: Seen): Seen {
  const keep = s.x.flatMap((x, i) => (x === claim.high || x === claim.low ? [i] : []));
  return { x: keep.map((i) => (s.x[i] === claim.high ? 1 : 0)), y: keep.map((i) => s.y[i]!) };
}
/** The chance of the rows showing a claim this strongly, the same way round, when there is nothing to it. */
function chanceOf(claim: Claim, s: Seen): number {
  if (claim.is === 'along') return sameWayChance(ranks(s.x), ranks(s.y), claim.way);
  if (claim.is === 'apart') { const two = pairOf(claim, s); return sameWayChance(two.x, ranks(two.y), 1); }
  let a = 0, b = 0, both = 0;
  s.x.forEach((x, i) => { const p = x === claim.where, q = s.y[i] === claim.more; if (p) a++; if (q) b++; if (p && q) both++; });
  return overlapChance(both, a, b, s.x.length);
}

/** Looks at a pair in the rows it may see: null when it can't be read, else its claim if it looks like something. */
function look(a: Column, b: Column, s: Seen): { claim: Claim | null } | null {
  const n = s.x.length;
  if (!a.names && !b.names) {
    const r = together(ranks(s.x), ranks(s.y));
    if (r === null) return null;
    return { claim: togetherChance(r, n) < LOOKS && Math.abs(r) >= SMALLEST ? { is: 'along', way: r > 0 ? 1 : -1 } : null };
  }
  const groups = a.names!.length, many = new Array<number>(groups).fill(0);
  s.x.forEach((x) => { many[x]!++; });
  if (!b.names) {
    // Groups with too few rows are left out of it.
    const ok = many.flatMap((m, g) => (m >= FEWEST_IN_GROUP ? [g] : []));
    if (ok.length < 2) return null;
    const keep = s.x.flatMap((x, i) => (ok.includes(x) ? [i] : [])), y = keep.map((i) => s.y[i]!), g = keep.map((i) => ok.indexOf(s.x[i]!));
    if (new Set(y).size < 2) return null;
    if (apartChance(y, g, ok.length) >= LOOKS) return { claim: null };
    const place = ranks(y), mean = ok.map((_, k) => { const at = place.filter((_p, i) => g[i] === k); return at.reduce((p, q) => p + q, 0) / at.length; });
    const claim: Claim = { is: 'apart', high: ok[mean.indexOf(Math.max(...mean))]!, low: ok[mean.indexOf(Math.min(...mean))]! };
    return { claim: strength(claim, s) >= SMALLEST ? claim : null };
  }
  const kinds = b.names.length, of = new Array<number>(kinds).fill(0), table = Array.from({ length: groups }, () => new Array<number>(kinds).fill(0));
  s.x.forEach((x, i) => { table[x]![s.y[i]!]!++; of[s.y[i]!]!++; });
  const rows = many.flatMap((m, i) => (m ? [i] : [])), cols = of.flatMap((m, i) => (m ? [i] : []));
  if (rows.length < 2 || cols.length < 2) return null;
  // The usual rule for reading counts by a curve: hardly any box may expect fewer than 5 rows, and none fewer than 1.
  let chi = 0, few = 0, best = 0, claim: Claim | null = null;
  for (const r of rows) for (const c of cols) {
    const expect = (many[r]! * of[c]!) / n, off = table[r]![c]! - expect;
    if (expect < 1) return null;
    if (expect < 5) few++;
    chi += (off * off) / expect;
    const clear = off / Math.sqrt(expect * (1 - many[r]! / n) * (1 - of[c]! / n));
    if (clear > best) { best = clear; claim = { is: 'often', where: r, more: c }; }
  }
  if (few > rows.length * cols.length * 0.2) return null;
  return { claim: claim && chiSquareTail(chi, (rows.length - 1) * (cols.length - 1)) < LOOKS && strength(claim, s) >= SMALLEST ? claim : null };
}

/** Whether the order of the rows could be behind it: both change along the way, or one group mostly comes after the other. */
function behind(a: Column, b: Column, claim: Claim, s: Seen, order: readonly number[]): string | undefined {
  if (claim.is === 'often') return undefined;
  const keep = claim.is === 'apart' ? s.x.flatMap((x, i) => (x === claim.high || x === claim.low ? [i] : [])) : s.x.map((_, i) => i);
  const x = claim.is === 'apart' ? pairOf(claim, s).x : ranks(s.x), y = ranks(keep.map((i) => s.y[i]!)), o = ranks(keep.map((i) => order[i]!));
  const xo = together(x, o) ?? 0, yo = together(y, o) ?? 0, xy = together(x, y) ?? 0;
  // A column that is itself the order of the rows, such as a date, is what the find is about.
  if (claim.is === 'along' && (Math.abs(xo) > 0.98 || Math.abs(yo) > 0.98)) return undefined;
  if (claim.is === 'apart' && Math.abs(xo) > 0.6) {
    const [late, early] = xo > 0 ? [claim.high, claim.low] : [claim.low, claim.high];
    return `The rows for ${a.names![late]} mostly come after those for ${a.names![early]}, so anything that changed in between could be behind it.`;
  }
  const left = (xy - xo * yo) / Math.sqrt((1 - xo * xo) * (1 - yo * yo));
  if (Number.isFinite(left) && togetherChance(left, x.length, 1) > LOOKS) return `${claim.is === 'along' ? plainName(a) : `Which ${plainName(a)}`} and ${plainName(b)} both change from the first row to the last, so anything that changed along the way could be behind it.`;
  return undefined;
}

/** A group the claim is about is hardly there in the rows kept back, so they can't say either way. */
const tooFew = ({ a, claim, rows }: Find) => claim.is !== 'along' && (claim.is === 'apart' ? [claim.high, claim.low] : [claim.where]).some((g) => rows.filter((r) => r.kept && a.values[r.row] === g).length < 3);

export function standsOut(cells: readonly (readonly string[])[], values: readonly (readonly string[])[], table: Range | null): StandsOut | { error: string } {
  if (!table) return { error: 'This sheet is empty.' };
  const { columns: all, first } = columnsOf(values, table), rows = table.r1 - first + 1;
  const from = workedFrom(cells, table), { columns, echoes } = withoutEchoes(all, from);
  if (columns.length < 2) return { error: 'This needs at least two columns of numbers, or of a few names that come back.' };
  if (rows < FEWEST_ROWS) return { error: `This needs at least ${FEWEST_ROWS} rows, so that some can be kept back to check with. This table has ${rows}.` };
  if (rows > MAX_ROWS) return { error: `This table has ${rows.toLocaleString()} rows. Up to ${MAX_ROWS.toLocaleString()} can be looked at here.` };
  if (columns.length > MAX_COLUMNS) return { error: `This table has ${columns.length} columns to compare. Up to ${MAX_COLUMNS} can be looked at here.` };
  const kept = new Uint8Array(rows);
  shuffled(Array.from({ length: rows }, (_, i) => i), steady(rows)).slice(0, Math.floor(rows / 3)).forEach((r) => { kept[r] = 1; });
  let looked = 0, worked = 0;
  const leads: Find[] = [];
  for (let i = 0; i < columns.length; i++) for (let j = i + 1; j < columns.length; j++) {
    // Names first, then numbers: “Period by Timer”, never the other way round.
    const [a, b] = columns[j]!.names && !columns[i]!.names ? [columns[j]!, columns[i]!] : [columns[i]!, columns[j]!];
    if ([...from[a.at]!].some((c) => from[b.at]!.has(c))) { worked++; continue; }
    const both: number[] = [];
    for (let r = 0; r < rows; r++) if (a.values[r] !== null && b.values[r] !== null) both.push(r);
    if (both.length < FEWEST_ROWS) continue;
    const pick = (list: readonly number[]): Seen => ({ x: list.map((r) => a.values[r]!), y: list.map((r) => b.values[r]!) });
    const whole = pick(both);
    const [seen, back] = [pick(both.filter((r) => !kept[r])), pick(both.filter((r) => kept[r]))];
    const saw = look(a, b, seen);
    if (!saw) continue;
    looked++;
    if (!saw.claim) continue;
    const { claim } = saw, but = behind(a, b, claim, whole, both);
    leads.push({ a, b, claim, state: 'gone', found: strength(claim, seen), kept: strength(claim, back), chance: chanceOf(claim, back), ...(but ? { but } : {}), rows: both.map((row) => ({ row, kept: kept[row] === 1 })) });
  }
  // The more that is tried in the rows kept back, the surer each must be (Holm's way of counting that in).
  leads.sort((p, q) => p.chance - q.chance);
  let holds = true;
  leads.forEach((find, i) => {
    holds &&= find.chance <= LOOKS / (leads.length - i);
    find.state = holds ? 'held' : tooFew(find) || (find.kept > 0 && find.kept >= find.found / 2) ? 'unsure' : 'gone';
  });
  const at = { held: 0, unsure: 1, gone: 2 };
  return { finds: leads.sort((p, q) => at[p.state] - at[q.state] || q.kept - p.kept), looked, worked, echoes, rows, first };
}

/** What was looked at, and what to expect of it. */
export function lookedSay(o: StandsOut): string {
  const by = o.looked * LOOKS, low = Math.floor(by), pairs = `${o.looked} ${o.looked === 1 ? 'pair' : 'pairs'} of columns looked at.`;
  if (!o.looked) return 'No pair of columns has enough rows to look at.';
  return `${pairs} By chance alone, ${by < 1 ? '1 could' : by >= 10 ? `about ${Math.round(by)} would` : low === by ? `about ${low} would` : `${low} or ${low + 1} would`} look like something.`;
}

/** What was left out, and why. */
export function leftSay(o: StandsOut): string {
  const echo = o.echoes.slice(0, 3).map((e) => `${e.name} was left out, since it says the same as ${e.of}.`);
  if (o.echoes.length > 3) echo.push(`${o.echoes.length - 3} more were left out for that too.`);
  if (o.worked) echo.push(o.worked === 1 ? '1 pair was left out, since one column is worked out from the other.' : `${o.worked} pairs were left out, since one column is worked out from the other.`);
  return echo.join(' ');
}

/** The find in one sentence. */
export function findSay({ a, b, claim }: Pick<Find, 'a' | 'b' | 'claim'>): string {
  const [x, y] = [plainName(a), plainName(b)];
  if (claim.is === 'along') return `Where ${x} is higher, ${y} is ${claim.way > 0 ? 'higher too' : 'lower'}.`;
  if (claim.is === 'apart') return `${y} is higher where ${x} is ${a.names![claim.high]} than where it is ${a.names![claim.low]}.`;
  return `${y} is ${b.names![claim.more]} more often where ${x} is ${a.names![claim.where]}.`;
}
export const findName = ({ a, b }: Pick<Find, 'a' | 'b'>) => `${plainName(a)} and ${plainName(b)}`;
export const STATES: Record<Find['state'], string> = { held: 'Held up in rows it hadn’t seen', unsure: 'Too few rows kept back to tell', gone: 'Gone in the rows kept back' };

const middle = (list: number[]) => { const s = [...list].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
/** As many figures as tell the two apart, and no more. */
const near = (n: number, by: number) => String(Number(n.toFixed(Math.max(0, Math.min(10, by > 0 ? 1 - Math.floor(Math.log10(by)) : 2)))));

/** How big it is, read from the rows kept back: those it was found in make a find look bigger than it is. */
export function sizeSay(f: Find): string {
  const back = f.rows.filter((r) => r.kept), y = (r: { row: number }) => f.b.values[r.row]!, x = (r: { row: number }) => f.a.values[r.row]!;
  const { claim } = f;
  if (claim.is === 'along') return '';
  if (claim.is === 'often') {
    const pct = (rows: typeof back) => `${rows.length ? Math.round((100 * rows.filter((r) => y(r) === claim.more).length) / rows.length) : 0}%`;
    return `In the rows kept back: ${pct(back.filter((r) => x(r) === claim.where))}, against ${pct(back.filter((r) => x(r) !== claim.where))} elsewhere.`;
  }
  const of = (g: number) => back.filter((r) => x(r) === g).map(y), [high, low] = [of(claim.high), of(claim.low)];
  if (!high.length || !low.length) return '';
  const [h, l] = [middle(high), middle(low)];
  // A day or a time as a number says nothing to anyone.
  if (f.b.when) return '';
  return `Middle value in the rows kept back: ${near(h, Math.abs(h - l))} for ${f.a.names![claim.high]}, ${near(l, Math.abs(h - l))} for ${f.a.names![claim.low]}.`;
}
