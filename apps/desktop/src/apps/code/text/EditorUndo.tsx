import { useEffect, useRef, useSyncExternalStore } from 'react';
import { ToolbarUndoFrom } from '../../../ui';

/**
 * The bar's Undo and Redo for the editor's own history. With several editors side by side they are for the one typed in
 * last, and for the first until one has been.
 */
let front: symbol | null = null;
const heard = new Set<() => void>();
let open = 0;
const count = (by: number) => { open += by; heard.forEach((h) => h()); };
const bringFront = (to: symbol | null) => { if (front === to) return; front = to; heard.forEach((h) => h()); };
const listen = (h: () => void) => { heard.add(h); return () => { heard.delete(h); }; };

export function EditorUndo({ first, focused, undo, redo, canUndo, canRedo }: { /** The first editor, not one beside it. */ first: boolean; focused: boolean; undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean }) {
  const me = useRef(Symbol('editor')).current;
  const now = useSyncExternalStore(listen, () => front);
  useEffect(() => { if (focused) bringFront(me); }, [focused, me]);
  useEffect(() => () => { if (front === me) bringFront(null); }, [me]);
  useEffect(() => { count(1); return () => count(-1); }, []);
  return now === me || (now === null && first) ? <ToolbarUndoFrom undo={undo} redo={redo} canUndo={canUndo} canRedo={canRedo} /> : null;
}

/** With no editor showing (a comparison, Mobius's changes, no file), there is no typing to take back: both are off. */
export function NothingToUndo() {
  return useSyncExternalStore(listen, () => open) === 0 ? <ToolbarUndoFrom undo={() => undefined} redo={() => undefined} canUndo={false} canRedo={false} /> : null;
}
