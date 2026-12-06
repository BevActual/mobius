import type { TaskRepeat } from '@mobius/shared';

/**
 * A task's repeat, as the Rust side reads what follows `(every `: day, weekday, week, month or year; `N days|weeks|
 * months|years` (N 2-99); chosen days of the week (`mon, wed, fri`); and, for all but chosen days, ` after done`, which
 * counts from the day it is ticked off (Things' "after completion"). Mirrors `parse_repeat` in tasks.rs.
 */
export type RepeatUnit = 'day' | 'week' | 'month' | 'year';
export interface RepeatParts { unit: RepeatUnit | 'days'; n: number; /** Chosen days, Monday = 0. */ days: number[]; afterDone: boolean }

export const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PLURAL: Record<string, RepeatUnit> = { days: 'day', weeks: 'week', months: 'month', years: 'year' };

export function readRepeat(r: TaskRepeat | null | undefined): RepeatParts | null {
  if (!r) return null;
  const afterDone = r.endsWith(' after done');
  const body = afterDone ? r.slice(0, -' after done'.length) : r;
  if (body === 'day' || body === 'week' || body === 'month' || body === 'year') return { unit: body, n: 1, days: [], afterDone };
  if (body === 'weekday') return afterDone ? null : { unit: 'days', n: 1, days: [0, 1, 2, 3, 4], afterDone };
  const m = /^([1-9]\d?) (days|weeks|months|years)$/.exec(body);
  if (m) { const n = Number(m[1]); return n >= 2 ? { unit: PLURAL[m[2]!]!, n, days: [], afterDone } : null; }
  if (afterDone) return null;
  const days = body.split(', ').map((w) => (WEEKDAY_KEYS as readonly string[]).indexOf(w));
  if (days.some((d) => d < 0) || days.some((d, i) => i > 0 && d <= days[i - 1]!)) return null;
  return { unit: 'days', n: 1, days, afterDone };
}

/** The repeat written the way the file keeps it. */
export function writeRepeat(p: RepeatParts): TaskRepeat {
  if (p.unit === 'days') {
    const days = [...new Set(p.days)].filter((d) => d >= 0 && d < 7).sort((a, b) => a - b);
    return days.join(',') === '0,1,2,3,4' ? 'weekday' : days.map((d) => WEEKDAY_KEYS[d]).join(', ');
  }
  const n = Math.max(1, Math.min(99, Math.round(p.n)));
  return `${n === 1 ? p.unit : `${n} ${p.unit}s`}${p.afterDone ? ' after done' : ''}`;
}

/** In words, as a menu or a tip says it: "Every 2 weeks", "Every Mon, Wed, Fri", "Every 3 days after done". */
export function repeatWords(r: TaskRepeat | null | undefined): string {
  const p = readRepeat(r);
  if (!p) return '';
  if (p.unit === 'days') return r === 'weekday' ? 'Every Weekday' : `Every ${p.days.map((d) => WEEKDAY_NAMES[d]).join(', ')}`;
  const unit = p.unit[0]!.toUpperCase() + p.unit.slice(1);
  const said = p.n === 1 ? `Every ${unit}` : `Every ${p.n} ${p.unit}s`;
  return p.afterDone ? `${said} after done` : said;
}

/** The day after `due` (YYYY-MM-DD) a task repeating `every` falls on, as tasks.rs `next_due` does. */
export function nextRepeat(due: string, every: TaskRepeat): string | null {
  const p = readRepeat(every);
  if (!p) return null;
  const [y, m, d] = due.split('-').map(Number) as [number, number, number];
  const at = new Date(y, m - 1, d);
  if (p.unit === 'day') at.setDate(d + p.n);
  else if (p.unit === 'week') at.setDate(d + 7 * p.n);
  else if (p.unit === 'days') {
    const monday0 = (at.getDay() + 6) % 7;
    const step = [1, 2, 3, 4, 5, 6, 7].find((k) => p.days.includes((monday0 + k) % 7));
    if (step === undefined) return null;
    at.setDate(d + step);
  } else {
    const months = p.unit === 'month' ? p.n : 12 * p.n;
    const last = new Date(y, m - 1 + months + 1, 0).getDate();
    at.setFullYear(y, m - 1 + months, Math.min(d, last));
  }
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
}
