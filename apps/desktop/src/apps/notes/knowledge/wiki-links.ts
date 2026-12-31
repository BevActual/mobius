import type { Notebook } from '@mobius/shared';
import { linkTo, pageOfLink } from '../../../common/pages/note-links';

/**
 * Knowledge's links, as Wikipedia's: a link may point at a page nobody has written yet. It shows red, a click writes
 * the page, and Wanted pages lists them all. `[[Name]]` typed in a page becomes such a link (or a link to the page of
 * that name when there is one). Links stay plain Markdown links to the page's file, as in Notes.
 */

/** The file name Mobius gives a page of this title: the same rules as `file_name_for` in notes.rs. */
export function fileNameFor(title: string): string {
  const RESERVED = ['con', 'prn', 'aux', 'nul', 'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9', 'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9'];
  // eslint-disable-next-line no-control-regex
  const cleaned = title.replace(/[\u0000-\u001f\u007f-\u009f<>:"/\\|?*]/g, ' ');
  let name = [...cleaned.split(/\s+/).filter(Boolean).join(' ')].slice(0, 80).join('').replace(/^[. ]+|[. ]+$/g, '');
  if (!name || RESERVED.includes(name.toLowerCase())) name = `Untitled${name ? ` ${name}` : ''}`;
  return name;
}

/** Every page of the wiki, by path. */
const pagesOf = (notebooks: readonly Notebook[]) => notebooks.flatMap((nb) => nb.pages.map((pg) => ({ ...pg, notebook: nb.name })));

/** Whether a page exists. */
export const pageExists = (notebooks: readonly Notebook[], path: string): boolean => notebooks.some((nb) => nb.pages.some((pg) => pg.path === path));

/** A missing page's title, from its file name. */
export const titleOfPath = (path: string): string => (path.split('/')[1] ?? path).replace(/\.md$/i, '');

/** Where `[[name]]` points from a page: the page with that title anywhere in the wiki, else a new page in Pages. */
export function wikiTarget(notebooks: readonly Notebook[], name: string): string {
  const want = name.trim().toLowerCase();
  const found = pagesOf(notebooks).find((pg) => pg.title.trim().toLowerCase() === want);
  return found ? found.path : `Pages/${fileNameFor(name.trim())}.md`;
}

/** The link `[[name]]` makes from `from`: its words and the href to write. */
export function wikiLink(notebooks: readonly Notebook[], name: string, from: string): { text: string; href: string } {
  return { text: name.trim(), href: linkTo(from, wikiTarget(notebooks, name)) };
}

/** `[[name]` just before the caret, waiting for its last `]`: the name, or null. */
export function typedWikiLink(before: string): string | null {
  const m = /\[\[([^[\]\n]{1,100})\]$/.exec(before);
  return m && m[1]!.trim() ? m[1]! : null;
}

/** Wikipedia's Wanted pages: pages linked to that do not exist yet, most wanted first, with the pages that want them. */
export function wantedPages(notebooks: readonly Notebook[]): { path: string; title: string; from: { path: string; title: string }[] }[] {
  const pages = pagesOf(notebooks);
  const have = new Set(pages.map((pg) => pg.path));
  const wanted = new Map<string, { path: string; title: string }[]>();
  for (const pg of pages) for (const to of pg.links ?? []) {
    if (have.has(to)) continue;
    const list = wanted.get(to) ?? [];
    list.push({ path: pg.path, title: pg.title });
    wanted.set(to, list);
  }
  return [...wanted.entries()].map(([path, from]) => ({ path, title: titleOfPath(path), from })).sort((a, b) => b.from.length - a.from.length || a.title.localeCompare(b.title));
}

/** The links in a page's Markdown, as written, whose pages are not written yet (each once): drawn red. */
export function missingLinks(text: string, from: string, notebooks: readonly Notebook[]): string[] {
  const plain = text.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');
  const out: string[] = [];
  for (const m of plain.matchAll(/(!?)\[[^\]\n]*\]\((<[^>\n]*>|[^)\s]+)[^)\n]*\)/g)) {
    if (m[1]) continue;
    const href = m[2]!;
    const page = pageOfLink(href, from);
    if (page && !pageExists(notebooks, page) && !out.includes(href)) out.push(href);
  }
  return out;
}
