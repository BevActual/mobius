import type { Editor } from '@tiptap/core';

/**
 * Runs `fn` once, after the next frame is drawn, or after `ms` if no frame comes first. A window that is covered,
 * minimised or not drawn (as the e2e window often is) gets no animation frames at all, so anything that must happen,
 * such as moving focus, selecting text, scrolling to a row or printing, never waits on a frame alone.
 * Returns a cancel function.
 */
export function afterPaint(fn: () => void, ms = 50): () => void {
  let done = false;
  const once = () => {
    if (done) return;
    done = true;
    if (frame !== null && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(frame);
    clearTimeout(timer);
    fn();
  };
  const frame = typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame(once) : null;
  const timer = setTimeout(once, ms);
  return () => {
    done = true;
    if (frame !== null && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
}

/**
 * The person is with Mobius: in the Ask box or on its button, or writing a message. A page that Mobius opens then (the
 * note it just wrote) leaves the keyboard there, or the next words typed would land in that page.
 */
export function askingMobius(at: Element | null = document.activeElement): boolean {
  return !!at && (!!at.closest('.ask-box, .one-ask') || (at.matches('textarea, input, [contenteditable="true"]') && !!at.closest('.chat')));
}

/**
 * Gives a page just opened the keyboard, its cursor already placed, once the page is drawn. Who has the keyboard is
 * looked at then, not when the page began to open: a message to Mobius begun in between would go on in the page.
 */
export function focusOpened(editor: Editor, scrollIntoView = false): void {
  afterPaint(() => {
    if (editor.isDestroyed || askingMobius()) return;
    editor.view.focus();
    if (scrollIntoView) editor.commands.scrollIntoView();
  });
}
