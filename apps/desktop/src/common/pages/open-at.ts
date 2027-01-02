import { useEffect, type MutableRefObject } from 'react';
import type { Editor } from '@tiptap/react';
import type { Node as PmNode } from '@tiptap/pm/model';
import { Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { afterPaint } from '../../ui/frame';
import { lookAsked, lookShown, useLooks } from '../work/look';

/* Where a page stands when it opens: in its words as it was left, no picture chosen, at a change that waits for an answer if there is one. */

/** The cursor at `pos`, or in the words nearest to it: never a picture, whose bar would lie over the page. */
export function cursorNear(doc: PmNode, pos: number): Selection {
  const at = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  return Selection.findFrom(at, 1, true) ?? Selection.findFrom(at, -1, true) ?? Selection.atStart(doc);
}
/** What was chosen from `from` to `to` when the page was left: its words again, or a cursor where it was a picture. */
function chosenAgain(doc: PmNode, from: number, to: number): Selection {
  const [a, b] = [from, to].map((n) => doc.resolve(Math.max(0, Math.min(n, doc.content.size))));
  const words = a!.parent.inlineContent && b!.parent.inlineContent && !(b!.pos - a!.pos === 1 && a!.nodeAfter?.isText === false);
  return words ? TextSelection.between(a!, b!) : cursorNear(doc, to);
}
/** Puts it there as part of opening the page, not as an edit. */
export const openedAt = (state: EditorState, from: number, to = from): Transaction => state.tr.setSelection(chosenAgain(state.doc, from, to)).setMeta('mobius-load', true).setMeta('addToHistory', false);

/** Changes a page has opened at. Opened again, it is where it was left. */
const shown = new Set<string>();
/** Pictures and tables above it give the page its height after it is drawn, so it is held in view this long. */
const SETTLE_MS = 2000;

/**
 * A page that opens with a change waiting for Keep shows its first one, unless it is in view already or the person has
 * begun to read. Look (`file`, work/look.ts) shows it again. `opening` is the page just opened, set as it loads; `change` names what waits, empty when nothing does.
 */
export function useOpenAtChange(editor: Editor | null, scroller: HTMLElement | null, opening: MutableRefObject<string | null>, page: string | null, change: string, file: string): void {
  const looks = useLooks();
  useEffect(() => {
    if (!scroller) return undefined;
    const stay = () => { opening.current = null; };
    const on = ['pointerdown', 'wheel', 'keydown'] as const;
    on.forEach((e) => scroller.addEventListener(e, stay, { passive: true }));
    return () => on.forEach((e) => scroller.removeEventListener(e, stay));
  }, [scroller, opening]);
  useEffect(() => {
    if (!editor || !scroller || !page || !change) return undefined;
    let asked = lookAsked(file);
    if (asked) opening.current = page;
    if (opening.current !== page) return undefined;
    const name = `${page}\n${change}`;
    if (shown.has(name) && !asked) { opening.current = null; return undefined; }
    let sized: ResizeObserver | undefined, timer = 0;
    const show = () => {
      if (editor.isDestroyed || opening.current !== page) return;
      const first = editor.view.dom.querySelector<HTMLElement>('.doc-change-new, .doc-change-old');
      if (!first) return;
      if (asked || !shown.has(name)) {
        asked = false;
        lookShown(file);
        shown.add(name);
        try { editor.view.dispatch(openedAt(editor.state, editor.view.posAtDOM(first, 0))); } catch { /* the cursor stays where it was */ }
      }
      const box = scroller.getBoundingClientRect(), top = first.getBoundingClientRect().top - box.top;
      if (top < 64 || top > box.height * 0.6) scroller.scrollTo({ top: scroller.scrollTop + top - Math.min(160, box.height / 4) });
    };
    const cancel = afterPaint(() => {
      show();
      sized = new ResizeObserver(show);
      sized.observe(editor.view.dom);
      timer = window.setTimeout(() => { sized?.disconnect(); if (shown.has(name) && opening.current === page) opening.current = null; }, SETTLE_MS);
    });
    return () => { cancel(); sized?.disconnect(); window.clearTimeout(timer); };
  }, [editor, scroller, opening, page, change, file, looks]);
}
