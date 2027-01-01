import { systemLocale } from '../time/dates';
import { numberIn } from './sheet-cells';
import { whenIn } from './sheet-when';

/* What a sheet's cells show: numbers in their column's format, thousands grouped, days as this computer writes them. */

/** How a column shows its numbers. Automatic shows them as worked out or typed; the file keeps them plain either way. */
export type NumberFormat = 'auto' | 'number' | 'currency' | 'percent' | 'date';

/** A date serial (days since 30 Dec 1899, as every spreadsheet counts) in the computer's own short date style. */
export function serialDate(n: number, locale: string | undefined = systemLocale()): string {
  const day = new Date(Math.round((Math.floor(n) - 25_569) * 86_400_000));
  try { return day.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); } catch { return day.toISOString().slice(0, 10); }
}

/** The currency of the computer's region, for the Currency format; dollars where the region is not known. */
export function localCurrency(locale: string | undefined): string {
  const region = (() => { try { return new Intl.Locale(locale ?? navigator.language).maximize().region; } catch { return undefined; } })();
  const euro = ['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK'];
  const byRegion: Record<string, string> = { US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD', JP: 'JPY', IN: 'INR', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', CN: 'CNY', KR: 'KRW', BR: 'BRL', MX: 'MXN', ZA: 'ZAR', SG: 'SGD', HK: 'HKD' };
  return region ? (euro.includes(region) ? 'EUR' : byRegion[region] ?? 'USD') : 'USD';
}

/** What a cell shows in a column with this format. Words, errors and empty cells are shown as they are. */
export function formatted(shown: string, format: NumberFormat | undefined, locale: string | undefined = systemLocale()): string {
  if (!format || format === 'auto') return shown;
  if (format === 'date') {
    // A day typed in its own way, or one a formula came to; a time stays a time.
    const w = whenIn(shown);
    if (w) return w.kind === 'time' ? shown : w.kind === 'day' ? serialDate(w.at, locale) : `${serialDate(w.at, locale)}, ${shown.split(' ')[1]}`;
  }
  const n = numberIn(shown);
  if (n === null) return shown;
  try {
    if (format === 'date') return n > 0 && n < 2_958_466 ? serialDate(n, locale) : shown;
    if (format === 'percent') return n.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 2 });
    if (format === 'currency') return n.toLocaleString(locale, { style: 'currency', currency: localCurrency(locale) });
    return n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  } catch { return shown; }
}

/** What a cell shows: what it came to, in its column's number format, or as it was typed where that says more. */
export function cellShown(raw: string, shown: string, format: NumberFormat | undefined, groups: boolean): string {
  if ((format ?? 'auto') === 'auto') {
    // A share typed as 10% stays 10%, not the 0.1 formulas count with.
    if (/^-?[\d.,]+%$/.test(raw)) return raw;
    // A day a formula came to reads as one; one that was typed stays as it was.
    if (raw.startsWith('=') && /^\d{4}-/.test(shown)) return formatted(shown, 'date');
  }
  return groups ? grouped(shown) : formatted(shown, format);
}

/** A column of years (2024, 2025) keeps its numbers as typed; any other column groups its thousands (48,000). */
export function groupsThousands(values: readonly (readonly string[])[], col: number): boolean {
  const nums = values.map((row) => (row[col] ?? '').trim()).filter((v) => /^-?\d+(\.\d+)?$/.test(v));
  return nums.length > 0 && !nums.every((v) => /^(19|20)\d\d$/.test(v));
}

/** Automatic, in a column that groups: a plain number with its thousands grouped, its decimals as typed. */
export function grouped(shown: string, locale: string | undefined = systemLocale()): string {
  const m = /^-?\d+(?:\.(\d+))?$/.exec(shown.trim());
  if (!m) return shown;
  const places = m[1]?.length ?? 0;
  try { return Number(shown).toLocaleString(locale, { minimumFractionDigits: places, maximumFractionDigits: places }); } catch { return shown; }
}

/** A number for the status bar: grouped the way this computer writes numbers, with at most two decimals. */
export const statNumber = (n: number) => n.toLocaleString(systemLocale(), { maximumFractionDigits: 2 });
