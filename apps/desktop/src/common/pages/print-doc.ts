/**
 * Printing something that is not the app's own page: an email, a PDF's pages. It goes in a frame of its own, off screen,
 * and only that frame is printed, so it runs over as many sheets as it needs with nothing of Mobius around it.
 */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The lines over a printed email: its subject, who it is from and to, and when. */
export interface PrintedHead { subject: string; lines: readonly (readonly [string, string])[] }

const HEAD_STYLE = 'color:#111;font:10.5pt/1.45 system-ui,sans-serif;border-bottom:0.75pt solid #999;padding:0 0 9pt;margin:0 0 12pt';

/**
 * An email ready to print. `shown` is the frame's document it is shown in (its pictures held back or not, exactly as on
 * screen), or null for a message in plain text.
 */
export function emailToPrint(head: PrintedHead, shown: string | null, text: string): string {
  const top = `<header style="${HEAD_STYLE}"><h1 style="font-size:15pt;line-height:1.3;margin:0 0 6pt">${esc(head.subject)}</h1>${head.lines.filter(([, v]) => v).map(([k, v]) => `<div><b>${esc(k)}</b> ${esc(v)}</div>`).join('')}</header>`;
  const page = '<style>@page{margin:16mm}img{max-width:100%}</style>';
  const at = shown === null ? -1 : shown.indexOf('</head><body>');
  if (shown !== null && at >= 0) return `${shown.slice(0, at)}<title>${esc(head.subject)}</title>${page}</head><body>${top}${shown.slice(at + '</head><body>'.length)}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(head.subject)}</title>${page}</head><body style="margin:0">${top}<pre style="font:10.5pt/1.5 system-ui,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;margin:0">${esc(text)}</pre></body></html>`;
}

/** Pictures of pages, one to a sheet, each sheet the page's own size (in points, as PDF measures them). */
export function pagesToPrint(title: string, pages: readonly { src: string; width: number; height: number }[]): string {
  const sizes = pages.map((p, i) => `@page p${i}{size:${p.width}pt ${p.height}pt;margin:0}`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>html,body{margin:0}img{display:block}${sizes}</style></head><body>${pages.map((p, i) => `<img alt="" src="${esc(p.src)}" style="page:p${i};width:${p.width}pt;height:${p.height}pt;${i ? 'break-before:page' : ''}">`).join('')}</body></html>`;
}

/** Shows the print dialog for `html`, once its pictures are in (or 10 seconds have passed). The frame runs no scripts. */
export async function printDoc(html: string): Promise<void> {
  const frame = document.createElement('iframe');
  frame.className = 'print-doc';
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:1000px;border:0';
  frame.srcdoc = html;
  document.body.append(frame);
  // The frame's load event does not always reach us (it may run no script), so its document is looked for instead.
  const ready = () => {
    const d = frame.contentDocument;
    return !!d?.body && d.URL !== 'about:blank' && d.readyState === 'complete' && [...d.images].every((i) => i.complete);
  };
  for (let waited = 0; !ready() && waited < 10_000; waited += 50) await new Promise((r) => window.setTimeout(r, 50));
  try {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  } finally {
    // Some systems return from print() before the pages have been read.
    window.setTimeout(() => frame.remove(), 60_000);
  }
}
