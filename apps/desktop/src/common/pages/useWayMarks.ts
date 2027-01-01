import { generateHTML, type Editor } from '@tiptap/core';
import { useEffect } from 'react';
import type { WayHere } from '@mobius/shared';
import { paint } from './on-screen';
import { wordMarks } from './way-marks';

const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, pre';
const blocksOf = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>(BLOCKS)].filter((el) => !el.closest('[contenteditable="false"]'));

/** The part of `el` from one character of its text to another. */
function stretch(el: Element, from: number, to: number): Range | null {
  const range = document.createRange();
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let at = 0, begun = false;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (!begun && from < at + length) { range.setStart(node, from - at); begun = true; }
    if (begun && to <= at + length) { range.setEnd(node, to - at); return range; }
    at += length;
  }
  return null;
}

/**
 * The words of a page that differ from the real one, marked while another way shows (Try it both ways). Drawn over the
 * page with a CSS highlight, so the page itself is not touched. `path` is the page in the workspace. The real
 * page is drawn through the editor's own schema, so only words can differ.
 */
export function useWayMarks(editor: Editor | null, path: string | null, way: WayHere | undefined, text: string): void {
  const id = way?.id;
  useEffect(() => {
    const api = window.mobius.ways;
    if (!api || !editor || !path || !id) return undefined;
    let live = true;
    // After the editor has drawn what was typed or read.
    const t = window.setTimeout(() => {
      void api.real(path).then((real) => {
        if (!live || editor.isDestroyed || !real.ok || real.text === null) return;
        const page = document.createElement('template');
        page.innerHTML = editor.markdown && real.text.trim() ? generateHTML(editor.markdown.parse(real.text), editor.extensionManager.extensions) : '';
        const now = blocksOf(editor.view.dom);
        const marks = wordMarks(blocksOf(page.content).map((b) => b.textContent ?? ''), now.map((b) => b.textContent ?? ''));
        paint('mobius-way', marks.flatMap((m) => { const r = stretch(now[m.block]!, m.from, m.to); return r ? [r] : []; }));
      }).catch(() => undefined);
    }, 150);
    return () => { live = false; window.clearTimeout(t); };
  }, [editor, path, id, text]);
  useEffect(() => (id ? () => paint('mobius-way', null) : undefined), [id, path]);
}
