/**
 * Work windows (docs/design/work-tabs.md): a work tab taken out into a Mobius window of its own. The shell says, before
 * the page runs, which window this is and what it opened with (`__MOBIUS_WORK_WINDOW__`). The main window says nothing.
 */
export interface WorkWindow {
  /** The window's own name, `work-<n>`, never used twice while Mobius runs. */
  id: string;
  /** The tab it was opened for: its app, the thing in it (a work tab's `ref`) and its label. */
  open: { app: string; ref?: string; label?: string; /** It holds this one document and nothing else. */ alone?: boolean } | null;
}

/** The apps whose documents open alone in a window of their own; the others' tabs take the whole interface with them. */
export const ALONE_APPS: ReadonlySet<string> = new Set(['docs', 'notes']);

/** This window, when it is a work window; null in the main window (and in a browser, where there is only one). */
export function workWindow(): WorkWindow | null {
  const given = (globalThis as { __MOBIUS_WORK_WINDOW__?: unknown }).__MOBIUS_WORK_WINDOW__;
  if (!given || typeof given !== 'object') return null;
  const { id, open } = given as { id?: unknown; open?: unknown };
  if (typeof id !== 'string' || !id) return null;
  const o = open && typeof open === 'object' ? (open as Record<string, unknown>) : null;
  return {
    id,
    open: o && typeof o.app === 'string' ? { app: o.app, ...(typeof o.ref === 'string' ? { ref: o.ref } : {}), ...(typeof o.label === 'string' ? { label: o.label } : {}), ...(o.alone === true ? { alone: true } : {}) } : null,
  };
}
