/**
 * The check before printing (docs/design/publish.md, part 3): what would print wrong. Words that don't fit, picture
 * frames with no picture or one too coarse for its size, text past the margins, and things at the page's edge that
 * stop short of the bleed (a thin white line when the paper is cut).
 */
import type { Flowed } from './publish-flow';
import { textArea, type PubItem, type Publication } from './publish-format';

export type IssueKind = 'overset' | 'no-picture' | 'missing-picture' | 'coarse-picture' | 'past-margin' | 'short-of-bleed';
export interface Issue { kind: IssueKind; id: string; page: number; master?: string; text: string }

/** Below this many dots an inch at its printed size a picture looks soft. */
export const MIN_DPI = 150;

/** A picture's dots an inch at its frame's size: covering the frame (`fill`) or shown whole (`fit`). */
export function pictureDpi(it: PubItem, natural: { w: number; h: number }): number {
  const wIn = Math.abs(it.w) / 25.4;
  const hIn = Math.abs(it.h) / 25.4;
  if (wIn <= 0 || hIn <= 0 || natural.w <= 0 || natural.h <= 0) return 0;
  const across = natural.w / wIn;
  const down = natural.h / hIn;
  return Math.round(it.fit === 'fit' ? Math.max(across, down) : Math.min(across, down));
}

const where = (page: number, master?: string) => (master ? `master ${master}` : `page ${page + 1}`);
const NEAR = 0.2;

/**
 * Every issue, page by page. `pictures` holds each picture's size in pixels by its `src`, or null when it could not
 * be read; a picture not in the map yet is not judged.
 */
export function checkPublication(pub: Publication, flowed: ReadonlyMap<string, Flowed>, pictures: ReadonlyMap<string, { w: number; h: number } | null>): Issue[] {
  const out: Issue[] = [];
  const told = new Set<string>();
  const { w: pw, h: ph, bleed } = pub.page;
  const places: { items: PubItem[]; page: number; master?: string }[] = [
    ...pub.pages.map((pg, page) => ({ items: pg.items, page })),
    ...pub.masters.map((m) => ({ items: m.items, page: -1, master: m.id })),
  ];
  for (const { items, page, master } of places) {
    const area = textArea(pub.page, Math.max(0, page));
    for (const it of items) {
      const at = where(page, master);
      if (it.kind === 'text' && it.story && !told.has(it.story)) {
        const f = flowed.get(it.story);
        // Told once, at the story's last frame, where the words stop.
        if (f?.overset && [...f.html.keys()].pop() === it.id) {
          told.add(it.story);
          out.push({ kind: 'overset', id: it.id, page, master, text: `${f.left === 1 ? '1 word doesn’t' : `${f.left} words don’t`} fit in the text on ${at}.` });
        }
      }
      if (it.kind === 'picture') {
        if (!it.src) out.push({ kind: 'no-picture', id: it.id, page, master, text: `A picture frame on ${at} has no picture.` });
        else if (pictures.has(it.src)) {
          const size = pictures.get(it.src);
          if (!size) out.push({ kind: 'missing-picture', id: it.id, page, master, text: `The picture on ${at} can’t be found.` });
          else {
            const dpi = pictureDpi(it, size);
            if (dpi < MIN_DPI) out.push({ kind: 'coarse-picture', id: it.id, page, master, text: `The picture on ${at} prints at ${dpi} dots an inch; ${MIN_DPI} or more looks sharp. Use a bigger picture or a smaller frame.` });
          }
        }
      }
      const x1 = Math.min(it.x, it.x + it.w);
      const x2 = Math.max(it.x, it.x + it.w);
      const y1 = Math.min(it.y, it.y + it.h);
      const y2 = Math.max(it.y, it.y + it.h);
      if (it.kind === 'text' && (x1 < area.x - NEAR || y1 < area.y - NEAR || x2 > area.x + area.w + NEAR || y2 > area.y + area.h + NEAR)) {
        out.push({ kind: 'past-margin', id: it.id, page, master, text: `Text on ${at} goes past the margins, where a printer may cut it.` });
      }
      if (it.kind !== 'text' && it.kind !== 'number' && bleed > 0) {
        // Touching or crossing an edge but not reaching the bleed beyond it.
        const left = x1 <= NEAR && x1 > -bleed + NEAR;
        const top = y1 <= NEAR && y1 > -bleed + NEAR;
        const right = x2 >= pw - NEAR && x2 < pw + bleed - NEAR;
        const bottom = y2 >= ph - NEAR && y2 < ph + bleed - NEAR;
        if (left || top || right || bottom) out.push({ kind: 'short-of-bleed', id: it.id, page, master, text: `Something on ${at} meets the edge of the page but not the bleed: take it ${bleed} mm past the edge so no white shows when the paper is cut.` });
      }
    }
  }
  return out;
}
