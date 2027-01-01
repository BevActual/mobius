import { Extension, Mark, Node, markInputRule, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';

/**
 * Docs' marks and blocks beyond CommonMark, written so the file stays Markdown other apps read (Pandoc's way for raised
 * and lowered words, an HTML comment for a page break):
 * - `^2^` raised (superscript), Ctrl+. as in Google Docs;
 * - `~2~` lowered (subscript), Ctrl+, ; `~~words~~` stays struck through;
 * - `<!-- page break -->` on a line of its own: a new page when printed or saved as PDF, and in the Word copy
 *   (crates/mobius-workspace/src/docx.rs reads and writes the same).
 * - footnotes, `[^1]` in the text and `[^1]: …` at the end (note-kept.ts's nodes); Word puts them at the foot of the page.
 * Highlight (`==words==`) is Notes' own mark (note-highlight.ts).
 */

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    superscript: { toggleSuperscript: () => ReturnType };
    subscript: { toggleSubscript: () => ReturnType };
    pageBreak: { setPageBreak: () => ReturnType };
    docFootnotes: { insertFootnote: () => ReturnType };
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

/** The next footnote's number: one more than the highest number used (a named one, `[^web]`, is passed over). */
export function nextFootnote(labels: readonly string[]): string {
  let top = 0;
  for (const l of labels) if (/^\d+$/.test(l)) top = Math.max(top, Number(l));
  return String(top + 1);
}

/**
 * Footnotes numbered as they are read: each numbered label to its new number (1, 2, 3… by its first mark in the text,
 * then the notes with no mark, in their order). Named ones (`[^web]`) keep their names.
 */
export function footnoteOrder(refs: readonly string[], notes: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const l of [...refs, ...notes]) if (/^\d+$/.test(l) && !out.has(l)) out.set(l, String(out.size + 1));
  return out;
}

/**
 * A footnote at the caret (Ctrl+Alt+F, as Word): a number raised there (the others renumbered in reading order), its line at the end of the document with
 * the caret in it to write the note. Needs FootnoteRef and Footnote in the editor.
 */
export const Footnotes = Extension.create({
  name: 'docFootnotes',
  addCommands() {
    return {
      insertFootnote: () => ({ state, tr, dispatch }) => {
        const ref = state.schema.nodes.footnoteRef;
        const note = state.schema.nodes.footnote;
        if (!ref || !note) return false;
        if (!dispatch) return true;
        const labels: string[] = [];
        state.doc.descendants((n) => { if (n.type === ref || n.type === note) labels.push(String(n.attrs.label)); });
        const label = nextFootnote(labels);
        tr.insert(tr.selection.to, ref.create({ label }));
        // After the last block, or in place of an empty paragraph the document ends with.
        const last = tr.doc.lastChild;
        const end = tr.doc.content.size;
        const at = last && last.type.name === 'paragraph' && last.content.size === 0 ? end - last.nodeSize : end;
        tr.replaceWith(at, end, note.create({ label }));
        // Numbered in reading order, as Word does: one put in before others takes their place and they move on.
        const refs: string[] = [];
        tr.doc.descendants((n) => { if (n.type === ref) refs.push(String(n.attrs.label)); });
        const notes: string[] = [];
        tr.doc.forEach((n) => { if (n.type === note) notes.push(String(n.attrs.label)); });
        const order = footnoteOrder(refs, notes);
        const now = order.get(label) ?? label;
        tr.doc.descendants((n, pos) => {
          if (n.type !== ref && n.type !== note) return true;
          const to = order.get(String(n.attrs.label));
          if (to && to !== n.attrs.label) tr.setNodeMarkup(pos, undefined, { ...n.attrs, label: to });
          return n.type !== ref;
        });
        // The notes at the end in that order too, when they are the document's last blocks.
        let first = tr.doc.childCount;
        while (first > 0 && tr.doc.child(first - 1).type === note) first -= 1;
        const run: { label: string; node: typeof tr.doc }[] = [];
        for (let i = first; i < tr.doc.childCount; i++) run.push({ label: String(tr.doc.child(i).attrs.label), node: tr.doc.child(i) });
        const rank = (l: string) => (/^\d+$/.test(l) ? Number(l) : Number.MAX_SAFE_INTEGER);
        const sorted = [...run].sort((a, b) => rank(a.label) - rank(b.label));
        let from = 0;
        for (let i = 0; i < first; i++) from += tr.doc.child(i).nodeSize;
        if (sorted.some((x, i) => x !== run[i])) tr.replaceWith(from, tr.doc.content.size, sorted.map((x) => x.node));
        // The caret in the new note, to write it.
        let caret = -1;
        tr.doc.forEach((n, pos) => { if (caret < 0 && n.type === note && String(n.attrs.label) === now) caret = pos + 1; });
        tr.setSelection(TextSelection.create(tr.doc, caret > 0 ? caret : tr.doc.content.size - 1)).scrollIntoView();
        return true;
      },
    };
  },
  // By the key's place (KeyF), not its letter: Alt changes the letter on a Mac (as Docs' Alt+Shift+D). Ctrl, not Cmd,
  // on a Mac too: Cmd+Option+F replaces there, as in Google Docs.
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({
      key: new PluginKey('docFootnotes'),
      props: {
        handleKeyDown: (view, e) => {
          if (!e.altKey || e.shiftKey || !e.ctrlKey || e.metaKey || e.code !== 'KeyF') return false;
          // A caret moved by a key just before (End) reaches the editor's state on the next selectionchange: read it now.
          (view as unknown as { domObserver?: { flush?: () => void } }).domObserver?.flush?.();
          return editor.commands.insertFootnote();
        },
      },
    })];
  },
});

export const docMarks = [Superscript, Subscript, PageBreak];
