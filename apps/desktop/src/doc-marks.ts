import { Mark, Node, markInputRule, mergeAttributes } from '@tiptap/core';

/**
 * Docs' marks and blocks beyond CommonMark, written so the file stays Markdown other apps read (Pandoc's way for raised
 * and lowered words, an HTML comment for a page break):
 * - `^2^` raised (superscript), Ctrl+. as in Google Docs;
 * - `~2~` lowered (subscript), Ctrl+, ; `~~words~~` stays struck through;
 * - `<!-- page break -->` on a line of its own: a new page when printed or saved as PDF, and in the Word copy
 *   (crates/mobius-workspace/src/docx.rs reads and writes the same).
 * Highlight (`==words==`) is Notes' own mark (note-highlight.ts).
 */

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    superscript: { toggleSuperscript: () => ReturnType };
    subscript: { toggleSubscript: () => ReturnType };
    pageBreak: { setPageBreak: () => ReturnType };
  }
}

/** A raised or lowered run: one mark each side, no space inside, not after a backslash; `~~` is struck. */
export function shiftedAt(src: string, mark: '^' | '~'): { raw: string; text: string } | null {
  if (src[0] !== mark || src[1] === mark || !src[1] || /\s/.test(src[1])) return null;
  for (let i = 2; i < src.length; i += 1) {
    const c = src[i]!;
    if (/\s|\[|\]/.test(c)) return null;
    if (c === mark) {
      if (src[i + 1] === mark || src[i - 1] === '\\') return null;
      return { raw: src.slice(0, i + 1), text: src.slice(1, i) };
    }
  }
  return null;
}

const shifted = (name: 'superscript' | 'subscript', tag: 'sup' | 'sub', mark: '^' | '~', key: string) => Mark.create({
  name,
  excludes: name === 'superscript' ? 'subscript' : 'superscript',
  parseHTML() { return [{ tag }]; },
  renderHTML({ HTMLAttributes }) { return [tag, mergeAttributes(HTMLAttributes), 0]; },
  addCommands() {
    const toggle = () => ({ commands }: { commands: { toggleMark: (name: string) => boolean } }) => commands.toggleMark(this.name);
    return name === 'superscript' ? { toggleSuperscript: toggle } : { toggleSubscript: toggle };
  },
  addKeyboardShortcuts() { return { [key]: () => this.editor.commands.toggleMark(this.name) }; },
  // Typing `x^2^` raises the 2; `H~2~` lowers it. No space inside, as the file's reader needs.
  addInputRules() {
    const m = mark === '^' ? '\\^' : '~';
    return [markInputRule({ find: new RegExp(`(?:^|[^${m}\\\\])(${m}([^\\s${m}]+)${m})$`), type: this.type })];
  },
  parseMarkdown(token, helpers) { return helpers.applyMark(this.name, helpers.parseInline(token.tokens ?? [])); },
  renderMarkdown(node, helpers) {
    const inner = helpers.renderChildren(node);
    // A space inside would not read back as one: written as it is, the words stay, only not raised.
    return /\s/.test(inner) || !inner ? inner : `${mark}${inner}${mark}`;
  },
  markdownTokenizer: {
    name,
    level: 'inline',
    start(src) {
      for (let i = src.indexOf(mark); i !== -1; i = src.indexOf(mark, i + 1)) if (shiftedAt(src.slice(i), mark) && src[i - 1] !== mark) return i;
      return -1;
    },
    tokenize(src, _tokens, lexer) {
      const got = shiftedAt(src, mark);
      return got ? { type: name, raw: got.raw, text: got.text, tokens: lexer.inlineTokens(got.text) } : undefined;
    },
  },
});

export const Superscript = shifted('superscript', 'sup', '^', 'Mod-.');
export const Subscript = shifted('subscript', 'sub', '~', 'Mod-,');

export const PAGE_BREAK = '<!-- page break -->';
const BREAK_LINE = /^<!--\s*page ?break\s*-->[ \t]*(?:\n|$)/i;

/** A new page from here: a dashed line across the page on screen, the next page on paper and in Word. */
export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML() { return [{ tag: 'div[data-page-break]' }]; },
  renderHTML() { return ['div', { 'data-page-break': '', class: 'doc-page-break', contenteditable: 'false' }, ['span', {}, 'Page break']]; },
  addCommands() {
    return {
      setPageBreak: () => ({ chain }) => chain().insertContent([{ type: this.name }, { type: 'paragraph' }]).run(),
    };
  },
  // Ctrl+Enter, as Word and Google Docs.
  addKeyboardShortcuts() { return { 'Mod-Enter': () => this.editor.commands.setPageBreak() }; },
  parseMarkdown(_token, helpers) { return helpers.createNode('pageBreak'); },
  renderMarkdown() { return PAGE_BREAK; },
  markdownTokenizer: {
    name: 'pageBreak',
    level: 'block',
    start(src) { return src.search(/^<!--\s*page ?break\s*-->/im); },
    tokenize(src) {
      const m = BREAK_LINE.exec(src);
      return m ? { type: 'pageBreak', raw: m[0] } : undefined;
    },
  },
});

export const docMarks = [Superscript, Subscript, PageBreak];
