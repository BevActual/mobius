import type { Notebook, NotePage } from '@mobius/shared';
import { daysFrom, formatWith, nearDayLabel, timeLabel, weekdayLabel } from '../../common/time/dates';
import { isFilmFile, isPageFile } from '../../common/library/note-files';
import { isTemplate } from '../../common/pages/docs-view';
import { sortPages, type NoteSort } from '../../common/library/note-sort';
import { frontMatterLines } from './knowledge/knowledge-page';
import { DRAFTS } from './knowledge/knowledge-page';
import { plainWords } from './note-ticks';

/** What a note's card on the wall shows (NotesWall.tsx): the note's own first lines, read from its Markdown. */
export type CardKind = 'text' | 'head' | 'bullet' | 'number' | 'tick' | 'quote' | 'code';
export interface CardLine { kind: CardKind; text: string; /** A list's own number. */ mark?: string; /** How far in a list it is. */ in?: number; done?: boolean; /** The line of the file a tick is on. */ at?: number }
export interface CardFace {
  /** What it is called over its words; empty where the words say it themselves. */
  title: string;
  /** The first picture, as the note links it. */
  picture: string | null;
  lines: CardLine[];
  /** How many more there are to tick. */
  more: number;
  /** Words Mobius heard are in it. */
  recorded: boolean;
}

