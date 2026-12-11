import { Marked } from 'marked';
import { notebookLang, shownText, sqlOf, type Notebook } from './code-notebook';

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
img{max-width:100%}.more{color:#86868b;font-size:12px}
@media (prefers-color-scheme:dark){body{background:#161617;color:#f5f5f7}.code{background:#232325}th,td{border-color:#38383a}}`;

/** The notebook as one web page: text, code and what it gave (text, tables, figures, errors). Scripts never run in it. */
export function notebookHtml(nb: Notebook, title: string): string {
  const body: string[] = [];
  for (const c of nb.cells) {
    if (c.type === 'markdown') { body.push(`<section>${md.parse(c.source, { async: false }) as string}</section>`); continue; }
    if (c.type === 'raw') { body.push(`<pre>${escapeHtml(c.source)}</pre>`); continue; }
    body.push(`${c.count !== null ? `<div class="count">[${c.count}]</div>` : ''}<pre class="code"><code>${escapeHtml(c.source.replace(/\s+$/, ''))}</code></pre>`);
    const out = c.outputs.map((o) => {
      if (o.kind === 'image') return `<img alt="Figure" src="data:image/png;base64,${o.png.replace(/[^A-Za-z0-9+/=]/g, '')}">`;
      if (o.kind === 'error') return `<pre class="err"><strong>${escapeHtml(o.name)}</strong>\n${escapeHtml(o.text)}</pre>`;
      if (o.kind === 'table') {
        const nums = o.columns.map((_, i) => o.rows.length > 0 && o.rows.every((r) => r[i] === null || typeof r[i] === 'number'));
        const rows = o.rows.slice(0, 200).map((r) => `<tr>${r.map((v, i) => `<td${nums[i] ? ' class="n"' : ''}>${v === null ? '' : escapeHtml(String(v))}</td>`).join('')}</tr>`).join('');
        const more = o.total > Math.min(200, o.rows.length) ? `<div class="more">${Math.min(200, o.rows.length)} of ${o.total} rows</div>` : '';
        return `<table><thead><tr>${o.columns.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>${more}`;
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
