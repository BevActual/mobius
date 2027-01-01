import type { MarkdownLexerConfiguration, MarkdownToken, MarkdownTokenizer } from '@tiptap/core';
import { OrderedList, TaskList } from '@tiptap/extension-list';

/**
 * Lists read from a page's Markdown without losing what stands after them.
 *
 * TipTap's checklist takes any indented line under an item for a part of it, and cuts two characters off each such
 * line. A paragraph that starts with one space (`- [ ] Buy seed`, a blank line, ` R-1.`) lost its first letter that
 * way each time its note was opened and saved, and an item indented with a tab, as Obsidian writes it, lost its dash.
 * Here a line is a part of an item when it is indented at least as far as the item's words (two columns), a tab
 * reaches the next stop of four, and only white space is ever cut.
 */

/** A checklist item: its indent, its mark and its words. */
const ITEM = /^([ \t]*)[-+*][ \t]+\[([ xX])\]\s+(.*)$/;
/** A text whose first line with words on it is such an item. */
const FIRST_ITEM = /^(?:[^\S\n]*\n)*[ \t]*[-+*][ \t]+\[[ xX]\]/;
/** How far under an item its own lines stand: `- `. */
const INSIDE = 2;
const TAB = 4;

/** How many columns a line is indented. A hard space is a character of the line, not indent. */
function indentOf(line: string): number {
  let columns = 0;
  for (const c of line) {
    if (c === ' ') columns += 1;
    else if (c === '\t') columns += TAB - (columns % TAB);
    else break;
  }
  return columns;
}

/** The line `columns` further out. What is not indent stays, whatever the line is. */
function outdented(line: string, columns: number): string {
  const indent = indentOf(line);
  return ' '.repeat(Math.max(0, indent - columns)) + line.replace(/^[ \t]+/, '');
}

/** The checklist `src` starts with, and how much of `src` it is; null when it starts with something else. */
function readTasks(src: string, lexer: MarkdownLexerConfiguration): MarkdownToken | null {
  // Asked at every block of a page: the rest of the page is only taken apart where a checklist stands.
  if (!FIRST_ITEM.test(src)) return null;
  const lines = src.split('\n');
  const items: MarkdownToken[] = [];
  let at = 0;
  while (at < lines.length && !lines[at]!.trim()) at += 1;
  let end = at;
  while (at < lines.length) {
    const item = ITEM.exec(lines[at]!);
    if (!item) break;
    const inside = indentOf(lines[at]!) + INSIDE;
    const words = item[3]!;
    const under: string[] = [];
    at += 1;
    end = at;
    // Up to the next line that is not the item's; the blank lines before that one are not either.
    for (; at < lines.length; at += 1) {
      if (!lines[at]!.trim()) continue;
      if (indentOf(lines[at]!) < inside) break;
      while (end <= at) { under.push(outdented(lines[end]!, inside)); end += 1; }
    }
    const inner = under.join('\n');
    items.push({ type: 'taskItem', raw: '', mainContent: words, checked: item[2] !== ' ', text: words, tokens: lexer.inlineTokens(words), nestedTokens: inner.trim() ? readInside(inner, lexer) : undefined });
    // A blank line between two items ends the list: the next one is a list of its own.
    if (at !== end) break;
  }
  if (!items.length) return null;
  return { type: 'taskList', raw: lines.slice(0, end).join('\n') + (end < lines.length ? '\n' : ''), items };
}

/** What stands under an item: a checklist first, if there is one, and the rest as any page is read. */
function readInside(text: string, lexer: MarkdownLexerConfiguration): MarkdownToken[] {
  const list = readTasks(text, lexer);
  if (!list) return lexer.blockTokens(text);
  const rest = text.slice(list.raw!.length);
  return rest.trim() ? [list, ...lexer.blockTokens(rest)] : [list];
}

export const PageTaskList = TaskList.extend({
  markdownTokenizer: {
    name: 'taskList',
    level: 'block',
    start: (src: string) => (/^[ \t]*[-+*][ \t]+\[[ xX]\]\s+/.test(src) ? 0 : -1),
    tokenize: (src, _tokens, lexer) => readTasks(src, lexer) ?? undefined,
  },
});

const numbered = (OrderedList.config as unknown as { markdownTokenizer: MarkdownTokenizer }).markdownTokenizer;
const NUMBER = /^[ \t]*[0-9a-zA-Z]{1,9}[.)]\s/;

/** `src` up to a line after a blank one that is not indented as far as an item's words: a paragraph with a space before
 *  it, which TipTap's numbered list would take into its last item. */
export function numberedPart(src: string): string {
  const lines = src.split('\n');
  const inside = indentOf(lines[0]!) + INSIDE;
  let blank = false;
  let length = 0;
  for (const line of lines) {
    if (!line.trim()) blank = true;
    else if (blank && indentOf(line) < inside && !NUMBER.test(line)) return src.slice(0, length);
    else blank = false;
    length += line.length + 1;
  }
  return src;
}

/** Reads a numbered list; Docs' own (doc-list.ts) reads with it too. */
export const numberedTokenizer: MarkdownTokenizer = {
  ...numbered,
  tokenize: (src, tokens, lexer) => (/^[ \t]*\S{1,9}[.)]\s/.test(src) ? numbered.tokenize(numberedPart(src), tokens, lexer) : undefined),
};
export const PageOrderedList = OrderedList.extend({ markdownTokenizer: numberedTokenizer });
