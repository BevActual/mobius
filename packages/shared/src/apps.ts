import circuits from '../apps/circuits.json' with { type: 'json' };
import tasks from '../apps/tasks.json' with { type: 'json' };

/**
 * An app's card (docs/design/app-cards.md): what it is, what it keeps in the workspace, and what Mobius may read and
 * change in it. The engine reads the same files (crates/mobius-apps) and alone decides from them; the window shows it.
 */
export interface AppCard {
  id: string;
  name: string;
  group: string;
  /** Other words it is found by. */
  also?: string;
  things: AppThing[];
  mobius?: {
    read: { can: string; in?: string }[];
    change: { can: string; in?: string }[];
    guideNone?: string;
    tools: { own: string[]; with: string[] };
    checks?: { tool: string; after: string[]; in: string; runs: string }[];
    checksNone?: string;
  };
  mobiusNone?: string;
}

/** Something an app keeps, in a workspace folder of its own. */
export interface AppThing {
  kind: string;
  /** What a changed one is called where changes are listed ("Circuit"). */
  label: string;
  one: string;
  many: string;
  folder: string;
  ends: string[];
  /** Kept as <folder>/<notebook>/<page>, and opened by that path. */
  page: boolean;
  calls: string;
  tells: string;
  sync: boolean;
}

/** Every card there is. An app without one yet is still in the lists kept by hand. */
export const APP_CARDS: readonly AppCard[] = [circuits, tasks];
