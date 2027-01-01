import { Marked } from 'marked';

/**
 * Text that flows through a story's frames (docs/design/publish.md). The story's Markdown is made into blocks; each
 * frame takes blocks while they fit, measured in a hidden box the frame's size; a paragraph that does not fit is split
 * at the last word that does, and a list at the last item. What is left when the frames run out is overset.
 */

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// HTML written in a story is shown as words, never run: the story is the person's (or Mobius's) Markdown.
const md = new Marked({ gfm: true, breaks: false, renderer: { html: ({ text }) => escapeHtml(text) } });

/** The story as HTML blocks, one string each. Pictures are left out (they are frames of their own). */
export function storyBlocks(markdown: string): string[] {
  const html = md.parse(markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, ''), { async: false }) as string;
  const box = document.createElement('div');
  box.innerHTML = html;
  box.querySelectorAll('img, script, iframe, object, embed, style').forEach((el) => el.remove());
  box.querySelectorAll('a').forEach((a) => { a.removeAttribute('href'); });
  return [...box.children].map((el) => el.outerHTML);
}

export interface FrameBox { id: string; w: number; h: number; columns?: number; gutter?: number }
export interface Flowed { html: Map<string, string>; overset: boolean; left: number }

const WORD = /\S+\s*/g;

/** The node with only its first `keep` words (true), or with those words taken out (false). */
function cutWords(node: Element, keep: number, head: boolean): Element {
  const copy = node.cloneNode(true) as Element;
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n as Text);
  let seen = 0;
  for (const t of texts) {
    const words = t.data.match(WORD) ?? [];
    const lead = /^\s*/.exec(t.data)?.[0] ?? '';
    if (head) {
      if (seen >= keep) t.data = '';
      else if (seen + words.length > keep) t.data = lead + words.slice(0, keep - seen).join('').trimEnd();
    } else {
      if (seen + words.length <= keep) t.data = '';
      else if (seen < keep) t.data = words.slice(keep - seen).join('');
    }
    seen += words.length;
  }
  return copy;
}

const wordCount = (el: Element) => (el.textContent ?? '').match(WORD)?.length ?? 0;

/** The measuring box: off screen, the size of a frame, styled as the page's story text. */
function measurer(vars?: Record<string, string>): HTMLDivElement {
  const box = document.createElement('div');
  for (const [k, v] of Object.entries(vars ?? {})) box.style.setProperty(k, v);
  box.className = 'pub-story pub-measure';
  box.setAttribute('aria-hidden', 'true');
  Object.assign(box.style, { position: 'fixed', left: '-10000px', top: '0', visibility: 'hidden', overflow: 'hidden', columnFill: 'auto' });
  document.body.appendChild(box);
  return box;
}

const overflows = (box: HTMLElement) => box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1;

/** Lay `blocks` through `frames` (sizes in CSS pixels), in the publication's text styles (`styleVars`). */
export function flowStory(blocks: readonly string[], frames: readonly FrameBox[], vars?: Record<string, string>): Flowed {
  const html = new Map<string, string>();
  if (!frames.length) return { html, overset: blocks.length > 0, left: blocks.length };
  const box = measurer(vars);
  const tmp = document.createElement('div');
  let queue: Element[] = blocks.map((b) => { tmp.innerHTML = b; return tmp.firstElementChild!; }).filter(Boolean);
  try {
    for (const f of frames) {
      Object.assign(box.style, { width: `${f.w}px`, height: `${f.h}px`, columnCount: String(f.columns ?? 1), columnGap: `${f.gutter ?? 0}px` });
      box.innerHTML = '';
      while (queue.length) {
        const next = queue[0]!;
        box.appendChild(next.cloneNode(true));
        if (!overflows(box)) { queue.shift(); continue; }
        box.lastChild!.remove();
        const tag = next.tagName;
        if (tag === 'UL' || tag === 'OL') {
          // A list: as many items as fit here, the rest go on (a numbered list carries its count on).
          const items = [...next.children];
          const part = next.cloneNode(false) as Element;
          box.appendChild(part);
          let used = 0;
          for (const li of items) {
            part.appendChild(li.cloneNode(true));
            if (overflows(box)) { part.lastChild!.remove(); break; }
            used += 1;
          }
          if (!used) part.remove();
          if (used) {
            const rest = next.cloneNode(false) as Element;
            items.slice(used).forEach((li) => rest.appendChild(li.cloneNode(true)));
            if (tag === 'OL') rest.setAttribute('start', String(Number(next.getAttribute('start') ?? '1') + used));
            queue[0] = rest;
          }
        } else if (tag === 'P' || tag === 'BLOCKQUOTE') {
          // A paragraph: as many words as fit, found by halving.
          const total = wordCount(next);
          let lo = 0;
          let hi = total;
          while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            box.appendChild(cutWords(next, mid, true));
            const fits = !overflows(box);
            box.lastChild!.remove();
            if (fits) lo = mid; else hi = mid - 1;
          }
          if (lo > 0 && lo < total) {
            box.appendChild(cutWords(next, lo, true));
            const rest = cutWords(next, lo, false);
            rest.classList.add('pub-cont');
            queue[0] = rest;
          }
        }
        break;
      }
      html.set(f.id, box.innerHTML);
    }
  } finally {
    box.remove();
  }
  return { html, overset: queue.length > 0, left: queue.reduce((n, el) => n + wordCount(el), 0) };
}
