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
export function chartMarks(categories: readonly string[], series: readonly StillSeries[], kind: 'column' | 'line' | 'area', { width: W, height: H, lines: most = 1, color: only }: { width: number; height: number; /** Two, for names too long for one. */ lines?: 1 | 2; /** One colour for all, in place of the app's series order. */ color?: string | undefined }): string {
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
    const color = only ?? CHART_COLORS[k % CHART_COLORS.length]!;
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

/** What a chart shows: `says` over it in words, with `about` under that, and one row a name where it is drawn as `bars`. */
export interface ChartWords { says: string | null; about: string; bars: readonly { name: string; value: number; text: string }[] | null }

/** The light page's colours of Sheets' own chart cards (sheets.css, and --chart-green in tokens.css). */
const BARS = '#23874c', ALONE = '#008300';
/** Words on as many lines of `letters` as they need, two at most. */
function sentence(t: string, letters: number): string[] {
  let first = '';
  const words = t.trim().split(/\s+/);
  while (words.length && `${first} ${words[0]}`.trim().length <= letters) first = `${first} ${words.shift()}`.trim();
  return !first ? [cut(t, letters)] : words.length ? [first, cut(words.join(' '), letters)] : [first];
}

/** The whole of a chart as one SVG file, as its card in Sheets has it: what it says, what it shows, and the chart, on white. */
export function chartDrawing({ says, about, bars }: ChartWords, categories: readonly string[], series: readonly StillSeries[], kind: 'column' | 'bar' | 'line' | 'area'): { svg: string; width: number; height: number } {
  const width = 720, pad = 20;
  let y = pad + 15;
  const words = sentence(says ?? about, 74).map((t) => { const line = `<text x="${pad}" y="${y}" font-size="17" font-weight="600" fill="#1d1d1f">${escapeHtml(t)}</text>`; y += 23; return line; });
  if (says) { words.push(`<text x="${pad}" y="${y - 2}" font-size="13">${escapeHtml(cut(about, 96))}</text>`); y += 20; }
  let marks: string;
  if (bars) {
    const row = 32, left = pad + 216, most = Math.max(...bars.map((b) => b.value)), figures = Math.min(190, Math.max(...bars.map((b) => b.text.length)) * 8 + 12), room = width - pad - left - figures;
    marks = bars.map((b, i) => {
      const mid = y + 4 + row * i;
      return `<text x="${pad}" y="${mid + 5}" fill="#1d1d1f">${escapeHtml(cut(b.name, 28))}</text><rect x="${left}" y="${mid - 7}" width="${Math.max(2, Math.round((most > 0 ? b.value / most : 0) * room * 10) / 10)}" height="14" rx="3" fill="${BARS}"/><text x="${width - pad}" y="${mid + 5}" text-anchor="end">${escapeHtml(b.text)}</text>`;
    }).join('');
    marks = `<g font-size="14">${marks}</g>`;
    y += row * bars.length - 8;
  } else {
    if (series.length > 1) {
      let at = pad;
      words.push(...series.map((s, k) => {
        const name = cut(s.name, 24), x = at;
        at += 15 + name.length * 6.6 + 16;
        return at > width - pad ? '' : `<rect x="${x}" y="${y - 9}" width="10" height="10" rx="2" fill="${CHART_COLORS[k % CHART_COLORS.length]}"/><text x="${x + 15}" y="${y}">${escapeHtml(name)}</text>`;
      }));
      y += 20;
    }
    const plot = 274;
    marks = `<g transform="translate(${pad} ${y - 10})">${chartMarks(categories, series, kind === 'bar' ? 'column' : kind, { width: width - 2 * pad, height: plot, lines: 2, color: series.length === 1 ? ALONE : undefined })}</g>`;
    y += plot - 10;
  }
  const height = y + pad - 4;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" color="#6e6e73" fill="#6e6e73" font-family="Inter, system-ui, 'Segoe UI', sans-serif" font-size="11"><rect width="${width}" height="${height}" fill="#fff"/>${words.join('')}${marks}</svg>`;
  return { svg, width, height };
}
