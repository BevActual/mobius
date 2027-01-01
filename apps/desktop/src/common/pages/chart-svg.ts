import { chartLabels, chartNumber, chartTicks } from '../../ui/Chart';

/* A chart as a still drawing, for a page outside the app and for a picture in a document. Always on a light page. */

export const escapeHtml = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The light page's chart colours, in the app's series order (tokens.css --chart-*). */
export const CHART_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#b8a000'];
export interface StillSeries { name: string; values: readonly (number | null)[] }

const cut = (t: string, letters: number): string => (t.length > letters ? `${t.slice(0, Math.max(1, letters - 1)).trimEnd()}…` : t);
/** A name under its column: on two lines where it has room for them, before any of it is cut. */
function labelLines(name: string, letters: number, lines: number): string[] {
  const words = name.trim().split(/\s+/), first = words.shift() ?? '';
  let line = first;
  while (words.length && `${line} ${words[0]}`.length <= letters) line += ` ${words.shift()}`;
  return lines < 2 || !words.length ? [cut(name.trim(), letters)] : [cut(line, letters), cut(words.join(' '), letters)];
}

/** The axis, grid, names and marks of a chart `width` by `height`, drawn as the app draws it: one axis from zero, columns, lines or areas. */
export function chartMarks(categories: readonly string[], series: readonly StillSeries[], kind: 'column' | 'line' | 'area', { width: W, height: H, lines: most = 1 }: { width: number; height: number; /** Two, for names too long for one. */ lines?: 1 | 2 }): string {
  const AXIS = 44, { every, letters } = chartLabels(categories, W - AXIS);
  const lines = categories.some((c, i) => i % every === 0 && labelLines(c, letters, most).length > 1) ? 2 : 1;
  const TOP = 8, LABELS = 22 + (lines - 1) * 14;
  const n = categories.length;
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const ticks = chartTicks(all.length ? Math.min(...all) : 0, all.length ? Math.max(...all) : 1);
  const lo = ticks[0]!, hi = ticks[ticks.length - 1]!;
  const plotW = W - AXIS, plotH = H - TOP - LABELS;
  const band = n ? plotW / n : plotW;
  const x = (i: number) => AXIS + band * (i + 0.5);
  const y = (v: number) => TOP + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
  const r = (v: number) => Math.round(v * 10) / 10;
  const out: string[] = [];
  for (const t of ticks) out.push(`<line x1="${AXIS}" x2="${W}" y1="${r(y(t))}" y2="${r(y(t))}" stroke="currentColor" stroke-opacity="${t === 0 ? 0.35 : 0.12}"/><text x="${AXIS - 6}" y="${r(y(t)) + 4}" text-anchor="end">${escapeHtml(chartNumber(t))}</text>`);
  categories.forEach((c, i) => {
    if (i % every) return;
    labelLines(c, letters, lines).forEach((t, k) => out.push(`<text x="${r(x(i))}" y="${H - LABELS + 16 + k * 14}" text-anchor="middle">${escapeHtml(t)}</text>`));
  });
  const barW = series.length ? Math.max(2, Math.min(24, (band * 0.72 - 2 * (series.length - 1)) / series.length)) : 0;
  const groupW = barW * series.length + 2 * Math.max(0, series.length - 1);
  series.forEach((s, k) => {
    const color = CHART_COLORS[k % CHART_COLORS.length]!;
    if (kind === 'column') {
      s.values.forEach((v, i) => {
        if (v === null) return;
        const left = x(i) - groupW / 2 + k * (barW + 2);
        const top = Math.min(y(v), y(0)), h = Math.abs(y(v) - y(0));
        out.push(`<rect x="${r(left)}" y="${r(top)}" width="${r(barW)}" height="${r(h)}" rx="2" fill="${color}"/>`);
      });
      return;
    }
    const runs: [number, number][][] = [[]];
    s.values.forEach((v, i) => { if (v === null) runs.push([]); else runs[runs.length - 1]!.push([r(x(i)), r(y(v))]); });
    for (const run of runs.filter((p) => p.length)) {
      const line = run.map(([px, py], j) => `${j ? 'L' : 'M'} ${px} ${py}`).join(' ');
      if (kind === 'area') out.push(`<path d="${line} L ${run[run.length - 1]![0]} ${r(y(0))} L ${run[0]![0]} ${r(y(0))} Z" fill="${color}" fill-opacity="0.18"/>`);
      out.push(`<path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`);
    }
  });
  return out.join('');
}

/** Most rows a bar chart lies down in; past this its names stand under columns, as they do with more than one series. */
const MOST_ROWS = 20;
/** A bar chart: a row for each name, in the sheet's order, with its figure at the end. Null when it can't be drawn so. */
export function barRows(categories: readonly string[], series: readonly StillSeries[], W: number): { marks: string; height: number } | null {
  const rows = categories.flatMap((name, i) => { const value = series[0]?.values[i] ?? null; return value === null ? [] : [{ name, value }]; });
  if (series.length !== 1 || !rows.length || rows.length > MOST_ROWS || rows.some((b) => b.value < 0)) return null;
  const ROW = 30, NAME = Math.round(W * 0.26), FIGURE = 84, room = W - NAME - FIGURE, top = Math.max(...rows.map((b) => b.value));
  const marks = rows.map(({ name, value }, i) => {
    const mid = i * ROW + ROW / 2;
    return `<text x="4" y="${mid + 4}">${escapeHtml(cut(name.trim(), Math.floor((NAME - 16) / 6.2)))}</text><rect x="${NAME}" y="${mid - 6}" width="${Math.max(2, Math.round((top ? value / top : 0) * room * 10) / 10)}" height="12" rx="2" fill="${CHART_COLORS[0]}"/><text x="${W - 4}" y="${mid + 4}" text-anchor="end">${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}</text>`;
  }).join('');
  return { marks, height: rows.length * ROW };
}

/** The whole of a chart as one SVG file: what it shows, a legend for two or more series, and the chart, on white. */
export function chartDrawing(title: string, categories: readonly string[], series: readonly StillSeries[], kind: 'column' | 'bar' | 'line' | 'area'): { svg: string; width: number; height: number } {
  const width = 720, pad = 16, rows = kind === 'bar' ? barRows(categories, series, width - 2 * pad) : null;
  const head = 34, legend = series.length > 1 ? 24 : 0, plot = rows?.height ?? 274, height = pad + head + legend + plot + pad;
  let at = pad + 4;
  const keys = legend ? series.map((s, k) => {
    const name = cut(s.name, 24), x = at;
    at += 15 + name.length * 6.6 + 16;
    return at > width - pad ? '' : `<rect x="${x}" y="${pad + head + 1}" width="10" height="10" rx="2" fill="${CHART_COLORS[k % CHART_COLORS.length]}"/><text x="${x + 15}" y="${pad + head + 10}">${escapeHtml(name)}</text>`;
  }).join('') : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" color="#6e6e73" fill="#6e6e73" font-family="Inter, system-ui, 'Segoe UI', sans-serif" font-size="11"><rect width="${width}" height="${height}" fill="#fff"/>`
    + `<text x="${pad + 4}" y="${pad + 14}" font-size="15" font-weight="600" fill="#1d1d1f">${escapeHtml(cut(title, 76))}</text>${keys}`
    + `<g transform="translate(${pad} ${pad + head + legend})">${rows?.marks ?? chartMarks(categories, series, kind === 'bar' ? 'column' : kind, { width: width - 2 * pad, height: plot, lines: 2 })}</g></svg>`;
  return { svg, width, height };
}
