/**
 * Equations in Docs (as Word's Insert > Equation): written in LaTeX, kept in the Markdown file as `$…$` in a line and
 * `$$ … $$` on lines of their own (as GitHub, Obsidian and Pandoc keep them), drawn as MathML by Temml. In Word they
 * are Word equations (docx.rs). Click one to change it; an empty one goes when it is left.
 */
import { InputRule, Node, mergeAttributes } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { EditorView, NodeView } from '@tiptap/pm/view';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    docMath: { insertMath: (display?: boolean) => ReturnType };
  }
}

/** `$x^2$` in a line: no space just inside either `$`, and no digit straight after the closing one ("$5 and $6" is money). */
export const INLINE_MATH = /^\$(?!\$)(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/;
/** `$$ … $$` on lines of its own. */
export const BLOCK_MATH = /^\$\$[ \t]*\n?([\s\S]+?)\n?[ \t]*\$\$[ \t]*(?:\n|$)/;

type Temml = typeof import('temml');
let temml: Promise<Temml> | null = null;
/** Temml is read the first time an equation is shown, so documents without one never load it. */
const loadTemml = (): Promise<Temml> => (temml ??= import('temml').then((m) => ((m as unknown as { default?: Temml }).default ?? m)));

/** The equation as MathML (with a line saying what is wrong where the LaTeX cannot be read). */
export async function mathMarkup(tex: string, display: boolean): Promise<string> {
  const t = await loadTemml();
  return t.renderToString(tex, { displayMode: display, throwOnError: false, annotate: true });
}

/** Draws the equation, and on a click (while the page can be changed) gives a box to change its LaTeX in. */
function mathView(display: boolean) {
  return ({ node, view, getPos }: { node: PmNode; view: EditorView; getPos: () => number | undefined }): NodeView => {
    const dom = document.createElement(display ? 'div' : 'span');
    dom.className = display ? 'doc-math doc-math-block' : 'doc-math';
    dom.dataset.math = String(node.attrs.tex ?? '');
    dom.contentEditable = 'false';
    const shown = document.createElement(display ? 'div' : 'span');
    shown.className = 'doc-math-shown';
    shown.setAttribute('role', 'img');
    dom.append(shown);
    let current = node;
    let editing: HTMLInputElement | HTMLTextAreaElement | null = null;
    let drawn = 0;
    const draw = (tex: string) => {
      const n = ++drawn;
      if (!tex.trim()) { shown.textContent = display ? 'Equation' : 'x'; shown.dataset.empty = 'true'; return; }
      delete shown.dataset.empty;
      shown.setAttribute('aria-label', `Equation: ${tex}`);
      shown.title = view.editable ? `${tex} (click to change)` : tex;
      void mathMarkup(tex, display).then((html) => { if (n === drawn) shown.innerHTML = html; }).catch(() => { if (n === drawn) shown.textContent = tex; });
    };
    draw(String(node.attrs.tex ?? ''));
    const commit = (tex: string | null) => {
      if (!editing) return;
      const box = editing;
      editing = null;
      box.remove();
      dom.classList.remove('editing');
      const pos = getPos();
      if (pos === undefined) return;
      const next = tex ?? String(current.attrs.tex ?? '');
      if (!next.trim()) {
        view.dispatch(view.state.tr.delete(pos, pos + current.nodeSize));
      } else if (next !== current.attrs.tex) {
        view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, tex: next }));
      } else draw(next);
      view.focus();
    };
    const edit = () => {
      if (editing || !view.editable) return;
      const box = display ? document.createElement('textarea') : document.createElement('input');
      box.className = 'doc-math-edit';
      box.setAttribute('aria-label', 'Equation in LaTeX');
      box.spellcheck = false;
      box.value = String(current.attrs.tex ?? '');
      if (box instanceof HTMLTextAreaElement) box.rows = Math.max(2, box.value.split('\n').length);
      box.placeholder = display ? '\\int_0^1 x^2\\,dx' : 'x^2';
      box.addEventListener('input', () => draw(box.value));
      box.addEventListener('keydown', (e) => {
        e.stopPropagation();
        const ke = e as KeyboardEvent;
        if (ke.key === 'Escape') { ke.preventDefault(); draw(String(current.attrs.tex ?? '')); commit(null); }
        else if (ke.key === 'Enter' && (!display || ke.ctrlKey || ke.metaKey)) { ke.preventDefault(); commit(box.value); }
      });
      box.addEventListener('blur', () => commit(box.value));
      editing = box;
      dom.classList.add('editing');
      dom.append(box);
      box.focus();
      box.select();
    };
    dom.addEventListener('mousedown', (e) => { if (view.editable) { e.preventDefault(); edit(); } });
    // A new, empty equation opens its box at once.
    if (!String(node.attrs.tex ?? '').trim() && view.editable) queueMicrotask(edit);
    return {
      dom,
      update: (next) => {
        if (next.type !== current.type) return false;
        current = next;
        dom.dataset.math = String(next.attrs.tex ?? '');
        if (!editing) draw(String(next.attrs.tex ?? ''));
        return true;
      },
      selectNode: () => dom.classList.add('ProseMirror-selectednode'),
      deselectNode: () => dom.classList.remove('ProseMirror-selectednode'),
      stopEvent: (e) => editing !== null && e.target === editing,
      ignoreMutation: () => true,
      destroy: () => { drawn++; },
    };
  };
}

