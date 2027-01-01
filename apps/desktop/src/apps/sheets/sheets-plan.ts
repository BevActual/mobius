import type { SheetStyles, SheetView } from '@mobius/shared';
import { chiSquareTail, shuffled, steady } from './sheets-chance';
import { findSay, plainName, type Find } from './sheets-standout';

/**
 * Plan a test (docs/guide/what-stands-out.md): a new sheet for finding out whether something that stands out is really
 * so. It says beforehand what is expected and how many new measurements it takes, puts them in a random order, and
 * answers by itself once every one is filled in, and not before: stopping as soon as it looks good fools people.
 */

/** At most this many new rows, however small the thing looked for. */
export const MOST_ROWS = 400;
const FEWEST = 12;

/** How far from the middle of the bell curve a share `p` lies below. */
function bellAt(p: number): number {
  let lo = -8, hi = 8;
  for (let i = 0; i < 60; i++) { const z = (lo + hi) / 2, below = z < 0 ? chiSquareTail(z * z, 1) / 2 : 1 - chiSquareTail(z * z, 1) / 2; if (below < p) lo = z; else hi = z; }
  return (lo + hi) / 2;
}

/** A result this strong is taken for real 1 time in 20 by chance, and is found 4 times in 5 when it is there. */
const SURE = (1.959964 + 0.841621) ** 2;

/** How many new rows it takes, by the weaker of the two sights of it: a find looks stronger than it is where it was found. */
export function rowsNeeded(f: Find): number {
  const strong = Math.min(0.95, Math.max(0.05, Math.min(f.found, f.kept)));
  if (f.claim.is === 'along') return Math.ceil(SURE / Math.atanh(strong) ** 2) + 3;
  if (f.claim.is === 'apart') return 2 * (Math.ceil((2 * SURE) / (Math.SQRT2 * bellAt((strong + 1) / 2)) ** 2) + 1);
  const { where, more } = f.claim, rest = f.rows.filter((r) => f.a.values[r.row] !== where);
  const low = Math.min(1 - strong, rest.filter((r) => f.b.values[r.row] === more).length / Math.max(1, rest.length)), high = low + strong;
  return 2 * Math.ceil((SURE * (low * (1 - low) + high * (1 - high))) / strong ** 2);
}

