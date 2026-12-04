import type { Menu } from './menus';

/**
 * The "?" sheet: every shortcut the open app has, at a glance. It is read from the same menus the title row shows (the
 * app's own commands included), so it can never list a key the menus don't, plus the keys Mobius keeps in every app.
 */
export interface SheetRow { label: string; keys: string }
export interface SheetGroup { title: string; rows: SheetRow[] }

/** A menu's label as a line in the sheet: no trailing "…", which only means a menu item asks something first. */
const plain = (label: string) => label.replace(/…$/, '').trim();

export function shortcutSheet(
  menus: readonly Menu[],
  describe: (keys: string) => string,
  fixed: ReadonlyArray<{ binding: string; label: string }>,
): SheetGroup[] {
  const seen = new Set<string>();
  const groups: SheetGroup[] = [];
  const general: SheetRow[] = [{ label: 'Show these shortcuts', keys: '?' }];
  for (const key of fixed) {
    const keys = describe(key.binding);
    if (keys) general.push({ label: key.label, keys });
  }
  for (const row of general) seen.add(row.keys);
  groups.push({ title: 'Everywhere', rows: general });
  for (const menu of menus) {
    const rows: SheetRow[] = [];
    for (const item of menu.items) {
      if (item.kind !== 'item' || !item.keys) continue;
      const keys = describe(item.keys);
      // One line per key: the first menu that names it wins (the app's own menu comes before Window and Help).
      if (!keys || seen.has(keys)) continue;
      seen.add(keys);
      rows.push({ label: plain(item.label), keys });
    }
    if (rows.length > 0) groups.push({ title: menu.label, rows });
  }
  return groups;
}

/** Whether a key press asks for the sheet: "?" with nothing else held, and not while typing. */
export function asksForSheet(event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }, typing: boolean): boolean {
  return !typing && event.key === '?' && !event.ctrlKey && !event.metaKey && !event.altKey;
}
