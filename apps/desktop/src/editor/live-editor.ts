import type { Editor } from '@tiptap/core';
import type { PluginKey, Transaction } from '@tiptap/pm/state';
import { useEffect, useMemo, useRef } from 'react';
import { LiveDocument } from './live-document';

/**
 * A Docs or Notes editor kept on the live copy of the page it shows (docs/design/live-documents.md). These editors show
 * one page after another, so the link is moved by hand: `to(null)` before another page is put in the editor (its
 * loading must never reach the copy of the page being left), `to(path)` once the editor shows `path`.
 *
 * `onOwner(path, owner, left)` says whether this window saves `path` (another window may have had it open first);
 * `left` when the editor has left that page's copy, so the page is this window's own again.
 */
export interface LiveLink {
  /** Joins the live copy of `path`, which the editor shows now; null leaves the one joined. */
  to(path: string | null): void;
  /** The path joined, or null. */
  readonly path: string | null;
}

export function useLiveLink(editor: Editor | null, onOwner: (path: string, owner: boolean, left: boolean) => void): LiveLink {
  const doc = useRef<LiveDocument | null>(null);
  const said = useRef(onOwner);
  said.current = onOwner;
  const link = useMemo<LiveLink>(() => ({
    get path() { return doc.current?.path ?? null; },
    to(path: string | null) {
      const was = doc.current;
      if (was && was.path === path) return;
      if (was) {
        doc.current = null;
        was.stop();
        said.current(was.path, true, true);
      }
      const api = window.mobius?.live;
      if (!editor || editor.isDestroyed || !path || !api) return;
      const made = new LiveDocument(api, path, {
        state: () => editor.state,
        dispatch: (tr) => { if (!editor.isDestroyed) editor.view.dispatch(tr); },
        plugin: (add, remove) => {
          if (editor.isDestroyed) return;
          if (remove) editor.unregisterPlugin((remove as unknown as { spec: { key?: PluginKey } }).spec.key ?? 'collab$');
          if (add) editor.registerPlugin(add);
        },
      }, (owner) => { if (doc.current === made) said.current(path, owner, false); });
      doc.current = made;
      made.start().then(
        () => { if (doc.current === made) said.current(path, made.owner, false); },
        () => { if (doc.current === made) { doc.current = null; made.stop(); said.current(path, true, true); } },
      );
    },
  }), [editor]);
  // What is typed here goes to the copy; what came from it (or the copy's first showing) does not go back.
  useEffect(() => {
    if (!editor) return undefined;
    const sent = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged && !transaction.getMeta('mobius-live') && !transaction.getMeta('collab$')) doc.current?.changed();
    };
    editor.on('transaction', sent);
    return () => {
      editor.off('transaction', sent);
      link.to(null);
    };
  }, [editor, link]);
  return link;
}
