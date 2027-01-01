/** What people expect, worked out from a prediction market's chances (0 to 1) through time. */
import type { MoneyChance } from '@mobius/shared';
import type { Bar, Range } from './invest';

/** `[time in ms, chance]`, oldest first. */
export type Chances = readonly (readonly [number, number])[];
const DAY = 86_400_000, HOUR = 3_600_000;

/** A chance in words: whole percents, and never a sure thing while it is not settled. */
export function chanceText(c: Pick<MoneyChance, 'chance' | 'result'>): string {
  if (c.result) return c.result === 'yes' ? 'Yes' : 'No';
  if (c.chance === null) return '–';
  return c.chance < 0.01 ? 'under 1%' : c.chance > 0.99 ? 'over 99%' : `${Math.round(c.chance * 100)}%`;
}

/** What to ask for to draw a stretch of time, and how much of the answer to show. */
export function spanOf(range: Range): { span: 'day' | 'week' | 'month' | 'all'; days: number | null } {
  if (range === '1D') return { span: 'day', days: null };
  if (range === '1W') return { span: 'week', days: null };
  if (range === '1M') return { span: 'month', days: null };
  return { span: 'all', days: range === '6M' ? 183 : range === '1Y' ? 366 : null };
}
export const since = (line: Chances, from: number): Chances => { const i = line.findIndex((p) => p[0] >= from); return i < 0 ? [] : line.slice(i); };

/** How many points more (or less) a chance is than a week ago; null when it was not asked then. */
export function weekChange(line: Chances, now: number, at: number): number | null {
  const then = line.findLast((p) => p[0] <= at - 7 * DAY);
  return then && at - 7 * DAY - then[0] < 2 * DAY ? Math.round(now * 100) - Math.round(then[1] * 100) : null;
}

/** On how many of the five days a chance rose most a holding's price rose too. The chance is read as the market closed,
 * and only where there is one from the hours before; null when too few days can be compared for it to say anything. */
export function besideDays(line: Chances, bars: readonly Bar[]): { rose: number; since: number } | null {
  const closes = bars.map((b) => {
    const t = Date.parse(b[0]) + 16 * HOUR, p = line.findLast((x) => x[0] <= t);
    return { t, price: b[1], chance: p && t - p[0] <= 4 * HOUR ? p[1] : null };
  });
  const days = closes.flatMap((c, i) => { const was = closes[i - 1]; return was && was.chance !== null && c.chance !== null ? [{ t: c.t, more: c.chance - was.chance, up: c.price > was.price }] : []; });
  const most = days.filter((d) => d.more >= 0.01).sort((a, b) => b.more - a.more).slice(0, 5);
  return days.length >= 15 && most.length === 5 ? { rose: most.filter((d) => d.up).length, since: days[0]!.t } : null;
}
export const COUNT = ['none', 'one', 'two', 'three', 'four', 'all five'] as const;
