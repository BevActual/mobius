import { useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import type { PluginKey } from '@tiptap/pm/state';
import { useEditor, type UseEditorOptions } from '@tiptap/react';

/**
 * A redraw must never undo what a person is choosing. The browser moves the selection first and tells the editor a
 * moment later; an editor brought up to date in between puts its own, older selection back, and a step of Shift+arrow
 * is lost. So the app's redraws leave the editor alone, and what must be drawn in it takes the selection in first.
 */

type Props = NonNullable<UseEditorOptions['editorProps']>;
const ONCE = ['once'];

/**
 * `useEditor` for an editor whose options stay as they were made: a redraw of the app is not passed on to it. Its
 * handlers are always the newest ones. (Tiptap compares options by identity, so options written in place are new on
 * every redraw, and each time it updates the page.)
 */
export function useSteadyEditor(options: UseEditorOptions): Editor | null {
  const now = useRef<Props>({});
  now.current = options.editorProps ?? {};
  const [editorProps] = useState(() => Object.fromEntries(Object.entries(now.current).map(([name, value]) => [
    name, typeof value === 'function' ? (...args: unknown[]) => (now.current as Record<string, (...a: unknown[]) => unknown>)[name]?.(...args) : value,
  ])) as Props);
  return useEditor({ ...options, editorProps }, ONCE);
}

/** Takes in a selection the browser has made and not told the editor of yet. Before anything the app itself changes. */
export function takeSelection(view: Editor['view']): void {
  (view as unknown as { domObserver: { flush(): void } }).domObserver.flush();
}

/** Has a plugin draw its marks again. */
export function redrawMarks(editor: Editor | null, key: PluginKey, told: unknown = true): void {
  if (!editor || editor.isDestroyed) return;
  takeSelection(editor.view);
  editor.view.dispatch(editor.state.tr.setMeta(key, told));
}
