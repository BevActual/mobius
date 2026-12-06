import { Mark, markInputRule, markPasteRule, mergeAttributes } from '@tiptap/core';

const TYPED = /(?:^|\s)(==(?!\s+==)((?:[^=]+))==(?!\s+==))$/;
const PASTED = /(?:^|\s)(==(?!\s+==)((?:[^=]+))==(?!\s+==))/g;

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    highlight: { toggleHighlight: () => ReturnType };
  }
}

/**
 * A highlighter mark over words, written `==like this==` as Obsidian and Bear write it, so the note stays plain
 * Markdown that other apps read. Ctrl+Shift+H, or typing `==words==`.
 */
export const Highlight = Mark.create({
  name: 'highlight',
  parseHTML() { return [{ tag: 'mark' }]; },
  renderHTML({ HTMLAttributes }) { return ['mark', mergeAttributes(HTMLAttributes, { class: 'note-highlight' }), 0]; },
  addCommands() {
    return { toggleHighlight: () => ({ commands }) => commands.toggleMark(this.name) };
  },
  addInputRules() { return [markInputRule({ find: TYPED, type: this.type })]; },
  addPasteRules() { return [markPasteRule({ find: PASTED, type: this.type })]; },
  addKeyboardShortcuts() {
    return { 'Mod-Shift-h': () => this.editor.commands.toggleHighlight() };
  },
  parseMarkdown(token, helpers) {
    return helpers.applyMark(this.name, helpers.parseInline(token.tokens ?? []));
  },
  renderMarkdown(node, helpers) {
    return `==${helpers.renderChildren(node)}==`;
  },
  markdownTokenizer: {
    name: 'highlight',
    level: 'inline',
    start(src) { return src.indexOf('=='); },
    tokenize(src, _tokens, lexer) {
      const match = /^==(?=\S)([\s\S]*?\S)==/.exec(src);
      if (!match) return undefined;
      return { type: 'highlight', raw: match[0], text: match[1]!, tokens: lexer.inlineTokens(match[1]!) };
    },
  },
});
