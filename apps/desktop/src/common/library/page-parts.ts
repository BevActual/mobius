/** A picture in a page's Markdown, its words and where it is kept. */
const PICTURE = /!\[(?:[^\]\n]*)\]\((?:<([^>\n]+)>|((?:[^()\s]|\([^()\s]*\))+))(?:\s+"[^"\n]*")?\)/g;

/** The start of a page as its words and its pictures in turn, for a small look at it: `most` letters, and never a picture's code or a hidden note. */
export function pageParts(page: string, most: number): ({ words: string } | { picture: string })[] {
  // What a page keeps hidden (where a chart came from) stays so, also when the part that was read ends inside it.
  const markdown = page.replace(/<!--[\s\S]*?(?:-->\n?|$)/g, '');
  const out: ({ words: string } | { picture: string })[] = [];
  let left = most, from = 0;
  const words = (text: string) => {
    // A page read only in part can end inside a picture's code.
    const shown = text.slice(0, left).replace(/!\[[^\]\n]*(?:\]\([^)\n]*)?$/, '');
    left -= text.length;
    if (shown.trim()) out.push({ words: shown });
  };
  for (const m of markdown.matchAll(PICTURE)) {
    words(markdown.slice(from, m.index));
    if (left <= 0) return out;
    out.push({ picture: m[1] ?? m[2]! });
    from = m.index + m[0].length;
  }
  words(markdown.slice(from));
  return out;
}

/** Where a page's picture is in the workspace; null for one on the web, or outside it. */
export function inFolderOf(page: string, link: string): string | null {
  if (/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(link)) return null;
  let plain: string;
  try { plain = decodeURIComponent(link.replace(/[?#].*$/, '')); } catch { return null; }
  const at = page.split('/').slice(0, -1);
  for (const part of plain.split('/')) {
    if (part === '..') { if (at.length === 0) return null; at.pop(); } else if (part && part !== '.') at.push(part);
  }
  return at.length > 1 ? at.join('/') : null;
}
