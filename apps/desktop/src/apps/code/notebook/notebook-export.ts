import { Marked } from 'marked';
import { mathMarkup } from '../../../common/pages/math';
import { piecesOf, setAside } from './math-text';
import { chartData, chartOf, notebookLang, shownText, sqlOf, type NbChart, type NbTable, type Notebook } from '../code-notebook';
import { casesOf, casesPlot, FITS, fitOf, pointsOf, pointsPlot, withOff } from './notebook-plot';
import { chartLabels, chartNumber, chartTicks } from '../../../ui/Chart';

/**
 * A notebook taken out of Mobius: as a script (the code cells in the "percent" format VS Code, Spyder and Jupytext run
 * cell by cell, text cells as comments) or as one web page with its text, code and output, for someone without
 * Jupyter. Neither changes the notebook.
 */

/** The notebook as a script: `.py` for Python, `.js` for JavaScript. SQL cells are kept as comments. */
export function notebookScript(nb: Notebook, title: string): { text: string; ext: 'py' | 'js' } {
  const js = notebookLang(nb) === 'javascript';
  const note = js ? '//' : '#';
  const commented = (text: string) => text.replace(/\s+$/, '').split('\n').map((l) => (l ? `${note} ${l}` : note)).join('\n');
  const parts = [`${note} ${title.replace(/\n/g, ' ')}: exported from a Mobius notebook. Cells start at "${note} %%".`];
  for (const c of nb.cells) {
    if (c.type === 'markdown') { if (c.source.trim()) parts.push(`${note} %% [markdown]\n${commented(c.source)}`); continue; }
    if (c.type === 'raw') { if (c.source.trim()) parts.push(`${note} %% [raw]\n${commented(c.source)}`); continue; }
    const sql = sqlOf(c.source);
    if (sql) { parts.push(`${note} %% SQL on ${sql.database ?? 'a database'}, run in Mobius:\n${commented(sql.query)}`); continue; }
    parts.push(`${note} %%\n${c.source.replace(/\s+$/, '')}`);
  }
  return { text: `${parts.join('\n\n')}\n`, ext: js ? 'js' : 'py' };
}

const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Links only to the web and mail; anything else (javascript:, file:) stays as its words. */
const safeHref = (href: string) => /^(https?:|mailto:|#)/i.test(href.trim());
const md = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => escapeHtml(text),
    link({ href, text }) { return safeHref(href) ? `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>` : escapeHtml(text); },
    image({ href, text }) { return /^(https:|data:image\/(png|jpeg|gif|webp);)/i.test(href) ? `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}">` : escapeHtml(text); },
  },
});

const STYLE = `body{font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;max-width:900px;margin:40px auto;padding:0 20px;color:#1d1d1f;background:#fff}
pre,code{font:13px/1.5 "JetBrains Mono",ui-monospace,Consolas,monospace}
.code{background:#f5f5f7;border-radius:8px;padding:10px 12px;overflow:auto;margin:16px 0 4px}
.count{color:#86868b;font:12px ui-monospace,monospace;margin-top:16px}
.out pre{margin:4px 0;white-space:pre-wrap}
.err{color:#b42318}
table{border-collapse:collapse;margin:8px 0;font-size:13px}th,td{border-bottom:1px solid #e5e5ea;padding:4px 10px;text-align:left}td.n{text-align:right;font-variant-numeric:tabular-nums}
img{max-width:100%}.math{margin:12px 0;overflow-x:auto}.more{color:#86868b;font-size:12px}
.chart{margin:8px 0}.chart svg{width:100%;height:auto;font:11px -apple-system,system-ui,sans-serif;fill:#86868b}.legend{display:flex;gap:14px;font-size:12px;margin-bottom:4px}.legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px}
@media (prefers-color-scheme:dark){body{background:#161617;color:#f5f5f7}.code{background:#232325}th,td{border-color:#38383a}}`;