/** A card is read at a glance: at most this many lines, and about this many letters. */
const MOST_LINES = 9;
const MOST_LETTERS = 330;
const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/;
const PICTURE = /!\[[^\]]*\]\(<?([^)>]+?)>?(?:\s+"[^"]*")?\)/g;
/** The headings Notes puts over what it heard (note-insert.ts). */
const HEARD = /^(?:## Meeting|### Recording) · /m;

const asWords = (t: string) => t.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function faceOf(content: string, name: string): CardFace {
  const all = content.split('\n');
  const lines: CardLine[] = [];
  let title = '', picture: string | null = null, letters = 0, more = 0, fence = false, para: CardLine | null = null, first = true;
  const full = () => lines.length >= MOST_LINES || letters >= MOST_LETTERS;
  for (let i = frontMatterLines(content); i < all.length; i++) {
    let line = all[i]!.replace(/\r$/, '');
    if (/^\s*(`{3,}|~{3,})/.test(line)) { fence = !fence; para = null; continue; }
    if (fence) { if (!full() && line.trim()) { lines.push({ kind: 'code', text: line.slice(0, 120) }); letters += line.length; } first = false; continue; }
    for (const m of line.matchAll(PICTURE)) { const ref = m[1]!.trim(); picture ??= isPageFile(ref) && !isFilmFile(ref) ? ref : null; }
    line = line.replace(PICTURE, '');
    if (!line.trim()) { para = null; continue; }
    const head = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
    if (first && head?.[1] === '#') { title = plainWords(head[2]!); first = false; continue; }
    first = false;
    // Lines between things, and a table's own: nothing to read.
    if (/^\s*(?:[-*_]\s*){3,}$/.test(line) || /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-*:?\s*$/.test(line) || /^\s*\[[^\]]+\]:\s/.test(line)) { para = null; continue; }
    const item = LIST.exec(line);
    const add = (l: CardLine) => { if (l.text) { lines.push(l); letters += l.text.length; } };
    if (item) {
      para = null;
      const text = plainWords(item[4]!);
      if (item[3] !== undefined) {
        if (full()) { if (text) more++; continue; }
        add({ kind: 'tick', text, done: item[3] !== ' ', at: i, in: Math.min(3, Math.floor(item[1]!.replace(/\t/g, '  ').length / 2)) });
      } else if (!full()) add({ kind: /\d/.test(item[2]!) ? 'number' : 'bullet', text, ...(/\d/.test(item[2]!) ? { mark: item[2]! } : {}), in: Math.min(3, Math.floor(item[1]!.replace(/\t/g, '  ').length / 2)) });
      continue;
    }
    // The next words of the paragraph above are its own.
    if (para && !head) { if (letters < MOST_LETTERS) { const text = plainWords(line.replace(/^\s*>\s?/, '').trim()); para.text += ` ${text}`; letters += text.length; } continue; }
    if (full()) continue;
    if (head) { para = null; add({ kind: 'head', text: plainWords(head[2]!) }); continue; }
    if (/^\s*\|/.test(line)) { para = null; add({ kind: 'text', text: line.replace(/^\s*\||\|\s*$/g, '').split(/(?<!\\)\|/).map((c) => plainWords(c.trim())).filter(Boolean).join(' · ') }); continue; }
    const quote = /^\s*>/.test(line);
    para = { kind: quote ? 'quote' : 'text', text: plainWords(line.replace(/^\s*(?:>\s?)+/, '').trim()) };
    add(para);
  }
  // A note with no heading is called by its file's name, which is its own first words when it was written on the wall.
  if (!title) { const says = asWords(lines[0]?.text ?? ''), called = asWords(name.replace(/ \d+$/, '')); title = called && says.startsWith(called) ? '' : name; }
  return { title, picture, lines, more, recorded: HEARD.test(content) };
}

/** "9:41 AM", "Yesterday", "Monday", "December 23": when a card was last written on. */
export function cardWhen(ms: number, now: number): string {
  const days = daysFrom(ms, now);
  if (days >= 0) return timeLabel(ms);
  if (days === -1) return nearDayLabel(ms, now)!;
  if (days > -7) return weekdayLabel(ms, 'long');
  return formatWith(ms, { month: 'long', day: 'numeric', ...(new Date(ms).getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) });
}

/** The notebook a first note goes in, which says nothing about the note. */
const PLAIN_BOOKS: ReadonlySet<string> = new Set(['Notes', 'Pages']);

export type WallKind = 'notes' | 'cards' | 'wiki';
export interface WallThing { key: string; kind: WallKind; path: string; title: string; modified: number; /** Its first words, until it is read. */ preview: string; /** Its notebook, when that says something. */ place: string; /** The folder it is in. */ book: string; tags: readonly string[]; /** Pages that link to a page of Knowledge. */ linked: number }

/**
 * Everything on the wall, in Notes' own order. `holds` is what the space showing has; null shows all. What waits for a
 * yes (Knowledge's drafts) and templates stay where they are.
 */
export function wallThings(books: Record<WallKind, readonly Notebook[]>, sort: NoteSort, own: { name: string; holds: (kind: WallKind, path: string) => boolean } | null): WallThing[] {
  const links = new Map<string, number>();
  for (const page of books.wiki.flatMap((b) => b.pages)) for (const to of new Set(page.links ?? [])) if (to !== page.path) links.set(to, (links.get(to) ?? 0) + 1);
  type Listed = NotePage & { kind: WallKind; book: string };
  const all = (['notes', 'cards', 'wiki'] as const).flatMap((kind) => books[kind].filter((b) => kind !== 'wiki' || b.name !== DRAFTS).flatMap((b) => b.pages.map((p): Listed => ({ ...p, kind, book: b.name }))))
    // A space's folder is its own, so what is written there is on its wall at once.
    .filter((p) => !isTemplate(p.path) && (!own || own.holds(p.kind, p.path) || (p.kind === 'notes' && p.book === own.name)));
  return sortPages(all, sort).map((p) => ({
    key: `${p.kind}/${p.path}`, kind: p.kind, path: p.path, title: p.title, modified: p.modified, preview: p.preview ?? '', book: p.book, tags: p.tags ?? [],
    place: PLAIN_BOOKS.has(p.book) || p.book === own?.name ? '' : p.book, linked: p.kind === 'wiki' ? links.get(p.path) ?? 0 : 0,
  }));
}

/** The same things where they stood, so a card ticked or written on does not run off; what is new comes first. */
export function heldInPlace(things: readonly WallThing[], before: readonly string[]): WallThing[] {
  const at = new Map(before.map((key, i) => [key, i]));
  return [...things.filter((t) => !at.has(t.key)), ...things.filter((t) => at.has(t.key)).sort((a, b) => at.get(a.key)! - at.get(b.key)!)];
}

/** What was written on the wall as a note: a first line of its own is the title, anything else is only its words. */
export function writtenNote(words: string): { title: string; content: string } | null {
  const text = words.replace(/\s+$/, '').replace(/^\s*\n/, '');
  if (!text.trim()) return null;
  const [first, ...rest] = text.split('\n');
  const body = rest.join('\n').replace(/^\n+/, '');
  const plain = plainWords(first!.replace(/^#+\s+/, '').trim());
  if (body && plain && plain.length <= 80 && !LIST.test(first!) && !/^\s*>/.test(first!)) return { title: plain, content: `# ${first!.replace(/^#+\s+/, '').trim()}\n\n${body}\n` };
  const name = plainWords(first!.replace(LIST, '$4').replace(/^[#>\s]+/, '')).split(/\s+/).slice(0, 7).join(' ').slice(0, 60).replace(/[\s.,;:!?]+$/, '');
  return { title: name || 'Untitled', content: `${text}\n` };
}
