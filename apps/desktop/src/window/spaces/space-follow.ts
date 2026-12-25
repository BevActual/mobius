import type { ProjectItem } from '@mobius/shared';

/** A page an app lists now: where it is and what it is called. */
export interface PageNow { path: string; title: string }
/** A page, or a whole folder of pages, moved by the person: `from` and `to` are paths, or folder names. */
export interface PageMoved { from: string; to: string }
/** An item a space holds, to be written again with its new place and name. */
export interface ItemFollow { id: string; ref: string; label: string }

/** Where a path is after a move: the page itself moved, or the folder it is in. */
function movedTo(path: string, moves: readonly PageMoved[]): string {
  let now = path;
  for (const m of moves) {
    if (now === m.from) now = m.to;
    else if (now.startsWith(`${m.from}/`)) now = `${m.to}/${now.slice(m.from.length + 1)}`;
  }
  return now;
}

/**
 * The things a space holds from one app follow that app's documents (docs/design/spaces.md): one moved, or its folder
 * renamed, is held at its new place; one whose title changed is listed under it. Only items that change are given. A
 * document the app does not list (deleted, or not read yet) is left as it is.
 */
export function followed(items: readonly ProjectItem[], app: string, pages: readonly PageNow[], moves: readonly PageMoved[] = []): ItemFollow[] {
  const out: ItemFollow[] = [];
  for (const item of items) {
    if (item.app !== app) continue;
    let ref: { path?: unknown; title?: unknown; [k: string]: unknown };
    try { ref = JSON.parse(item.ref) as typeof ref; } catch { continue; }
    if (typeof ref.path !== 'string') continue;
    const path = movedTo(ref.path, moves);
    const page = pages.find((p) => p.path === path);
    if (!page && path === ref.path) continue;
    const title = page?.title.trim() || item.label;
    if (path === ref.path && title === item.label && (ref.title === undefined || ref.title === title)) continue;
    out.push({ id: item.id, ref: JSON.stringify({ ...ref, path, ...(ref.title !== undefined ? { title } : {}) }), label: title });
  }
  return out;
}