/** The light page's chart colours, in the app's series order (tokens.css --chart-*). */
const CHART_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#b8a000'];

/**
 * A table's chart as a still SVG, drawn as the app draws it (one axis from zero, hairline grid, columns, lines or
 * areas), with a legend for two or more series. The table itself follows it on the page.
 */
export function chartSvg(categories: readonly string[], series: readonly { name: string; values: readonly (number | null)[] }[], kind: NbChart['kind'], label: string): string {
  const W = 720, H = 260, AXIS = 44, TOP = 8, LABELS = 22;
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
  const { every, letters } = chartLabels(categories, plotW);
  categories.forEach((c, i) => {
    if (i % every) return;
    const shown = c.length > letters ? `${c.slice(0, Math.max(1, letters - 1)).trimEnd()}…` : c;
    out.push(`<text x="${r(x(i))}" y="${H - 6}" text-anchor="middle">${escapeHtml(shown)}</text>`);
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
  const legend = series.length > 1 ? `<div class="legend">${series.map((s, k) => `<span><i style="background:${CHART_COLORS[k % CHART_COLORS.length]}"></i>${escapeHtml(s.name)}</span>`).join('')}</div>` : '';
  return `<figure class="chart">${legend}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(label)}">${out.join('')}</svg></figure>`;
}

/** Points or a map of cases as a still SVG, from the same shapes the app draws, with what the fitted line says under it. */
export function plotSvg(t: Pick<NbTable, 'columns' | 'rows'>, chart: NbChart): string {
  const cases = chart.kind === 'map' ? casesOf(t, chart) : null, series = chart.kind === 'points' ? pointsOf(t, chart) : [];
  const fits = series.map((s) => (chart.fit ? fitOf(s.points, chart.fit) : null));
  const plot = cases ? casesPlot(cases, { x: chart.x, y: chart.y[0]!, of: chart.of! }, 720) : chart.kind === 'points' ? pointsPlot(series, fits, { x: chart.x, y: chart.y.length === 1 ? chart.y[0]! : '' }, 720, 340) : null;
  if (!plot) return '';
  const r = (v: number) => Math.round(v * 10) / 10, color = (k = 0) => CHART_COLORS[k % CHART_COLORS.length]!;
  const drawn = plot.shapes.map((s) => {
    if (s.is === 'line') return `<line x1="${r(s.x1)}" x2="${r(s.x2)}" y1="${r(s.y1)}" y2="${r(s.y2)}" stroke="${s.as === 'err' ? color(s.series) : '#d2d2d7'}" stroke-width="${s.as === 'err' ? 1.5 : 1}"/>`;
    if (s.is === 'dot') return `<circle cx="${r(s.x)}" cy="${r(s.y)}" r="4" fill="${color(s.series)}"/>`;
    if (s.is === 'path') return `<path d="${s.d}" fill="none" stroke="${color(s.series)}" stroke-width="2"/>`;
    if (s.is === 'cell') return `<rect x="${r(s.x)}" y="${r(s.y)}" width="${r(s.w)}" height="${r(s.h)}" rx="3" fill="${s.share < 0 ? CHART_COLORS[1] : CHART_COLORS[0]}" fill-opacity="${r((0.06 + 0.94 * Math.abs(s.share)) * 10) / 10}"/>`;
    return `<text x="${r(s.x)}" y="${r(s.y)}" text-anchor="${s.anchor}">${escapeHtml(s.text)}</text>`;
  });
  const says = series.flatMap((s, k) => { const f = fits[k]; return f ? [`<div class="more">${series.length > 1 ? `${escapeHtml(s.name)}: ` : ''}${FITS[f.kind].says}, ${FITS[f.kind].letters.map((l, i) => `${l} = ${withOff(f.values[i]!, f.off[i]!)}`).join(', ')}</div>`] : []; }).join('');
  return `<figure class="chart"><svg viewBox="0 0 ${plot.width} ${r(plot.height)}" role="img" aria-label="${escapeHtml(cases ? `${chart.of} by ${chart.x} and ${chart.y[0]}` : `${chart.y.join(', ')} by ${chart.x}`)}">${drawn.join('')}</svg>${says}</figure>`;
}

/** A notebook's equations as MathML, for `notebookHtml` to put in the page. */
export async function mathOf(nb: Notebook): Promise<Map<string, string>> {
  const all = new Map<string, string>();
  for (const c of nb.cells) for (const p of c.type === 'markdown' ? piecesOf(c.source) : []) {
    if ('tex' in p) all.set(`block:${p.tex}`, await mathMarkup(p.tex, true));
    else for (const tex of setAside(p.text).aside) all.set(`line:${tex}`, await mathMarkup(tex, false));
  }
  return all;
}

/** The notebook as one web page: text, code and what it gave (text, tables, figures, errors). Scripts never run in it. */
export function notebookHtml(nb: Notebook, title: string, math: ReadonlyMap<string, string> = new Map()): string {
  const drawn = (tex: string, display: boolean) => math.get(`${display ? 'block' : 'line'}:${tex}`) ?? escapeHtml(tex);
  const written = (source: string) => piecesOf(source).map((p) => {
    if ('tex' in p) return `<div class="math">${drawn(p.tex, true)}</div>`;
    const { text, aside } = setAside(p.text);
    return (md.parse(text, { async: false }) as string).replace(/\uE000(\d+)\uE001/g, (_, i: string) => drawn(aside[Number(i)] ?? '', false));
  }).join('');
  const body: string[] = [];
  for (const c of nb.cells) {
    if (c.type === 'markdown') { body.push(`<section>${written(c.source)}</section>`); continue; }
    if (c.type === 'raw') { body.push(`<pre>${escapeHtml(c.source)}</pre>`); continue; }
    body.push(`${c.count !== null ? `<div class="count">[${c.count}]</div>` : ''}<pre class="code"><code>${escapeHtml(c.source.replace(/\s+$/, ''))}</code></pre>`);
    const out = c.outputs.map((o) => {
      if (o.kind === 'image') return `<img alt="Figure"${o.width ? ` width="${o.width}"` : ''} src="data:image/png;base64,${o.png.replace(/[^A-Za-z0-9+/=]/g, '')}">`;
      if (o.kind === 'error') return `<pre class="err"><strong>${escapeHtml(o.name)}</strong>\n${escapeHtml(o.text)}</pre>`;
      if (o.kind === 'table') {
        const chart = chartOf(c);
        const drawn = chart ? chartData(o, chart) : null;
        const figure = chart && (chart.kind === 'points' || chart.kind === 'map') ? plotSvg(o, chart) : chart && drawn?.series.length ? chartSvg(drawn.categories, drawn.series, chart.kind, `${chart.y.join(', ')} by ${chart.x}`) : '';
        const nums = o.columns.map((_, i) => o.rows.length > 0 && o.rows.every((r) => r[i] === null || typeof r[i] === 'number'));
        const rows = o.rows.slice(0, 200).map((r) => `<tr>${r.map((v, i) => `<td${nums[i] ? ' class="n"' : ''}>${v === null ? '' : escapeHtml(String(v))}</td>`).join('')}</tr>`).join('');
        const more = o.total > Math.min(200, o.rows.length) ? `<div class="more">${Math.min(200, o.rows.length)} of ${o.total} rows</div>` : '';
        return `${figure}<table><thead><tr>${o.columns.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>${more}`;
      }
      return `<pre>${escapeHtml(shownText(o.text).replace(/\n$/, ''))}</pre>`;
    }).join('');
    if (out) body.push(`<div class="out">${out}</div>`);
  }
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: https:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title><style>${STYLE}</style></head>
<body>
${body.join('\n')}
</body></html>
`;
}

/** A file name for an exported notebook: its title without characters Windows refuses. */
export const exportName = (title: string, ext: string) => `${title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Notebook'}.${ext}`;
