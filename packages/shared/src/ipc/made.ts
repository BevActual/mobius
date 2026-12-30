/** One row of a card: its words, what matters about it, what it opens (a workspace path, `mail/<id>`,
 * `calendar/<day>/<id>`, `tasks/<list>/<words>`), and its tick when it is something to tick off. */
export interface MadeRow { text: string; note?: string; open?: string; done?: boolean }
/** A button: pressing it says its label to Mobius, or opens something. */
export interface MadeButton { label: string; open?: string }
/** A card Mobius made for the person, as it filled it in (docs/design/made-for-you.md). The window draws it. */
export interface MadeCard {
  title: string;
  rows?: MadeRow[];
  /** A live part from an app: `<app>/<id>` from its card (`shows` in packages/shared/apps/), and what it is of. */
  shows?: { from: string; of: string };
  /** The day it counts down to (YYYY-MM-DD). */
  until?: string;
  note?: string;
  buttons?: MadeButton[];
}
/** A card waiting in the Desk's spot: for a space, or for the Desk itself (`space` empty). */
export interface MadeSpot { space: string; conversation: string; at: number; card: MadeCard }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface MadeBridge {
  made?: {
    list(): Promise<MadeSpot[]>;
    /** Takes the card made `at` out of its spot; one made since stays. */
    drop(space: string, at: number): Promise<{ ok: boolean }>;
    /** Puts back a card just taken out, when no other has come since. */
    restore(space: string, at: number, conversation: string, card: MadeCard): Promise<{ ok: boolean }>;
    /** Ticks a row that is no task, or takes the tick back. */
    tick(space: string, at: number, row: number, done: boolean): Promise<{ ok: boolean }>;
    onChanged(listener: (change: { space: string }) => void): () => void;
  };
}
