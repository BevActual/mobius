/**
 * Words found on the page as it is drawn, so they can be marked where they stand without the app that draws them having
 * to know (Change it once): the CSS highlight API paints them and nothing in the document changes.
 */

const BLOCK = 'p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, pre, button, [role="gridcell"], [role="option"], [role="row"], div';
const wordsIn = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** How much of `line` is in `text`, 0 to 1. */
export function sharedWith(text: string, line: string): number {
  const want = wordsIn(line);
  if (want.size === 0) return 0;
  const have = wordsIn(text);
  let same = 0;
  for (const w of want) if (have.has(w)) same++;
  return same / want.size;
}

/** Where `words` stand in `text` by themselves ("3 March" is not in "13 March"), or -1. */
export function wholeAt(text: string, words: string): number {
  for (let at = text.indexOf(words); words && at >= 0; at = text.indexOf(words, at + 1)) {
    if (!/[\p{L}\p{N}]$/u.test(text.slice(0, at)) && !/^[\p{L}\p{N}]|^[.,]\d/u.test(text.slice(at + words.length))) return at;
  }
  return -1;
}

/** Whether two pieces of text stand apart on the page (a name and its date at the row's end), not in one run of words. */
function apart(a: Text, b: Text): boolean {
  const range = document.createRange();
  range.setStart(a, 0);
  range.setEnd(b, 0);
  for (const from of [a, b]) for (let el = from.parentElement; el && el !== range.commonAncestorContainer; el = el.parentElement) if (getComputedStyle(el).display !== 'inline') return true;
  return false;
}

/** The text pieces under a block, as one string with where each starts; pieces that stand apart are a line each. */
function textOf(block: Element): { text: string; parts: { node: Text; at: number }[] } {
  const parts: { node: Text; at: number }[] = [];
  let text = '';
  const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const last = parts.at(-1);
    if (last && apart(last.node, n)) text += '\n';
    parts.push({ node: n, at: text.length });
    text += n.data;
  }
  return { text, parts };
}

/** Words found: in the page's text, or typed in a field (a slide's title and bullets are fields). */
export type Found = { range: Range } | { field: HTMLTextAreaElement | HTMLInputElement; at: number; words: string };

/**
 * `words` where they stand in `root`, in the block that reads most like `line`; null when they are not on screen.
 * What sits in `[data-once]` (the offer itself) is left out.
 */
export function findOnScreen(root: Element, words: string, line: string): Found | null {
  if (!words) return null;
  let best: { score: number; tall: number; found: Found } | null = null;
  // Closest to the line, then the shorter text (a row and the list round it both hold the words), then the larger on
  // screen (a slide and its small picture in the list).
  const take = (el: Element, text: string, found: () => Found) => {
    const score = sharedWith(text, line) + 1 / (1 + text.length);
    const tall = el.getBoundingClientRect().height;
    if (!best || score > best.score || (score === best.score && tall > best.tall)) best = { score, tall, found: found() };
  };
  const seen = new Set<Element>();
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const block = n.parentElement?.closest(BLOCK);
    if (!block || seen.has(block) || block.closest('[data-once], [hidden], [aria-hidden="true"], textarea')) continue;
    seen.add(block);
    const { text, parts } = textOf(block);
    if (text.length > 4000) continue;
    const at = wholeAt(text, words);
    if (at < 0 || !block.getClientRects().length) continue;
    const point = (offset: number, end: boolean) => { const p = parts.findLast((x) => (end ? x.at < offset : x.at <= offset)) ?? parts[0]!; return [p.node, offset - p.at] as const; };
    take(block, text, () => {
      const range = document.createRange();
      range.setStart(...point(at, false));
      range.setEnd(...point(at + words.length, true));
      return { range };
    });
  }
  for (const field of root.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea, input:not([type]), input[type="text"]')) {
    const at = wholeAt(field.value, words);
    if (at < 0 || field.closest('[data-once], [hidden]') || !field.getClientRects().length) continue;
    const text = field.value.slice(field.value.lastIndexOf('\n', at - 1) + 1).split('\n')[0]!;
    take(field, text, () => ({ field, at, words }));
  }
  return (best as { found: Found } | null)?.found ?? null;
}

const COPIED = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontFeatureSettings', 'fontVariationSettings', 'lineHeight', 'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform', 'textAlign', 'padding', 'borderWidth', 'borderStyle', 'boxSizing', 'direction', 'tabSize'] as const;

/** Where found words are drawn, a box for each line they run over. A field's are measured on a copy of it. */
export function boxesOf(found: Found): DOMRect[] {
  if ('range' in found) return [...found.range.getClientRects()].filter((r) => r.width > 0);
  const { field, at, words } = found;
  const frame = field.getBoundingClientRect(), style = getComputedStyle(field), copy = document.createElement('div');
  for (const key of COPIED) copy.style[key] = style[key];
  // Drawn at its own size: a page shown smaller than it is (a slide) is scaled after.
  const scale = field.offsetWidth ? frame.width / field.offsetWidth : 1;
  Object.assign(copy.style, { position: 'fixed', left: '0', top: '0', width: `${field.offsetWidth}px`, visibility: 'hidden', pointerEvents: 'none', borderColor: 'transparent', whiteSpace: field instanceof HTMLInputElement ? 'pre' : 'pre-wrap', overflowWrap: 'break-word' });
  copy.setAttribute('aria-hidden', 'true');
  const mark = document.createElement('span');
  mark.textContent = words;
  copy.append(field.value.slice(0, at), mark, field.value.slice(at + words.length));
  document.body.append(copy);
  const from = copy.getBoundingClientRect();
  const boxes = [...mark.getClientRects()].map((r) => new DOMRect(frame.left + (r.left - from.left - field.scrollLeft) * scale, frame.top + (r.top - from.top - field.scrollTop) * scale, r.width * scale, r.height * scale));
  copy.remove();
  return boxes;
}

/** Paints a range under a highlight name (`::highlight(name)` in CSS), or takes the paint away with null. */
export function paint(name: string, range: Range | readonly Range[] | null): void {
  const marks = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
  const Mark = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (!marks || !Mark) return;
  const ranges = range instanceof Range ? [range] : range ?? [];
  if (ranges.length > 0) marks.set(name, new Mark(...ranges)); else marks.delete(name);
}

/** Where the words painted under a name are on screen. */
export function marked(name: string): DOMRect[] {
  const ranges = (CSS as unknown as { highlights?: Map<string, Iterable<Range>> }).highlights?.get(name);
  return ranges ? [...ranges].flatMap((r) => [...r.getClientRects()]) : [];
}