/** An equation in a line of text: `$…$`. Typing `$x^2$` makes one. */
export const MathInline = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({ tex: { default: '' } }),
  parseHTML: () => [{ tag: 'span[data-math]', getAttrs: (el) => ({ tex: (el as HTMLElement).dataset.math ?? '' }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-math': String(node.attrs.tex), class: 'doc-math' }), String(node.attrs.tex)],
  renderText: ({ node }) => `$${String(node.attrs.tex)}$`,
  markdownTokenName: 'mathInline',
  parseMarkdown: (token, helpers) => helpers.createNode('mathInline', { tex: (token as { tex?: string }).tex ?? '' }),
  renderMarkdown: (node) => `$${String(node.attrs?.tex ?? '')}$`,
  markdownTokenizer: {
    name: 'mathInline',
    level: 'inline',
    start: (src: string) => src.indexOf('$'),
    tokenize: (src: string) => {
      const m = INLINE_MATH.exec(src);
      return m ? { type: 'mathInline', raw: m[0], tex: m[1] } : undefined;
    },
  },
  addNodeView: () => mathView(false),
  addInputRules() {
    return [new InputRule({
      find: /(?:^|[\s(])\$((?!\s)(?:\\.|[^$\\\n])+?(?<!\s))\$$/,
      handler: ({ state, range, match }) => {
        const tex = match[1] ?? '';
        const lead = match[0].startsWith('$') ? 0 : 1;
        state.tr.replaceWith(range.from + lead, range.to, this.type.create({ tex }));
      },
    })];
  },
  // Alt+= makes a new equation, as in Word.
  addKeyboardShortcuts() {
    return { 'Alt-=': () => this.editor.commands.insertMath(false) };
  },
  addCommands() {
    return {
      insertMath: (display = false) => ({ commands }) => commands.insertContent({ type: display ? 'mathBlock' : 'mathInline', attrs: { tex: '' } }),
    };
  },
});

/** An equation on lines of its own, centred: `$$ … $$`. */
export const MathBlock = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: () => ({ tex: { default: '' } }),
  parseHTML: () => [{ tag: 'div[data-math]', getAttrs: (el) => ({ tex: (el as HTMLElement).dataset.math ?? '' }) }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { 'data-math': String(node.attrs.tex), class: 'doc-math doc-math-block' }), String(node.attrs.tex)],
  renderText: ({ node }) => `$$${String(node.attrs.tex)}$$`,
  markdownTokenName: 'mathBlock',
  parseMarkdown: (token, helpers) => helpers.createNode('mathBlock', { tex: (token as { tex?: string }).tex ?? '' }),
  renderMarkdown: (node) => `$$\n${String(node.attrs?.tex ?? '').trim()}\n$$`,
  markdownTokenizer: {
    name: 'mathBlock',
    level: 'block',
    start: (src: string) => src.search(/^\$\$/m),
    tokenize: (src: string) => {
      const m = BLOCK_MATH.exec(src);
      return m ? { type: 'mathBlock', raw: m[0], tex: (m[1] ?? '').trim() } : undefined;
    },
  },
  addNodeView: () => mathView(true),
  addInputRules() {
    // `$$` and a space at the start of an empty line: a new equation of its own.
    return [new InputRule({
      find: /^\$\$\s$/,
      handler: ({ state, range }) => {
        const $from = state.doc.resolve(range.from);
        if ($from.parent.textContent.trim() !== '$$') return null;
        state.tr.replaceRangeWith($from.before(), $from.after(), this.type.create({ tex: '' }));
        return undefined;
      },
    })];
  },
});

export const docMath = [MathInline, MathBlock];
