import type { DbCell } from '@mobius/shared';
import { newCell, shownText, sqlOf, withChart, type NbCell, type NbLang, type NbTable } from '../code-notebook';
import { cellsAfter, numbersOf, type NbNumber } from './notebook-numbers';

/**
 * Many cases tried at once: a cell that sets numbers, and a later one that gives a number from them, become one new cell
 * that works it out for every mix. The new cell is plain code anyone can read, change and run in Jupyter.
 */

/** The lines of a cell that begin a statement of their own, by line number. */
function statements(source: string): number[] {
  const out: number[] = [];
  let deep = 0, quote = '';
  source.split('\n').forEach((line, i) => {
    if (deep === 0 && !quote && /^[^\s#)\]}]/.test(line) && !line.startsWith('//')) out.push(i);
    for (let k = 0; k < line.length; k += 1) {
      const c = line[k]!;
      if (quote) { if (c === '\\') k += 1; else if (c === quote) quote = ''; continue; }
      if (c === '#' || (c === '/' && line[k + 1] === '/')) break;
      if (c === '"' || c === "'") quote = c;
      else if ('([{'.includes(c)) deep += 1; else if (')]}'.includes(c)) deep -= 1;
    }
    // A plain string ends with its line.
    quote = '';
  });
  return out;
}
const STARTS = /^(for|while|if|elif|else|def|class|import|from|with|try|except|return|raise|assert|del|pass|async|function|const|let|var|switch|throw|print\s*\(|console\.|@)/;
const SETS = /^[\p{L}_$][^=()]*(?:[-+*/%&|^]|\*\*|\/\/|<<|>>)?=(?!=)/u;
/** A cell's last statement, when it is a value: the cell without it, and the value. */
export function lastValue(source: string): { before: string; value: string } | null {
  const text = source.replace(/\s+$/, ''), at = statements(text).at(-1);
  // Lines moved in by a function would change a string that goes over several.
  if (at === undefined || /'''|"""|`/.test(text)) return null;
  const lines = text.split('\n'), value = lines.slice(at).join('\n').replace(/;\s*$/, '');
  return STARTS.test(value) || SETS.test(value) ? null : { before: lines.slice(0, at).join('\n').trimEnd(), value };
}
/** What a cell gave, when that is one number. */
const gaveNumber = (c: NbCell): boolean => c.outputs.some((o) => o.kind === 'text' && shownText(o.text) !== o.text && shownText(o.text).trim() !== '' && Number.isFinite(Number(shownText(o.text).trim())));

export interface Goal { id: string; /** What it is called: the value as it stands in the code. */ name: string }
/** The cells that give a number worked out from this one's. */
export function goalsOf(cells: readonly NbCell[], id: string): Goal[] {
  const after = new Set(cellsAfter(cells, id).slice(1));
  return cells.filter((c) => after.has(c.id) && gaveNumber(c)).flatMap((c) => { const last = lastValue(c.source); return last ? [{ id: c.id, name: last.value.split('#')[0]!.trim() }] : []; });
}

export interface Span { name: string; from: number; to: number; count: number }
const tidy = (v: number) => Number(v.toPrecision(10));
export const spanOf = (n: NbNumber, count: number): Span => ({ name: n.name, from: tidy(n.min), to: tidy(n.max), count });
/** Evenly spread numbers, both ends among them; whole when the ends and the steps between allow it. */
export function spread(s: Span): number[] {
  const n = Math.max(2, Math.min(40, Math.round(s.count)));
  return Array.from({ length: n }, (_, i) => tidy(s.from + ((s.to - s.from) * i) / (n - 1)));
}
export const MOST_CASES = 500;

const indented = (code: string) => code.split('\n').map((l) => (l.trim() ? `    ${l}` : '')).join('\n');
/** The new cell: its code, and how what it gives is drawn. Null when the cells can't be put in one function. */
export function casesCell(cells: readonly NbCell[], id: string, goal: string, spans: readonly [Span] | readonly [Span, Span], lang: NbLang): NbCell | null {
  const at = cells.find((c) => c.id === id), path = cellsAfter(cells, id).slice(1), upTo = path.indexOf(goal);
  if (!at || upTo < 0) return null;
  const tried = new Set(spans.map((s) => s.name));
  // The numbers left as they are, then the cells in between, then the one that gives the value.
  const kept = numbersOf(at.source, lang).filter((n) => !tried.has(n.name)).map((n) => `${n.name} = ${at.source.slice(n.from, n.to)}`);
  const body: string[] = kept.length ? [lang === 'python' ? kept.join('\n') : `const ${kept.join(', ')};`] : [];
  for (const c of path.slice(0, upTo)) { const s = cells.find((x) => x.id === c)!.source; if (/'''|"""|`/.test(s) || sqlOf(s)) return null; const last = lastValue(s); const keep = (last ? last.before : s).trimEnd(); if (keep) body.push(keep); }
  const last = lastValue(cells.find((c) => c.id === goal)!.source);
  if (!last) return null;
  if (last.before) body.push(last.before);
  const names = spans.map((s) => s.name), said = last.value.split('#')[0]!.trim(), of = /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(said) && !names.includes(said) ? said : 'result';
  const value = lang === 'python' ? (last.value.includes('\n') ? `(${last.value}\n)` : last.value) : `(${last.value.replace(/\/\/.*$/, '')})`;
  const lists = spans.map((s) => `[${spread(s).join(', ')}]`), every = names.join(' and ');
  const source = lang === 'python'
    ? [`# ${of === 'result' ? 'What it gives' : of} for every ${every} here`, `def one_case(${names.join(', ')}):`, ...body.map(indented), `    return ${value.split('\n').map((l, i) => (i ? `    ${l}` : l)).join('\n')}`, '',
      `[{${names.map((n) => `'${n}': ${n}`).join(', ')}, '${of}': one_case(${names.join(', ')})}`, ...[...spans.keys()].reverse().map((i, k, all) => ` for ${names[i]!} in ${lists[i]!}${k === all.length - 1 ? ']' : ''}`)].join('\n')
    : [`// ${of === 'result' ? 'What it gives' : of} for every ${every} here`, `function oneCase(${names.join(', ')}) {`, ...body.map(indented), `    return ${value};`, '}',
      spans.length === 1 ? `${lists[0]!}.map((${names[0]!}) => ({ ${names[0]!}, ${of}: oneCase(${names[0]!}) }))` : `${lists[1]!}.flatMap((${names[1]!}) => ${lists[0]!}.map((${names[0]!}) => ({ ${names.join(', ')}, ${of}: oneCase(${names.join(', ')}) })))`].join('\n');
  const cell = { ...newCell('code'), source };
  return withChart(cell, spans.length === 1 ? { kind: 'points', x: names[0]!, y: [of] } : { kind: 'map', x: names[0]!, y: [names[1]!], of });
}

/**
 * Known answers: a table with these columns is a list of tries whose answer is known, shown as right or not. `within` is
 * how close is close enough, as a share of the answer (0.01 is 1%).
 */
export interface Known { case: string; should: DbCell; got: DbCell; right: boolean; /** What is said of it, short. */ says: string }
export const KNOWN_COLUMNS = ['case', 'should be', 'got'] as const;
export function knownOf(t: Pick<NbTable, 'columns' | 'rows'>): Known[] | null {
  const at = (name: string) => t.columns.findIndex((c) => c.trim().toLowerCase().replaceAll('_', ' ') === name);
  const [c, s, g, w] = [at('case'), at('should be'), at('got'), at('within')] as [number, number, number, number];
  if (c < 0 || s < 0 || g < 0 || !t.rows.length || t.columns.length > (w < 0 ? 3 : 4)) return null;
  const show = (v: DbCell) => (typeof v === 'number' ? String(Number(v.toPrecision(5))).replace('-', '−') : String(v ?? 'nothing'));
  return t.rows.map((r) => {
    const should = r[s] ?? null, got = r[g] ?? null, share = w >= 0 && Number(r[w]) > 0 ? Number(r[w]) : 0.001;
    const numbers = typeof should === 'number' && typeof got === 'number';
    const right = numbers ? Math.abs(got - should) <= Math.max(share * Math.abs(should), should === 0 ? share : 0) : String(should) === String(got);
    const off = numbers && should !== 0 ? (got / should - 1) * 100 : null;
    const says = right ? `Got ${show(got)}` : `Got ${show(got)}, not ${show(should)}${off !== null && Math.abs(off) < 1000 ? ` (${Math.abs(off) < 10 ? Math.abs(off).toPrecision(2) : Math.round(Math.abs(off))}% ${off > 0 ? 'more' : 'less'})` : ''}`;
    return { case: String(r[c] ?? ''), should, got, right, says };
  });
}
export function knownCell(lang: NbLang): NbCell {
  const js = lang === 'javascript', c = js ? '//' : '#', row = (name: string, should: string, got: string, within: string) => (js ? `    { case: '${name}', 'should be': ${should}, got: ${got}, within: ${within} },` : `    {'case': '${name}', 'should be': ${should}, 'got': ${got}, 'within': ${within}},`);
  return { ...newCell('code'), source: [`${c} Try your code where the answer is known, before you trust it where it isn't.`, `${c} Put your own cases here. within is how close is close enough: 0.01 is 1%.`, '[', row('Twelve, halved', '6', '12 / 2', '0.01'), row('A third of one', '0.333', '1 / 3', '0.01'), ']'].join('\n') };
}
