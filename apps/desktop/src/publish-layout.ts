/**
 * A doc laid out as a publication (docs/design/publish.md, part 3): its title across the top of the first page, the
 * words in columns through the pages after it, each picture at the top of a page of its own with the words carrying
 * on under it, and a master with the page number at the foot. Pages for the rest are added by the window, which can
 * measure the words.
 */
import { PAPERS, addMaster, freshId, textArea, type PaperId, type PubItem, type Publication } from './publish-format';

/** A doc's pictures in the order they come: `![alt](ref)`. */
export function docPictures(markdown: string): string[] {
  return [...markdown.matchAll(/!\[[^\]]*\]\(<?([^)<>"]+?)>?(?:\s+"[^"]*")?\)/g)].map((m) => m[1]!.trim()).filter((v, i, all) => all.indexOf(v) === i);
}

/** The doc's first `# heading` as its title, and the rest of its words. */
export function splitTitle(markdown: string, fallback: string): { title: string; body: string } {
  const text = markdown.replace(/^---\n[\s\S]*?\n---\n/, '');
  const m = /^#\s+(.+)$/m.exec(text);
  if (!m || text.slice(0, m.index).trim()) return { title: fallback, body: text.trim() };
  return { title: m[1]!.trim(), body: (text.slice(0, m.index) + text.slice(m.index + m[0].length)).trim() };
}

/**
 * The publication before more pages are added: page 1 with the title and the start of the words, then one page for
 * each picture (`pictures` are refs already in the publication's files), the words carrying on under it.
 */
export function layoutFromDoc(markdown: string, fallbackTitle: string, opts: { paper: PaperId; facing: boolean; pictures: readonly string[] }): Publication {
  const size = PAPERS.find((p) => p.id === opts.paper) ?? PAPERS[0];
  const small = Math.min(size.w, size.h) < 160;
  const m = small ? 12 : 18;
  const pub: Publication = {
    version: 1,
    page: { w: size.w, h: size.h, facing: opts.facing, margins: { top: m, bottom: m + 6, inside: opts.facing ? m + 3 : m, outside: m }, bleed: 3 },
    masters: [], pages: [], stories: {},
  };
  const { title, body } = splitTitle(markdown, fallbackTitle);
  pub.stories.s1 = `# ${title.replace(/\n/g, ' ')}`;
  pub.stories.s2 = body.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\n{3,}/g, '\n\n').trim();
  const columns = small ? undefined : 2;
  const words = (area: { x: number; y: number; w: number; h: number }): PubItem => {
    const it: PubItem = { id: freshId(pub, 'text'), kind: 'text', story: 's2', ...area };
    if (columns) { it.columns = columns; it.gutter = 5; }
    return it;
  };

  const master = addMaster(pub, 'Body');
  const foot = textArea(pub.page, 0);
  pub.masters[0]!.items.push({ id: 'n1', kind: 'number', x: Math.round((foot.x + foot.w - 12) * 10) / 10, y: Math.round((foot.y + foot.h + 5) * 10) / 10, w: 12, h: 6 });

  // Page 1: the title, then the words.
  const first = textArea(pub.page, 0);
  const titleH = small ? 24 : 34;
  pub.pages.push({ master, items: [] });
  pub.pages[0]!.items.push({ id: freshId(pub, 'text'), kind: 'text', story: 's1', x: first.x, y: first.y, w: first.w, h: titleH });
  pub.pages[0]!.items.push(words({ x: first.x, y: first.y + titleH + 4, w: first.w, h: Math.round((first.h - titleH - 4) * 10) / 10 }));

  // A page for each picture: the picture over the top half, the words under it.
  for (const src of opts.pictures.slice(0, 40)) {
    const page = pub.pages.length;
    const a = textArea(pub.page, page);
    const ph = Math.round(a.h * 0.48 * 10) / 10;
    pub.pages.push({ master, items: [
      { id: freshId(pub, 'picture'), kind: 'picture', x: a.x, y: a.y, w: a.w, h: ph, src },
    ] });
    pub.pages[page]!.items.push(words({ x: a.x, y: a.y + ph + 6, w: a.w, h: Math.round((a.h - ph - 6) * 10) / 10 }));
  }
  return pub;
}

/**
 * After the words are laid: text frames on picture pages that got no words are taken away and their picture grows to
 * fill the page's text area, so the pictures after the words end don't sit over empty space.
 */
export function settleEmptyFrames(pub: Publication, filled: ReadonlySet<string>): void {
  pub.pages.forEach((pg, page) => {
    const empty = pg.items.filter((it) => it.kind === 'text' && it.story === 's2' && !filled.has(it.id));
    if (!empty.length) return;
    pg.items = pg.items.filter((it) => !empty.includes(it));
    const a = textArea(pub.page, page);
    for (const it of pg.items) if (it.kind === 'picture') Object.assign(it, { x: a.x, y: a.y, w: a.w, h: a.h });
  });
  // A page left with nothing of its own (and not the first) goes.
  pub.pages = pub.pages.filter((pg, i) => i === 0 || pg.items.length > 0);
}
