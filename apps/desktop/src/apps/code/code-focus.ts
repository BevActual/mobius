import { useEffect } from 'react';
import { afterPaint, askingMobius } from '../../ui/frame';

/** Gives the open file the keyboard once it is drawn, unless the person is with Mobius. */
export function focusFile(when: (at: Element | null) => boolean = () => true): () => void {
  return afterPaint(() => {
    const at = document.activeElement;
    if (askingMobius(at) || !when(at)) return;
    const input = document.querySelector<HTMLTextAreaElement>('.code-pane-main .ed-input');
    if (input?.offsetParent) input.focus({ preventScroll: true });
  });
}

/**
 * A file just opened takes the keyboard when nothing else would keep it: what was pressed is gone, or is in the list that
 * closes as the file opens. Without it, what is typed next is read as the window's shortcuts. A list that stays keeps it.
 */
export function useOpenedFocus(path: string | undefined): void {
  useEffect(() => (path ? focusFile((at) => !at || at === document.body || !at.isConnected || at.closest('.ui-over') !== null) : undefined), [path]);
}
