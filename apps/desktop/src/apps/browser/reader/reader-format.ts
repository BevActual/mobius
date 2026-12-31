/**
 * Reader keeps pages to read later as Markdown in `reading/<list>/<article>.md`:
 *
 *     # Slow travel in Portugal
 *
 *     [example.com](https://example.com/slow-travel) · saved 2026-11-08 · 6 min read
 *
 *     ---
 *
 *     The article's text, with its headings, paragraphs, lists and quotes.
 *
 * The line under the title says where it came from; everything after the rule is the article.
 */
import { dayLabel, daysFrom, nearDayLabel, weekdayLabel } from '../../../common/time/dates';

export const READING_LIST = 'Reading list';
export const ARCHIVE = 'Archive';

/** The pages still to read, newest first: every list but the Archive. A page can be in a list of another name (Mobius
 *  or a sync made it, or the list was made twice), and it must never be out of reach for that. */
export function toRead<P extends { modified: number }>(lists: readonly { name: string; pages: readonly P[] }[]): P[] {
  return lists.filter((l) => l.name !== ARCHIVE).flatMap((l) => l.pages).sort((a, b) => b.modified - a.modified);
}

export const siteOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

/** About how long the text takes to read, at 230 words a minute, never less than one. */
export function readingMinutes(text: string): number {
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
  return Math.max(1, Math.round(words / 230));
}

/** A one-line title: the page's own, else its address's site. */
export function articleTitle(title: string, url: string): string {
  const line = title.replace(/\s+/g, ' ').trim();
  return (line || siteOf(url)).slice(0, 150);
}

