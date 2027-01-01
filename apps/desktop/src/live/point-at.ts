/**
 * Mobius pointing at something on its own screen (show.point, docs/design/talk-while-working.md step 5): the thing is
 * found by the name it shows (a button's or tab's words, a field's label, a heading), so every app works without
 * opting in, and an app can name a piece that has no words with `data-point`.
 */

const POINTABLE = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], [role="treeitem"], [role="option"], [role="link"], input, select, textarea, label, h1, h2, h3, h4, [data-point], [aria-label]';

const plain = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/** The name an element shows, as a person would say it. */
export function nameOf(el: Element): string {
  const own = el.getAttribute('data-point') ?? el.getAttribute('aria-label') ?? '';
  if (own.trim()) return plain(own);
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const text = labelledBy.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '').join(' ');
    if (text.trim()) return plain(text);
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    const label = el.labels?.[0]?.textContent ?? el.getAttribute('placeholder') ?? '';
    if (label.trim()) return plain(label);
  }
  return plain(el.textContent ?? el.getAttribute('title') ?? '');
}

const shown = (el: Element): boolean => {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.top > window.innerHeight || r.left > window.innerWidth) return false;
  return !el.closest('[hidden], [aria-hidden="true"], [inert]');
};

/** The showing element best named `what`: the whole name first, then one that starts with it, then one that has it. */
export function findPointable(root: ParentNode, what: string): Element | null {
  const wanted = plain(what);
  if (!wanted) return null;
  const all = [...root.querySelectorAll(POINTABLE)].filter(shown);
  const at = bestMatch(all.map(nameOf), wanted);
  return at === -1 ? null : all[at]!;
}

/** Which of these names is the thing asked for: the whole name first, then one that starts with it, then one that has
 *  it. -1 when none is. */
export function bestMatch(names: readonly string[], what: string): number {
  const wanted = plain(what);
  if (!wanted) return -1;
  const ok = (n: string) => n.length > 0 && n.length <= 200;
  for (const fits of [(n: string) => n === wanted, (n: string) => n.startsWith(wanted), (n: string) => n.includes(wanted)]) {
    const i = names.findIndex((n) => ok(n) && fits(plain(n)));
    if (i !== -1) return i;
  }
  return -1;
}
