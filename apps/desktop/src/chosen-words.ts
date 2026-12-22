/**
 * Words chosen in the page stay marked while a box asks about them (the Ask box, a new comment): typing in the box takes
 * the page's own selection away. Drawn with the CSS highlight `mobius-chosen`, so the page itself is not touched.
 */
const NAME = 'mobius-chosen';

/** The chosen words' range now, inside the stage; null when nothing is chosen there. */
export function chosenRange(): Range | null {
  const s = document.getSelection();
  if (!s?.rangeCount || s.isCollapsed) return null;
  const at = s.anchorNode instanceof Element ? s.anchorNode : s.anchorNode?.parentElement;
  return at?.closest('.stage') ? s.getRangeAt(0).cloneRange() : null;
}

export function markChosen(range: Range | null): void {
  if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight === 'undefined') return;
  if (range) CSS.highlights.set(NAME, new Highlight(range)); else CSS.highlights.delete(NAME);
}
