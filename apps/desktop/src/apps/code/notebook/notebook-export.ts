import { Marked } from 'marked';
import { mathMarkup } from '../../../common/pages/math';
import { piecesOf, setAside } from './math-text';
import { chartData, chartOf, notebookLang, shownText, sqlOf, type NbChart, type NbTable, type Notebook } from '../code-notebook';
import { casesOf, casesPlot, FITS, fitOf, pointsOf, pointsPlot, withOff } from './notebook-plot';
import { CHART_COLORS, chartMarks, escapeHtml } from '../../../common/pages/chart-svg';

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

/** A table's chart as a still SVG (chart-svg.ts), with a legend for two or more series. The table itself follows it on the page. */
export function chartSvg(categories: readonly string[], series: readonly { name: string; values: readonly (number | null)[] }[], kind: NbChart['kind'], label: string): string {
  const W = 720, H = 260;
  const legend = series.length > 1 ? `<div class="legend">${series.map((s, k) => `<span><i style="background:${CHART_COLORS[k % CHART_COLORS.length]}"></i>${escapeHtml(s.name)}</span>`).join('')}</div>` : '';
  return `<figure class="chart">${legend}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(label)}">${chartMarks(categories, series, kind === 'line' || kind === 'area' ? kind : 'column', { width: W, height: H })}</svg></figure>`;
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
