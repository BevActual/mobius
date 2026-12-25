import type { NbCell, NbLang } from '../code-notebook';

/**
 * A notebook's numbers to play with: a cell that only sets numbers (`angle = 137.5  # degrees between seeds, 130 to 145`)
 * shows each as a slider, and the cells that use them run again while it is dragged. The cell stays plain code: a slider
 * writes the number into it. Colab's `#@param {type:"slider", min:0, max:10, step:1}` is read as well.
 */
export interface NbNumber {
  name: string;
  /** What it is called beside its slider: its comment, or its name. */
  label: string;
  value: number;
  /** Where the number stands in the cell's text. */
  from: number; to: number;
  decimals: number;
  min: number; max: number; step: number;
}

const LINE = /^((?:const |let |var )?[ \t]*([\p{L}_$][\p{L}\p{N}_$]*)[ \t]*=[ \t]*)(-?\d[\d_]*(?:\.\d*)?)[ \t]*;?[ \t]*(?:(#|\/\/)(.*))?$/u;
const RANGE = /[\s,;:(]*(-?\d+(?:\.\d+)?)\s*(?:to|–|\.\.)\s*(-?\d+(?:\.\d+)?)\s*(%|[\p{L}]{0,12})\)?\s*$/u;
const MOST = 12;

const nice = (v: number, up: boolean) => {
  const p = 10 ** Math.floor(Math.log10(v)), k = v / p, at = [1, 2, 5, 10];
  return (up ? at.find((a) => a >= k - 1e-9)! : [...at].reverse().find((a) => a <= k + 1e-9)!) * p;
};
/** Rounds away what adding up steps leaves behind (0.30000000000000004). */
const tidy = (v: number) => Number(v.toPrecision(12));

/** The numbers a cell sets, when that is all it does; none otherwise. */
export function numbersOf(source: string, lang: NbLang): NbNumber[] {
  const out: NbNumber[] = [];
  let at = 0;
  for (const line of source.split('\n')) {
    const start = at;
    at += line.length + 1;
    const text = line.trim();
    if (!text || text.startsWith(lang === 'python' ? '#' : '//')) continue;
    const m = LINE.exec(line);
    if (!m || (m[4] && (m[4] === '#') !== (lang === 'python')) || (lang === 'python' && /^(const|let|var) /.test(m[1]!))) return [];
    const digits = m[3]!, value = Number(digits.replace(/_/g, '')), decimals = (digits.split('.')[1] ?? '').length;
    if (!Number.isFinite(value) || out.length === MOST) return [];
    let words = (m[5] ?? '').trim(), min: number | null = null, max: number | null = null, step: number | null = null;
    const param = /@param\s*(\{.*\})?/.exec(words);
    if (param) {
      const said = (key: string) => { const v = new RegExp(`["']?${key}["']?\\s*:\\s*(-?\\d+(?:\\.\\d+)?)`).exec(param[1] ?? ''); return v ? Number(v[1]) : null; };
      [min, max, step] = [said('min'), said('max'), said('step')];
      words = words.slice(0, param.index).trim();
    }
    const range = RANGE.exec(words);
    if (range && Number(range[1]) < Number(range[2])) { min = Number(range[1]); max = Number(range[2]); words = words.slice(0, range.index).trim(); }
    if (min === null || max === null || min >= max) {
      const far = value === 0 ? (decimals ? 1 : 10) : nice(Math.abs(value) * 2, true);
      min = value < 0 ? -far : 0; max = far;
    }
    [min, max] = [Math.min(min, value), Math.max(max, value)];
    const fine = 10 ** -decimals;
    out.push({
      name: m[2]!, label: words ? words[0]!.toUpperCase() + words.slice(1) : m[2]!, value, decimals, min, max,
      from: start + m[1]!.length, to: start + m[1]!.length + digits.length,
      step: step && step > 0 ? step : tidy(Math.max(fine, nice((max - min) / 300, false))),
    });
  }
  return out;
}

/** The number as it is written in the cell: with as many decimals as it had, or as its step needs. */
export function numberText(n: Pick<NbNumber, 'decimals' | 'step'>, value: number): string {
  const needs = (String(tidy(n.step)).split('.')[1] ?? '').length;
  return tidy(value).toFixed(Math.max(n.decimals, needs));
}

/** The cell's text with one of its numbers set. */
export function withNumber(source: string, lang: NbLang, name: string, value: number): string {
  const n = numbersOf(source, lang).find((x) => x.name === name);
  return n ? source.slice(0, n.from) + numberText(n, value) + source.slice(n.to) : source;
}

const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/gu;
/** What a cell gives other cells: names set, counted over, defined and imported, wherever they stand in it. */
const gives = (source: string): string[] => [
  ...source.matchAll(/^[ \t]*(?:const |let |var )?([\p{L}_$][\p{L}\p{N}_$]*(?:[ \t]*,[ \t]*[\p{L}_$][\p{L}\p{N}_$]*)*)[ \t]*(?::[^=\n]+)?(?:[-+*/%&|^@]|\*\*|\/\/)?=(?!=)/gmu),
  ...source.matchAll(/^[ \t]*(?:async )?(?:def|class|function|for)[ \t]*\(?(?:const |let )?([\p{L}_$][\p{L}\p{N}_$]*(?:[ \t]*,[ \t]*[\p{L}_$][\p{L}\p{N}_$]*)*)/gmu),
  // A thing changed in place: `rows.append(...)`, `grid[3] = ...`.
  ...source.matchAll(/^[ \t]*([\p{L}_$][\p{L}\p{N}_$]*)(?:\.\w+)*(?:\[|\.\w+\()/gmu),
].flatMap((m) => m[1]!.split(',').map((s) => s.trim()));

/**
 * The cells to run again when a cell's numbers change: itself, and each cell after it that has run and uses a name that
 * came from it, straight or by way of another. A cell that loads a file and uses none of them is left alone.
 */
export function cellsAfter(cells: readonly NbCell[], id: string): string[] {
  const at = cells.findIndex((c) => c.id === id);
  if (at < 0) return [];
  const names = new Set(gives(cells[at]!.source)), out = [id];
  for (const c of cells.slice(at + 1)) {
    if (c.type !== 'code' || c.count === null || /^\s*%%sql\b/.test(c.source)) continue;
    if (![...c.source.matchAll(NAME)].some((m) => names.has(m[0]))) continue;
    out.push(c.id);
    for (const n of gives(c.source)) names.add(n);
  }
  return out;
}