const text = (s: string) => s.replace(/"/g, '""');
const inside = (s: string) => `"${text(s)}"`;

/** Whether a test can be planned: a find that is gone isn't worth one, and a day or a time can't be set or averaged here. */
export const canPlan = (f: Find) => f.state !== 'gone' && !f.a.when && !f.b.when;

/** The sheet. Its first column is the order to measure in; the last is left to fill in. */
export function planSheet(f: Find): { cells: string[][]; styles: SheetStyles; view: SheetView; rows: number } {
  const { a, b, claim } = f, needed = rowsNeeded(f), few = needed > MOST_ROWS;
  const rows = Math.min(MOST_ROWS, Math.max(FEWEST, needed + (claim.is === 'along' ? 0 : needed % 2)));
  const top = 7, first = top + 1, last = top + rows, random = steady(rows * 31 + a.at * 7 + b.at);
  const [B, C, D, E] = ['B', 'C', 'D', 'E'].map((c) => `$${c}$${first}:$${c}$${last}`) as [string, string, string, string];

  // What each row sets: one of the two groups, or numbers spread evenly over those seen, all in a random order.
  let set: string[], p: string, so: string, done = `COUNT(${C})`;
  if (claim.is === 'along') {
    const seen = f.rows.map((r) => a.values[r.row]!), lo = Math.min(...seen), hi = Math.max(...seen), fine = Math.max(0, Math.min(10, 2 - Math.floor(Math.log10((hi - lo) / 4))));
    set = shuffled(Array.from({ length: rows }, (_, i) => String(Number((lo + ((hi - lo) * (i % 5)) / 4).toFixed(fine)))), random);
    p = `T.DIST.2T(ABS(CORREL(${B},${C}))*SQRT((COUNT(${C})-2)/(1-CORREL(${B},${C})^2)),COUNT(${C})-2)`;
    so = `CORREL(${B},${C})${claim.way > 0 ? '>' : '<'}0`;
  } else {
    const groups = claim.is === 'apart' ? [claim.high, claim.low] : [claim.where, mostOther(f, claim.where)];
    const [one, two] = groups.map((g) => a.names![g]!) as [string, string];
    set = shuffled(Array.from({ length: rows }, (_, i) => (i % 2 ? two : one)), random);
    if (claim.is === 'apart') {
      p = `T.TEST(${D},${E},2,3)`;
      so = `AVERAGE(${D})>AVERAGE(${E})`;
    } else {
      done = `COUNTA(${C})`;
      const [x, y] = [one, two].map((g) => `COUNTIFS(${B},${inside(g)},${C},${inside(b.names![claim.more]!)})`) as [string, string], half = rows / 2;
      p = `CHISQ.DIST.RT(${rows}*(${x}*(${half}-${y})-${y}*(${half}-${x}))^2/(${half}*${half}*(${x}+${y})*(${rows}-${x}-${y})),1)`;
      so = `${x}>${y}`;
    }
  }
  const cells: string[][] = [
    [`Is it really so? ${findSay(f)}`],
    [`=IF(${done}<${rows},${done}&" of ${rows} filled in. The answer comes when all are.",IFERROR(IF(${p}<0.05,IF(${so},"Yes. It came out as expected, and that is unlikely to be chance.","No. It came out the other way round, and that is unlikely to be chance."),"Not shown. A result like this is common by chance."),"These can’t be compared: they are all the same."))`],
    [`=IF(${done}<${rows},"",IFERROR("With nothing to it, a result this strong would turn up "&IF(${p}<0.001,"less than 0.1%",TEXT(${p},"0.0%"))&" of the time.",""))`],
    [few ? `It looks small: it would take about ${needed.toLocaleString('en-US')} new measurements to be fairly sure of finding it. These ${rows} may miss it.` : `If it is as big as it looks, ${rows} new measurements show it about 4 times in 5. Leave the old ones out.`],
    ['Measure from the top down, in this order, and keep everything else the same.'],
    [],
    ['Order', a.name, b.name, ...(claim.is === 'apart' ? [a.names![claim.high]!, a.names![claim.low]!] : [])],
    ...set.map((s, i) => [String(i + 1), s, '', ...(claim.is === 'apart' ? [D, E].map((_, k) => `=IF(AND($B${first + i}=${k ? '$E' : '$D'}$${top},ISNUMBER($C${first + i})),$C${first + i},"")`) : [])]),
  ];
  const styles: SheetStyles = { A1: { b: true }, A2: { b: true } };
  cells[top - 1]!.forEach((_, c) => { styles[`${'ABCDE'[c]}${top}`] = { b: true, fill: 'stone', border: 'b', ...(c ? { align: 'right' as const } : {}) }; });
  for (let r = first; r <= last; r++) { if (claim.is !== 'along') styles[`B${r}`] = { align: 'right' }; styles[`C${r}`] = { fill: 'yellow', align: 'right' }; }
  return { cells, styles, view: { header: false, widths: { 0: 80, 1: 130, 2: 150 }, merges: [1, 2, 3, 4, 5].map((r) => `A${r}:H${r}`) }, rows };
}

/** The group with the most rows besides this one. */
function mostOther(f: Find, not: number): number {
  const many = f.a.names!.map((_, g) => (g === not ? -1 : f.rows.filter((r) => f.a.values[r.row] === g).length));
  return many.indexOf(Math.max(...many));
}

/** What its sheet is called. */
export const planName = (f: Find) => `Test of ${plainName(f.b)}`.replace(/[\\/?*[\]:']/g, ' ').slice(0, 31).trim();