/** The file for a page fetched to read later. */
export function articleFile(page: { url: string; title: string; text: string }, saved: Date = new Date()): string {
  const title = articleTitle(page.title, page.url);
  // The page's own first heading repeats the title: left out.
  const body = page.text.replace(/^#{1,3}\s+(.+)\n*/, (whole, heading: string) => (heading.trim().toLowerCase() === title.toLowerCase() ? '' : whole)).trim();
  const day = `${saved.getFullYear()}-${String(saved.getMonth() + 1).padStart(2, '0')}-${String(saved.getDate()).padStart(2, '0')}`;
  return `# ${title}\n\n[${siteOf(page.url)}](${page.url}) · saved ${day} · ${readingMinutes(body)} min read\n\n---\n\n${body}\n`;
}

export interface Article { title: string; url: string | null; site: string | null; saved: string | null; minutes: number; body: string }

/** An article file read back; a page written some other way is all body. */
export function parseArticle(markdown: string): Article {
  const lines = markdown.split('\n');
  const titleAt = lines.findIndex((l) => /^#\s/.test(l));
  const title = titleAt >= 0 ? lines[titleAt]!.replace(/^#\s+/, '').trim() : '';
  const rule = lines.findIndex((l, i) => i > titleAt && /^(-{3,}|\*{3,})\s*$/.test(l.trim()));
  const head = rule >= 0 ? lines.slice(titleAt + 1, rule).join('\n') : '';
  const link = /\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/.exec(head);
  const saved = /saved (\d{4}-\d{2}-\d{2})/.exec(head)?.[1] ?? null;
  const body = (rule >= 0 ? lines.slice(rule + 1) : lines.filter((_, i) => i !== titleAt)).filter((l) => !NOTE_LINE.test(l)).join('\n').trim();
  return { title, url: link?.[2] ?? null, site: link ? (link[1] || siteOf(link[2]!)) : null, saved, minutes: readingMinutes(body), body };
}

/** How the reader shows text, as in Safari Reader: size, typeface and page colour, kept per device. */
export interface ReadingLook { size: ReadingSize; face: 'sans' | 'serif'; theme: ReadingTheme }
export const READING_SIZES = ['xs', 's', 'm', 'l', 'xl'] as const;
export type ReadingSize = (typeof READING_SIZES)[number];
/** The page colours: `auto` follows Mobius's light or dark look; the others are the reader's own. */
export const READING_THEMES = ['auto', 'sepia', 'grey', 'night'] as const;
export type ReadingTheme = (typeof READING_THEMES)[number];
const LOOK_KEY = 'mobius.reader.look';
export function readLook(): ReadingLook {
  try {
    const v = JSON.parse(window.localStorage.getItem(LOOK_KEY) ?? 'null') as Partial<ReadingLook> | null;
    return {
      size: READING_SIZES.includes(v?.size as ReadingSize) ? v!.size! : 'm',
      face: v?.face === 'sans' ? 'sans' : 'serif',
      theme: READING_THEMES.includes(v?.theme as ReadingTheme) ? v!.theme! : 'auto',
    };
  } catch { return { size: 'm', face: 'serif', theme: 'auto' }; }
}
export const keepLook = (look: ReadingLook) => { try { window.localStorage.setItem(LOOK_KEY, JSON.stringify(look)); } catch { /* Not kept. */ } };

/** The next text size up (+1) or down (-1); the same size at either end. */
export function stepSize(size: ReadingSize, by: 1 | -1): ReadingSize {
  const at = READING_SIZES.indexOf(size);
  return READING_SIZES[Math.min(READING_SIZES.length - 1, Math.max(0, at + by))]!;
}

/** When an article was saved, as a person says it: today, yesterday, a weekday this week, else the date, written the
 * way this computer writes dates. */
export function savedWhen(day: string, now: Date = new Date()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  const saved = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const ago = -daysFrom(saved, now);
  if (ago === 0 || ago === 1) return nearDayLabel(saved, now)!.toLowerCase();
  if (ago > 1 && ago < 7) return weekdayLabel(saved, 'long');
  return dayLabel(saved, { now });
}

/** The article `by` places after (1) or before (-1) this one in its list, newest first as the sidebar shows them. */
export function neighbour<T extends { path: string; modified: number }>(pages: readonly T[], path: string, by: 1 | -1): T | undefined {
  const order = [...pages].sort((x, y) => y.modified - x.modified);
  const at = order.findIndex((pg) => pg.path === path);
  return at < 0 ? undefined : order[at + by];
}

/** What is left of an article: its length before you start, the minutes left while reading, and the end. */
export function timeLeft(minutes: number, read: number): string {
  if (read < 0.02) return `${minutes} min read`;
  if (read > 0.98) return 'Finished';
  return `${Math.max(1, Math.ceil(minutes * (1 - read)))} min left`;
}

/** How far through each article you are, by path, kept per device so an article opens where you stopped. */
const PLACE_KEY = 'mobius.reader.place';
const PLACES_KEPT = 200;
export function readPlace(path: string): number {
  try { return Number((JSON.parse(window.localStorage.getItem(PLACE_KEY) ?? '{}') as Record<string, number>)[path]) || 0; } catch { return 0; }
}
export function keepPlace(path: string, read: number): void {
  try {
    const all = JSON.parse(window.localStorage.getItem(PLACE_KEY) ?? '{}') as Record<string, number>;
    delete all[path];
    all[path] = Math.round(Math.min(1, Math.max(0, read)) * 1000) / 1000;
    const paths = Object.keys(all);
    for (const old of paths.slice(0, Math.max(0, paths.length - PLACES_KEPT))) delete all[old];
    window.localStorage.setItem(PLACE_KEY, JSON.stringify(all));
  } catch { /* Not kept. */ }
}

/** The article with a passage marked as a highlight, `==passage==`; null when the passage is not in it as written. */
export function addHighlight(markdown: string, passage: string): string | null {
  const words = passage.replace(/\s+/g, ' ').trim();
  if (words.length < 2 || words.includes('==')) return null;
  const rule = markdown.search(/^(-{3,}|\*{3,})\s*$/m);
  const from = rule < 0 ? 0 : rule;
  const at = markdown.indexOf(words, from);
  if (at < 0) return null;
  return `${markdown.slice(0, at)}==${words}==${markdown.slice(at + words.length)}`;
}

/** The article with one highlight taken off again, and its note with it. */
export function removeHighlight(markdown: string, passage: string): string {
  const at = markdown.indexOf(`==${passage}==`);
  return at < 0 ? markdown : setNote(`${markdown.slice(0, at)}${passage}${markdown.slice(at + passage.length + 4)}`, passage, '');
}

/**
 * Notes on highlights, as Readwise Reader's: one line each in the article's head (above its rule, so never read as part
 * of the article), `<!-- note: {"on": passage, "text": note} -->`, with `--` written \u002d so the comment cannot end early.
 */
const NOTE_LINE = /^<!-- note: (\{.*\}) -->$/;
const MAX_NOTE = 2000;
const noteOf = (line: string): { on: string; text: string } | null => {
  const m = NOTE_LINE.exec(line);
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]!) as { on?: unknown; text?: unknown };
    return typeof v.on === 'string' && typeof v.text === 'string' && v.text.trim() ? { on: v.on, text: v.text } : null;
  } catch { return null; }
};

/** Each highlight's note, by its passage. */
export function notesOf(markdown: string): Record<string, string> {
  const notes: Record<string, string> = {};
  for (const line of markdown.split('\n')) { const n = noteOf(line); if (n) notes[n.on] = n.text; }
  return notes;
}

/** The article with a highlight's note set (or, empty, taken off). The note goes just above the article's rule. */
export function setNote(markdown: string, passage: string, text: string): string {
  const lines = markdown.split('\n').filter((l) => noteOf(l)?.on !== passage);
  const clean = text.replace(/\r/g, '').trim().slice(0, MAX_NOTE);
  if (!clean) return lines.join('\n');
  const line = `<!-- note: ${JSON.stringify({ on: passage, text: clean }).replace(/-/g, (d, i, all: string) => (all[i - 1] === '-' || all[i + 1] === '-' ? '\\u002d' : d))} -->`;
  const titleAt = lines.findIndex((l) => /^#\s/.test(l));
  const rule = lines.findIndex((l, i) => i > titleAt && /^(-{3,}|\*{3,})\s*$/.test(l.trim()));
  const at = rule >= 0 ? rule : titleAt + 1;
  return [...lines.slice(0, at), line, ...lines.slice(at)].join('\n');
}

/** The highlights in an article, in order. */
export const highlightsOf = (markdown: string): string[] => [...markdown.matchAll(/==(?=\S)([^=\n]*?\S)==/g)].map((m) => m[1]!);
