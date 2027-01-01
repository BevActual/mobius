import type { SheetStyles, SheetView } from '@mobius/shared';
import type { SheetStart } from '../../common/library/starts';
import { columnName, hasFooter, numberIn, type Range } from './sheets-view';
import { dataRef, pivotFields, pivotLabels } from './sheets-pivot';

/**
 * Compare groups: whether the averages of two or more groups of numbers really differ, or only by chance. The answer
 * goes on a sheet of its own, in words first and with the numbers under it, all as formulas any spreadsheet has, so it
 * follows the data and can be checked. Two groups are compared by Welch's t-test (or a paired one, for the same things
 * measured twice), three or more by a one-way analysis of variance.
 */

export type CompareSpec =
  /** One column names each row's group, another holds its number. */
  | { shape: 'named'; group: number; value: number }
  /** Each group has a column of its own. `paired`: the two columns are the same things, measured twice. */
  | { shape: 'columns'; columns: readonly number[]; paired: boolean };

/** At most this many groups; and this many cells of numbers sorted into them. */
export const MAX_GROUPS = 20;
export const MAX_SORTED = 20_000;

const under = (values: readonly (readonly string[])[], t: Range, c: number) => values.slice(t.r0 + 1, t.r1 + 1).map((row) => (row[t.c0 + c] ?? '').trim());
/** The table without the sheet's total row, which is in no group. */
export function withoutTotal(cells: readonly (readonly string[])[], table: Range | null): Range | null {
  return table && table.r1 === cells.length - 1 && table.r1 > table.r0 + 1 && hasFooter(cells) ? { ...table, r1: table.r1 - 1 } : table;
}
/** Whether most of what a column of the table holds is numbers. */
export function isNumbers(values: readonly (readonly string[])[], table: Range, col: number): boolean {
  const filled = under(values, table, col).filter(Boolean);
  return filled.length > 0 && filled.filter((v) => numberIn(v) !== null).length > filled.length / 2;
}

/** What to begin with: a column of a few repeated names beside a column of numbers, or else the columns of numbers. */
export function compareGuess(values: readonly (readonly string[])[], table: Range): CompareSpec {
  const all = Array.from({ length: table.c1 - table.c0 + 1 }, (_, c) => c);
  const numbers = all.filter((c) => isNumbers(values, table, c));
  const names = (c: number) => { const n = pivotLabels(values, table, c).length; return n >= 2 && n <= MAX_GROUPS && n < under(values, table, c).filter(Boolean).length; };
  const group = all.find((c) => !numbers.includes(c) && names(c));
  const value = numbers.filter((c) => c !== group).at(-1);
  if (group !== undefined && value !== undefined) return { shape: 'named', group, value };
  return { shape: 'columns', columns: numbers.slice(0, MAX_GROUPS), paired: false };
}

