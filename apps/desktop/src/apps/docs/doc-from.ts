import { Extension, Mark, type JSONContent } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { NumberFrom, NumberHeld } from '@mobius/shared';

/**
 * A number that remembers where it came from (docs/guide/numbers-that-keep-up.md): words with a mark, between two
 * comments in the file, which any other reader of Markdown passes over:
 * `<!-- from: {"path":"sheets/P2 budget/Costs.csv","at":"C2",…} -->9,000<!-- /from -->`. The host reads the same
 * (crates/mobius-workspace/src/follow/linked.rs) and leaves the comments out of every copy that goes out.
 */
const OPEN = '<!-- from: ', CLOSE = '<!-- /from -->';
const LINKED = /^<!-- from: (\{.*?\}) -->(.*?)<!-- \/from -->/;

/** The link as it is written: nothing in it ends the comment, or a table's cell. */
export const written = (from: NumberFrom): string => JSON.stringify(from).replace(/-(?=-)|\||>/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`);
const read = (said: string): NumberFrom | null => {
  try { const got = JSON.parse(said) as NumberFrom; return typeof got?.path === 'string' ? got : null; } catch { return null; }
};
/** A document's Markdown without its links, for a copy that leaves Mobius. */
export const withoutFrom = (text: string): string => {
  const plain = text.includes('from notebooks/') ? text.replace(/<!-- picture: from [^\n]*? -->\n?/g, '').replace(/(<!-- picture: [^\n]*?); from [^\n]*?( -->)/g, '$1$2') : text;
  return plain.includes(OPEN) ? plain.replace(/<!-- from: .*?-->/g, '').replaceAll(CLOSE, '') : plain;
};

/** One number on the page. The same one twice is two. */
export interface FromHere { pos: number; end: number; text: string; from: NumberFrom }
export function fromsOf(doc: PmNode): FromHere[] {
  const out: FromHere[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    const said = node.marks.find((m) => m.type.name === 'from')?.attrs.from as string | undefined;
    if (!said) return;
    const last = out.at(-1);
    // Part of it in bold is still one number.
    if (last && last.end === pos && written(last.from) === said) { last.end += node.nodeSize; last.text += node.text ?? ''; return; }
    const from = read(said);
    if (from) out.push({ pos, end: pos + node.nodeSize, text: node.text ?? '', from });
  });
  return out;
}
export const keyOf = (f: Pick<FromHere, 'text' | 'from'>): string => `${written(f.from)} ${f.text}`;

/** A number written over with what its source says now; it stays linked. `was` becomes what it is written from. */
export function follow(state: EditorState, all: readonly { here: FromHere; to: string }[]): Transaction {
  const { tr } = state;
  for (const { here, to } of [...all].sort((a, b) => b.here.pos - a.here.pos)) {
    const marks = state.doc.nodeAt(here.pos)?.marks ?? [];
    tr.replaceWith(here.pos, here.end, state.schema.text(to, marks));
  }
  return tr;
}
/** The number as plain text: it no longer keeps up. */
export const unlinked = (state: EditorState, here: FromHere): Transaction => state.tr.removeMark(here.pos, here.end, state.schema.marks.from);
/** The chosen place, with the number and its link. */
export function putLinked(state: EditorState, text: string, from: NumberFrom): Transaction | null {
  const type = state.schema.marks.from;
  if (!type || !state.selection.$from.parent.inlineContent || state.selection.$from.parent.type.spec.code) return null;
  const marks = state.storedMarks ?? state.selection.$from.marks();
  return state.tr.replaceSelectionWith(state.schema.text(text, type.create({ from: written(from) }).addToSet(marks)), false).setStoredMarks(marks).scrollIntoView();
}

const PLUGIN = new PluginKey<Map<string, NumberHeld>>('docFrom');
/** Tells the page what each number's source says: one that says otherwise is marked. */
export const tellHeld = (state: EditorState, held: Map<string, NumberHeld>): Transaction => state.tr.setMeta(PLUGIN, held).setMeta('addToHistory', false);

/** Links seen in this window, by a short name: what is copied or exported carries the name, never the file's place. */
const NAMES = new Map<string, string>();
const nameOf = (said: string): string => {
  for (const [name, had] of NAMES) if (had === said) return name;
  const name = `n${NAMES.size + 1}-${Math.random().toString(36).slice(2, 8)}`;
  NAMES.set(name, said);
  return name;
};

/** A line that starts with a linked number would be read as a block of HTML: it is a paragraph. */
const FromFirst = Extension.create({
  name: 'fromFirst',
  markdownTokenizer: {
    name: 'fromFirst',
    level: 'block',
    start: (src: string) => src.search(/^<!-- from: /m),
    tokenize: (src: string, _tokens: unknown, lexer: { inlineTokens: (text: string) => unknown[] }) => {
      if (!LINKED.test(src)) return undefined;
      const raw = /^[^\n]+(?:\n(?![ \t]*(?:\n|$|[-*+>#]|\d+[.)] |```|~~~))[^\n]+)*\n?/.exec(src)![0];
      const text = raw.replace(/\n$/, '');
      return { type: 'paragraph', raw, text, tokens: lexer.inlineTokens(text) } as never;
    },
  },
});

