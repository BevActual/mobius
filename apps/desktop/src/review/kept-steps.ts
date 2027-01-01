/**
 * Undo and redo kept per document for as long as Mobius is open, so a work tab brings a deck or a sheet back with its
 * history (docs/design/work-tabs.md), as Docs and Notes keep theirs (`KeptStates` in editor-load.ts). The steps are
 * kept by the document's key; `left` notes how the document was when it was left (its text, or a version), and
 * `arrived` drops the steps when it comes back changed meanwhile (by Mobius, a sync, another app, another window), since
 * they would undo onto something else, unless `carry` can bring them over that change (steps kept as whole texts: the
 * same change is made to each, live-text.ts `carried`). At most `most` documents are kept, the oldest left going first.
 */
export class KeptSteps<S> {
  private readonly steps = new Map<string, S>();
  private readonly seen = new Map<string, string>();
  private static readonly all = new Set<KeptSteps<unknown>>();
  constructor(private readonly most = 24, private readonly carry?: (steps: S, was: string, now: string) => S | null) { KeptSteps.all.add(this as KeptSteps<unknown>); }

  /** A document got another name or place: its steps are found by the new one. `moved` gives the key a key becomes. */
  static moved(moved: (key: string) => string): void {
    for (const kept of KeptSteps.all) for (const held of [kept.steps, kept.seen] as Map<string, unknown>[]) {
      for (const [key, value] of [...held]) {
        const now = moved(key);
        if (now !== key) { held.delete(key); held.set(now, value); }
      }
    }
  }

  /** The steps for `key`, made when there are none. */
  get(key: string, make: () => S): S {
    let s = this.steps.get(key);
    if (s === undefined) {
      s = make();
      this.steps.set(key, s);
      while (this.steps.size > this.most) { const first = this.steps.keys().next().value as string; this.steps.delete(first); this.seen.delete(first); }
    }
    return s;
  }

  /** The document is left as `stamp`. */
  left(key: string, stamp: string): void {
    if (this.steps.has(key)) this.seen.set(key, stamp);
  }

  /** Its own app wrote the document as `stamp` (a write that lands after the document was left is not a change from
   * elsewhere). */
  wrote(key: string, stamp: string): void {
    if (this.seen.has(key)) this.seen.set(key, stamp);
  }

  /** The document is shown again as `stamp`: its steps go if it changed since it was left. */
  arrived(key: string, stamp: string): void {
    const was = this.seen.get(key);
    this.seen.delete(key);
    if (was === undefined || was === stamp) return;
    const steps = this.steps.get(key);
    const carried = steps !== undefined && this.carry ? this.carry(steps, was, stamp) : null;
    if (carried) this.steps.set(key, carried);
    else this.steps.delete(key);
  }
}
