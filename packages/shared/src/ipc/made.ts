/** One row of a card: its words, what matters about it, what it opens (a workspace path, `mail/<id>`,
 * `calendar/<day>/<id>`, `tasks/<list>/<words>`), and its tick when it is something to tick off. */
export interface MadeRow { text: string; note?: string; open?: string; done?: boolean }
/** A button: pressing it says its label to Mobius, or opens something. */
export interface MadeButton { label: string; open?: string }
/** One of two to four to pick from; `price` is for one of what the card's `count` counts, and `once` comes on top. */
export interface MadeChoice { name: string; price?: number; once?: number; note?: string; open?: string }
/** How many the prices are for, which the person slides. */
export interface MadeCount { unit: string; start: number; to?: number }
/** A workbook's column as bars to try numbers in: `sheet` is `sheets/<workbook>/<sheet>`, the rest headings (`limit` a number, a cell or the words beside it). */
export interface MadeWhatIf { sheet: string; values: string; change?: string; limit?: string }
/** Where a value stands: which source, and the words around it there. */
export interface ComparedStands { n: number; words: string }
/** One value found for a fact; `base` is its amount in its kind's base unit, `check` a price only one reading of a page stands behind. */
export interface ComparedFound { value: string; from: ComparedStands[]; base?: number; kind?: string; check?: boolean }
export interface ComparedThing { name: string; /** For each fact, what was found: more than one where pages disagree. */ cells: ComparedFound[][] }
/** A page read, and why nothing came from it when nothing did. */
export interface ComparedSource { n: number; url: string; title: string; why?: string }
/** What the person has to stay within, slid on the card: `value` in `unit`, one of which is `per` of the base unit. */
export interface ComparedLimit { label: string; fact: number; value: number; per: number; unit: string; kind: string; most: boolean; /** What they said first, once it is kept slid to another. */ was?: number }
/** Things from the web side by side, as the engine found them on the pages (assistant/compared.rs). */
export interface ComparedTable {
  title: string;
  facts: string[];
  things: ComparedThing[];
  sources: ComparedSource[];
  limit?: ComparedLimit;
  /** When the pages were read. */
  at: number;
  /** How many are still being read. */
  reading?: number;
  /** What it was made from, to read the pages again. */
  asked: unknown;
}
/** A card Mobius made for the person, as it filled it in (docs/design/made-for-you.md). The window draws it. */
export interface MadeCard {
  title: string;
  rows?: MadeRow[];
  choices?: MadeChoice[];
  count?: MadeCount;
  /** The currency's sign, $ when it isn't said. */
  money?: string;
  what_if?: MadeWhatIf;
  /** Things compared across web pages; made by the engine and not by the model. */
  compared?: ComparedTable;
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
    /** Where the things at these addresses are now: the same, where they were moved to, or null for a file that is gone. */
    places?(places: readonly string[]): Promise<(string | null)[]>;
    /** The comparison a thread's `web.table` call made, as far as it is; null when there is none. */
    compared?(conversation: string, call: unknown): Promise<ComparedTable | null>;
    /** Reads its pages again. With no conversation it is a kept one, which the window saves itself. */
    readAgain?(conversation: string, call: unknown): Promise<{ ok: boolean; table?: ComparedTable; error?: string }>;
    onCompared?(listener: (change: { conversation: string }) => void): () => void;
    onChanged(listener: (change: { space: string }) => void): () => void;
  };
}