export const docFrom = (onPress: (here: FromHere) => void) => [FromFirst, Mark.create({
  name: 'from',
  inclusive: false,
  addAttributes: () => ({ from: { default: '', rendered: false } }),
  parseHTML: () => [{ tag: 'span[data-from]', getAttrs: (el) => { const from = NAMES.get((el as HTMLElement).dataset.from ?? ''); return from ? { from } : false; } }],
  renderHTML: ({ mark }) => ['span', { class: 'doc-from', 'data-from': nameOf(String(mark.attrs.from)) }, 0],
  markdownTokenName: 'from',
  parseMarkdown: (token, helpers) => {
    const said = (token as { from?: string }).from ?? '';
    return said ? helpers.applyMark('from', helpers.parseInline(token.tokens ?? []), { from: said }) : helpers.parseInline(token.tokens ?? []);
  },
  renderMarkdown: (node: JSONContent, helpers) => {
    const inner = helpers.renderChildren(node), from = String(node.attrs?.from ?? '');
    return inner && from ? `${OPEN}${from} -->${inner}${CLOSE}` : inner;
  },
  markdownTokenizer: {
    name: 'from',
    level: 'inline',
    start: (src: string) => src.indexOf(OPEN),
    tokenize: (src: string, _tokens: unknown, lexer: { inlineTokens: (text: string) => unknown[] }) => {
      const m = LINKED.exec(src);
      if (!m) return undefined;
      const from = read(m[1]!);
      return { type: 'from', raw: m[0], text: m[2]!, from: from ? written(from) : '', tokens: lexer.inlineTokens(m[2]!) } as never;
    },
  },
  addProseMirrorPlugins() {
    return [new Plugin<Map<string, NumberHeld>>({
      key: PLUGIN,
      state: { init: () => new Map(), apply: (tr, had) => (tr.getMeta(PLUGIN) as Map<string, NumberHeld> | undefined) ?? had },
      props: {
        decorations: (state) => {
          const held = PLUGIN.getState(state);
          if (!held?.size) return null;
          return DecorationSet.create(state.doc, fromsOf(state.doc).flatMap((f) => {
            const h = held.get(keyOf(f));
            if (h?.gone) return [Decoration.inline(f.pos, f.end, { class: 'doc-from-gone' })];
            if (!h?.to) return [];
            const to = h.to;
            const now = () => { const el = document.createElement('span'); el.className = 'doc-from-to'; el.textContent = to; return el; };
            return [Decoration.inline(f.pos, f.end, { class: 'doc-from-moved' }), Decoration.widget(f.end, now, { side: -1, key: `to:${to}`, ignoreSelection: true, marks: [] })];
          }));
        },
        handleClick: (view, pos, event) => {
          if (event.button !== 0 || !(event.target as Element).closest?.('.doc-from')) return false;
          const here = fromsOf(view.state.doc).find((f) => pos >= f.pos && pos <= f.end);
          if (here) onPress(here);
          return false;
        },
      },
    })];
  },
})];
