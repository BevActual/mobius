import type { WorkTab } from './AppFrame';

/** Open work as one icon for each app: which tabs stand behind each, in the order the apps first appear. */
export interface WorkTile { app: string; tabs: WorkTab[] }

export function tilesOf(tabs: readonly WorkTab[]): WorkTile[] {
  const tiles = new Map<string, WorkTile>();
  for (const t of tabs) {
    const app = t.app ?? t.label;
    const tile = tiles.get(app);
    if (tile) tile.tabs.push(t); else tiles.set(app, { app, tabs: [t] });
  }
  return [...tiles.values()];
}

/** The tab an app's icon goes to: the one showing, else the one of its tabs shown last, else its first; one in a window of its own only when there is no other. */
export function tileGoes(tile: WorkTile, active: string, last: string | undefined): WorkTab {
  return tile.tabs.find((t) => t.id === active) ?? tile.tabs.find((t) => t.id === last && !t.away) ?? tile.tabs.find((t) => !t.away) ?? tile.tabs[0]!;
}

/** What an app's icon is called: its one tab's name, or how many are open. */
export function tileName(tile: WorkTile): string {
  const one = tile.tabs.length === 1 ? tile.tabs[0]! : null;
  const away = tile.tabs.every((t) => t.away) ? (one ? ', in its own window' : ', in their own windows') : '';
  const mark = tile.tabs.some((t) => t.mark === 'waiting') ? ', changes from Mobius wait here' : tile.tabs.some((t) => t.mark === 'working') ? ', Mobius is working here' : '';
  return `${one ? (one.label === tile.app ? tile.app : `${tile.app}: ${one.label}`) : `${tile.app}, ${tile.tabs.length} open`}${away}${mark}`;
}

/**
 * An app's icon put at another place among the icons: the moves, tab by tab, that bring all of its tabs there. The icons
 * stand in the order the apps first appear, so its tabs go together before the app that is to follow, or to the end.
 */
export function tileMoves(tabs: readonly WorkTab[], tiles: readonly WorkTile[], app: string, to: number): { id: string; to: number }[] {
  const from = tiles.findIndex((t) => t.app === app);
  const at = Math.max(0, Math.min(tiles.length - 1, to));
  if (from < 0 || from === at) return [];
  const before = tiles.filter((t) => t.app !== app)[at]?.tabs[0]?.id;
  let order = tabs.map((t) => t.id);
  return tiles[from]!.tabs.map(({ id }) => {
    order = order.filter((x) => x !== id);
    const place = before === undefined ? order.length : order.indexOf(before);
    order.splice(place, 0, id);
    return { id, to: place };
  });
}

/**
 * The icons that fit on one row, and the rest, which the count at its end lists. With too many for the row the count
 * takes one place, and the app showing is always among the icons: it takes the last place when it would not fit.
 */
export function tilesInRow(tiles: readonly WorkTile[], places: number, active: string): { shown: WorkTile[]; rest: WorkTile[] } {
  if (tiles.length <= places) return { shown: [...tiles], rest: [] };
  const room = Math.max(1, places - 1);
  const shown = tiles.slice(0, room);
  const now = tiles.find((t) => t.tabs.some((x) => x.id === active));
  if (now && !shown.includes(now)) shown[room - 1] = now;
  return { shown, rest: tiles.filter((t) => !shown.includes(t)) };
}