/** Decimals that show an average as finely as its group's spread makes sense of, and no finer. */
function decimals(groups: readonly (readonly number[])[]): number {
  const spreads = groups.map((g) => { const m = g.reduce((a, b) => a + b, 0) / g.length; return Math.sqrt(g.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, g.length - 1)); }).filter((s) => s > 0);
  return spreads.length ? Math.max(0, Math.min(10, 2 - Math.floor(Math.log10(Math.min(...spreads))))) : 2;
}
const quoted = (text: string) => text.replace(/"/g, '""');

/** The comparison as a new sheet, or why it can't be made. */
export function compareSheet(sheet: string, values: readonly (readonly string[])[], table: Range, spec: CompareSpec): (Pick<SheetStart, 'cells' | 'charts'> & { styles: SheetStyles; view: SheetView }) | { error: string } {
  if (sheet.includes("'")) return { error: 'Comparing groups needs a sheet name without an apostrophe.' };
  if (table.r1 <= table.r0) return { error: 'The table needs a header row and at least one row below it.' };
  const fields = pivotFields(values, table);
  const named = spec.shape === 'named';
  const chosen = named ? [spec.group, spec.value] : [...spec.columns];
  if (chosen.some((c) => c < 0 || c >= fields.length)) return { error: 'That column is not in the table.' };
  const numbersIn = (c: number, name?: string) => under(values, table, c).flatMap((v, i) => {
    const n = numberIn(v);
    const same = name === undefined || (values[table.r0 + 1 + i]?.[table.c0 + chosen[0]!] ?? '').trim().toLowerCase() === name.toLowerCase();
    return n !== null && same ? [n] : [];
  });
  if (named && spec.group === spec.value) return { error: 'Choose a column of numbers other than the one that names the groups.' };
  // A name with no numbers beside it is no group.
  const groups = (named
    ? pivotLabels(values, table, spec.group).map((name) => ({ name, col: spec.value, numbers: numbersIn(spec.value, name) }))
    : spec.columns.map((c) => ({ name: fields[c]!, col: c, numbers: numbersIn(c) }))).filter((g) => g.numbers.length > 0);
  if (groups.length < 2) return { error: named ? `${fields[spec.group]} needs at least two groups with numbers in ${fields[spec.value]}.` : 'Choose at least two columns of numbers.' };
  if (groups.length > MAX_GROUPS) return { error: `${named ? `${fields[spec.group]} has ${groups.length} groups` : `${groups.length} columns are chosen`}: up to ${MAX_GROUPS} can be compared at once.` };
  const paired = !named && spec.paired && groups.length === 2;
  const count = groups.length;
  const two = count === 2;
  const rows = table.r1 - table.r0;
  if (named && rows * count > MAX_SORTED) return { error: 'This table is too long to compare here. Ask Mobius to compare the groups instead.' };

  const places = decimals(groups.map((g) => g.numbers));
  const head = 5;
  const first = head + 1;
  // Under the answer: the test, then what it was worked out from.
  const test = first + count + 1;
  const from = test + (two ? 7 : 6);
  const [mean, variance, many] = [from + 1, from + 2, from + 3];
  /** The rows under those: the test's own steps. */
  const step = from + 4;
  const sorted = step + (two ? 6 : 7);
  const col = (i: number) => columnName(i + 1);
  const own = (i: number) => `${col(i)}$${sorted + 1}:${col(i)}$${sorted + rows}`;
  const range = (i: number) => (named ? own(i) : dataRef(sheet, table, groups[i]!.col));
  const show = (f: string) => `=IFERROR(ROUND(${f},${places}),"")`;
  const each = (f: (i: number) => string) => groups.map((_, i) => f(i));
  const p = `$B$${step}`;
  const [a, b] = [groups[0]!.name, groups[1]!.name];

  const out: string[][] = [];
  const put = (row: number, cells: string[]) => { while (out.length < row) out.push([]); out[row - 1] = cells; };
  const what = named ? `${fields[spec.value]} by ${fields[spec.group]}` : `${groups.slice(0, 3).map((g) => g.name).join(', ')}${count > 3 ? ` and ${count - 3} more` : ''}`;
  put(1, [`${what}, compared`]);
  const real = two
    ? `IF($B$${step + 1}>0,"${quoted(`${b} is higher than ${a}, and that is unlikely to be chance.`)}","${quoted(`${b} is lower than ${a}, and that is unlikely to be chance.`)}")`
    : '"At least one group differs from the others, and that is unlikely to be chance."';
  put(2, [`=IFERROR(IF(${p}<0.05,${real},"${two ? quoted(`No clear difference between ${a} and ${b}.`) : 'No clear difference between the groups.'}"),"There are too few numbers to compare, or they are all the same.")`]);
  put(3, [`=IFERROR("With no real difference, a gap this big would turn up "&IF(${p}<0.001,"less than 0.1%",TEXT(${p},"0.0%"))&" of the time.","")`]);
  put(head, ['Group', 'Average', 'Count', 'Standard deviation', '95% from', '95% to']);
  groups.forEach((g, i) => {
    const [m, v, n] = [`${col(i)}$${mean}`, `${col(i)}$${variance}`, `${col(i)}$${many}`];
    const margin = `CONFIDENCE.T(0.05,SQRT(${v}),${n})`;
    put(first + i, [g.name, show(m), `=${n}`, show(`SQRT(${v})`), show(`${m}-${margin}`), show(`${m}+${margin}`)]);
  });
  const small = `=IFERROR(IF(${p}<0.0001,"< 0.0001",ROUND(${p},4)),"")`;
  if (two) {
    const [gap, margin] = [`$B$${step + 1}`, `$B$${step + 4}`];
    put(test, ['Difference', 'Average', '', '', '95% from', '95% to']);
    put(test + 1, [`${b} less ${a}`, show(gap), '', '', show(`${gap}-${margin}`), show(`${gap}+${margin}`)]);
    put(test + 2, ['p value', small]);
    put(test + 3, ['t', `=IFERROR(ROUND(${gap}/$B$${step + 2},3),"")`]);
    put(test + 4, ['Degrees of freedom', `=IFERROR(ROUND($B$${step + 3},1),"")`]);
    put(test + 5, ['Test', paired ? 'Paired t-test' : 'Welch’s t-test']);
  } else {
    put(test, ['Difference', 'All groups']);
    put(test + 1, ['p value', small]);
    put(test + 2, ['F', `=IFERROR(ROUND($B$${step + 1},3),"")`]);
    put(test + 3, ['Degrees of freedom', `=IFERROR($B$${step + 4}&" and "&$B$${step + 5},"")`]);
    put(test + 4, ['Test', 'One-way ANOVA']);
  }

  // What it was worked out from, for whoever wants to check it.
  put(from, ['Worked out from', ...groups.map((g) => g.name), ...(paired ? ['Difference'] : [])]);
  const gaps = `$D$${sorted + 1}:$D$${sorted + rows}`;
  put(mean, ['Average', ...each((i) => `=AVERAGE(${range(i)})`), ...(paired ? [`=AVERAGE(${gaps})`] : [])]);
  put(variance, ['Variance', ...each((i) => `=VAR(${range(i)})`), ...(paired ? [`=VAR(${gaps})`] : [])]);
  put(many, ['Count', ...each((i) => `=COUNT(${range(i)})`), ...(paired ? [`=COUNT(${gaps})`] : [])]);
  if (two) {
    const [x, y] = [`B${variance}/B${many}`, `C${variance}/C${many}`];
    put(step, ['p', `=T.TEST(${range(0)},${range(1)},2,${paired ? 1 : 3})`]);
    put(step + 1, ['Difference', paired ? `=D${mean}` : `=C${mean}-B${mean}`]);
    put(step + 2, ['Standard error', paired ? `=SQRT(D${variance}/D${many})` : `=SQRT(${x}+${y})`]);
    put(step + 3, ['Degrees of freedom', paired ? `=D${many}-1` : `=(${x}+${y})^2/((${x})^2/(B${many}-1)+(${y})^2/(C${many}-1))`]);
    // T.INV.2T drops what is past the point in the degrees of freedom, and Welch's have a fraction: this is the same without.
    put(step + 4, ['Within 95%', `=B${step + 2}*SQRT(B${step + 3}*(1/BETA.INV(0.05,B${step + 3}/2,0.5)-1))`]);
  } else {
    const inside = each((i) => `DEVSQ(${range(i)})`).join('+');
    put(step, ['p', `=F.DIST.RT(B${step + 1},B${step + 4},B${step + 5})`]);
    put(step + 1, ['F', `=(B${step + 2}/B${step + 4})/(B${step + 3}/B${step + 5})`]);
    put(step + 2, ['Between groups', `=DEVSQ(${each(range).join(',')})-B${step + 3}`]);
    put(step + 3, ['Within groups', `=${inside}`]);
    put(step + 4, ['Groups less one', `=${count}-1`]);
    put(step + 5, ['Numbers less groups', `=SUM(B${many}:${col(count - 1)}${many})-${count}`]);
  }
  if (named || paired) {
    put(sorted, ['Each number', ...groups.map((g) => g.name), ...(paired ? ['Difference'] : [])]);
    const at = (c: number, r: number) => `'${sheet}'!$${columnName(table.c0 + c)}${table.r0 + 2 + r}`;
    for (let r = 0; r < rows; r++) {
      if (named) {
        const [who, n] = [at(spec.group, r), at(spec.value, r)];
        put(sorted + 1 + r, ['', ...each((i) => `=IF(AND(${who}<>"",${who}=${col(i)}$${sorted},ISNUMBER(${n})),${n},"")`)]);
      } else {
        const [x, y] = [at(groups[0]!.col, r), at(groups[1]!.col, r)];
        put(sorted + 1 + r, ['', '', '', `=IF(AND(ISNUMBER(${x}),ISNUMBER(${y})),${y}-${x},"")`]);
      }
    }
  }

  const styles: SheetStyles = { A1: { b: true }, A2: { b: true } };
  for (const row of [head, test, from, ...(named || paired ? [sorted] : [])]) {
    const wide = Math.max(row === head || (row === test && two) ? 6 : 2, out[row - 1]!.length);
    for (let c = 0; c < wide; c++) styles[`${columnName(c)}${row}`] = { b: true, fill: 'stone', border: 'b', ...(c > 0 ? { align: 'right' as const } : {}) };
  }
  // The answers that are words stand under the numbers, at the right.
  for (let r = test + 1; r < from - 1; r++) styles[`B${r}`] = { align: 'right' };
  return {
    cells: out, styles,
    view: { header: false, widths: { 0: 180, 3: 140 }, merges: ['A1:F1', 'A2:F2', 'A3:F3'] },
    charts: [{ at: `H${head}`, kind: 'column', range: `A${head}:B${head + count}`, title: named ? `Average ${fields[spec.value]}` : 'Averages' }],
  };
}
