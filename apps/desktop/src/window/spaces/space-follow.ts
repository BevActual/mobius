import type { ProjectItem } from '@mobius/shared';
import { type Move, refAfter } from '../../things';

/** A page an app lists now: where it is and what it is called. */
export interface PageNow { path: string; title: string }
/** An item a space holds, to be written again with its new place and name. */
export interface ItemFollow { id: string; ref: string; label: string }

/** The things a space holds that are somewhere else after `moves`, whichever app they are from (docs/design/spaces.md). */
export function moved(items: readonly ProjectItem[], moves: readonly Move[]): ItemFollow[] {
  return items.flatMap((item) => { const ref = refAfter(item.ref, moves); return ref === item.ref ? [] : [{ id: item.id, ref, label: item.label }]; });
}

/**
 * The things a space holds from one app take their documents' titles. Only items that change are given. A document the
 * app does not list (deleted, or not read yet) is left as it is.
 */
export function followed(items: readonly ProjectItem[], app: string, pages: readonly PageNow[]): ItemFollow[] {
  const out: ItemFollow[] = [];
  for (const item of items) {
    if (item.app !== app) continue;
    let ref: { path?: unknown; title?: unknown; [k: string]: unknown };
    try { ref = JSON.parse(item.ref) as typeof ref; } catch { continue; }
    const title = pages.find((p) => p.path === ref.path)?.title.trim();
    if (!title || (title === item.label && (ref.title === undefined || ref.title === title))) continue;
    out.push({ id: item.id, ref: JSON.stringify({ ...ref, ...(ref.title !== undefined ? { title } : {}) }), label: title });
  }
  return out;
}
