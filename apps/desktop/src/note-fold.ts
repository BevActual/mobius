import { Extension } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/**
 * Folding a note's sections, as Apple Notes' collapsible headings: a chevron before each heading (not the title) hides
 * what follows it up to the next heading of its level or above. What is folded is the person's view, not the note:
 * the file keeps every line, and the choice is kept per note on this computer.
 */

/** A heading's name for its fold: its level and words, and which one of that name it is, so two "Notes" stay apart. */
export interface FoldHeading { key: string; level: number; index: number }

/** The page's own headings, top level only, with their keys; the title (a first `#` heading) is not one of them. */
export function foldHeadings(doc: PmNode): FoldHeading[] {
  const seen = new Map<string, number>();
  const out: FoldHeading[] = [];
  doc.forEach((node, _offset, index) => {
    if (node.type.name !== 'heading') return;
    const level = Number(node.attrs.level);
    if (index === 0 && level === 1) return;
    const name = `${level}:${node.textContent.trim()}`;
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    out.push({ key: n === 0 ? name : `${name}#${n + 1}`, level, index });
  });
  return out;
}

/** Which top-level blocks are hidden, by index, when the headings with these keys are folded. */
export function hiddenBlocks(headings: readonly FoldHeading[], blockCount: number, folded: ReadonlySet<string>): Set<number> {
  const hidden = new Set<number>();
  headings.forEach((h, i) => {
    if (!folded.has(h.key) || hidden.has(h.index)) return;
    const next = headings.slice(i + 1).find((o) => o.level <= h.level);
    for (let b = h.index + 1; b < (next ? next.index : blockCount); b++) hidden.add(b);
  });
  return hidden;
}

const storeKey = (path: string) => `mobius.notes.folds:${path}`;
export function readFolds(path: string | null): Set<string> {
  if (!path) return new Set();
  try { const raw: unknown = JSON.parse(localStorage.getItem(storeKey(path)) ?? '[]'); return new Set(Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : []); } catch { return new Set(); }
}
function writeFolds(path: string | null, folds: ReadonlySet<string>): void {
  if (!path) return;
  try { if (folds.size) localStorage.setItem(storeKey(path), JSON.stringify([...folds])); else localStorage.removeItem(storeKey(path)); } catch { /* only for this session */ }
}

interface FoldState { folded: Set<string>; deco: DecorationSet; path: string | null }
export const foldKey = new PluginKey<FoldState>('note-fold');

function draw(doc: PmNode, folded: Set<string>, toggle: (key: string) => void): DecorationSet {
  const headings = foldHeadings(doc);
  if (!headings.length) return DecorationSet.empty;
  const hidden = hiddenBlocks(headings, doc.childCount, folded);
  const byIndex = new Map(headings.map((h) => [h.index, h]));
  const decos: Decoration[] = [];
  let pos = 0;
  doc.forEach((node, offset, index) => {
    pos = offset;
    const h = byIndex.get(index);
    if (h && !hidden.has(index)) {
      const shut = folded.has(h.key);
      const words = node.textContent.trim() || 'this section';
      decos.push(Decoration.widget(pos + 1, () => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'note-fold';
        b.contentEditable = 'false';
        b.setAttribute('aria-expanded', String(!shut));
        b.setAttribute('aria-label', `${shut ? 'Unfold' : 'Fold'} ${words}`);
        b.title = shut ? 'Show this section' : 'Fold this section';
        b.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7.5 5.5 4.5 4.5-4.5 4.5" /></svg>';
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', (e) => { e.preventDefault(); toggle(h.key); });
        return b;
      }, { side: -1, key: `fold:${h.key}:${shut}`, ignoreSelection: true, stopEvent: () => true }));
      if (shut) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'note-folded-head' }));
    }
    if (hidden.has(index)) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'note-folded' }));
  });
  return DecorationSet.create(doc, decos);
}

/** Folding for the note at `path()`; its folds are read again when another note is shown. */
export const NoteFold = (path: () => string | null) => Extension.create({
  name: 'noteFold',
  addProseMirrorPlugins() {
    const editor = this.editor;
    const toggle = (key: string) => {
      const state = foldKey.getState(editor.state);
      if (!state) return;
      const folded = new Set(state.folded);
      if (folded.has(key)) folded.delete(key); else folded.add(key);
      writeFolds(path(), folded);
      editor.view.dispatch(editor.state.tr.setMeta(foldKey, { folded }));
    };
    const build = (doc: PmNode, folded: Set<string>): FoldState => ({ folded, deco: draw(doc, folded, toggle), path: path() });
    return [new Plugin<FoldState>({
      key: foldKey,
      state: {
        init: (_, state: EditorState) => build(state.doc, readFolds(path())),
        apply: (tr, old) => {
          const meta = tr.getMeta(foldKey) as { folded?: Set<string>; reload?: boolean } | undefined;
          // Another note in the same editor: its own folds.
          if (meta?.reload || old.path !== path()) return build(tr.doc, readFolds(path()));
          if (meta?.folded) return build(tr.doc, meta.folded);
          return tr.docChanged ? build(tr.doc, old.folded) : old;
        },
      },
      props: { decorations: (state) => foldKey.getState(state)?.deco },
    })];
  },
});
