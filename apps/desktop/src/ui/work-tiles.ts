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

/** The tab an app's icon goes to: the one showing, else the one of its tabs shown last, else its first. */
export function tileGoes(tile: WorkTile, active: string, last: string | undefined): WorkTab {
  return tile.tabs.find((t) => t.id === active) ?? tile.tabs.find((t) => t.id === last) ?? tile.tabs[0]!;
}

/** What an app's icon is called: its one tab's name, or how many are open. */
export function tileName(tile: WorkTile): string {
  const one = tile.tabs.length === 1 ? tile.tabs[0]! : null;
  const mark = tile.tabs.some((t) => t.mark === 'waiting') ? ', changes from Mobius wait here' : tile.tabs.some((t) => t.mark === 'working') ? ', Mobius is working here' : '';
  return `${one ? (one.label === tile.app ? tile.app : `${tile.app}: ${one.label}`) : `${tile.app}, ${tile.tabs.length} open`}${mark}`;
}
