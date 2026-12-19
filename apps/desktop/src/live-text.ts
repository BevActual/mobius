import type { LiveApi, LiveSteps } from './live-document';
import { ALIVE_MS } from './live-document';

/**
 * The live copy of an open file that is not a ProseMirror document (docs/design/live-documents.md): a deck, a board, a
 * design and the other apps that keep their file as one text (Markdown or JSON). The host keeps it as it keeps a
 * document (live_docs.rs): a base, here the text, and the steps since, here text replacements. Each window keeps what
 * the host has confirmed and its own steps not yet confirmed; steps from elsewhere are applied to the confirmed text and
 * its own are moved past them, so every window ends on the same text in the host's order.
 *
 * Two people (or windows) changing the very same spot at once is rare here: the text is one person's, open twice. When
 * it happens and the result is not a file the app can read (`accept`), this window's unconfirmed change gives way.
 */

/** Replace `from`..`to` of the text with `insert`. */
export interface TextStep { from: number; to: number; insert: string }

/** The one replacement that makes `b` from `a` (null when they are the same): what differs between their common start
 *  and common end. */
export function textStep(a: string, b: string): TextStep | null {
  if (a === b) return null;
  let start = 0;
  const most = Math.min(a.length, b.length);
  while (start < most && a.charCodeAt(start) === b.charCodeAt(start)) start++;
  let end = 0;
  while (end < most - start && a.charCodeAt(a.length - 1 - end) === b.charCodeAt(b.length - 1 - end)) end++;
  return { from: start, to: a.length - end, insert: b.slice(start, b.length - end) };
}

export function applyText(text: string, s: TextStep): string {
  return text.slice(0, s.from) + s.insert + text.slice(s.to);
}

/** `s` moved past `over`, a step made at the same time on the same text and put first. Where both insert at one
 *  place, `over`'s insert comes first. What `over` replaced and `s` also replaced is not replaced twice. */
export function stepPast(s: TextStep, over: TextStep): TextStep {
  const grew = over.insert.length - (over.to - over.from);
  const end = over.from + over.insert.length;
  const map = (pos: number, side: 'from' | 'to'): number => {
    if (pos < over.from) return pos;
    if (pos > over.to) return pos + grew;
    if (pos === over.from && over.from === over.to) return end; // both insert here: over's first
    if (pos === over.from) return over.from;
    return side === 'from' ? end : over.from; // within what over replaced: its insert is kept
  };
  const from = map(s.from, 'from');
  const to = Math.max(from, map(s.to, 'to'));
  return { from, to, insert: s.insert };
}

/** A text kept from before `before` became `after` elsewhere (an undo step held as a whole text): the same change
 *  made to it, so taking it back later leaves what came from elsewhere in place. Null when it cannot be: the change
 *  elsewhere was made where this text differs (or, for JSON, the result would not be a file the app reads). A JSON
 *  file is carried by its values, not its characters: the kept text may be laid out otherwise (as read from the file)
 *  than the app writes it. */
export function carried(kept: string, before: string, after: string): string | null {
  if (kept === before) return after;
  if (before === after) return kept;
  if (/^\s*[[{]/.test(before)) {
    const [k, b, a] = [kept, before, after].map(parsed);
    if (k === undefined || b === undefined || a === undefined) return null;
    return JSON.stringify(merged(b, k, a), null, kept.includes('\n') ? 2 : undefined) + (kept.endsWith('\n') ? '\n' : '');
  }
  const theirs = textStep(before, after)!;
  let shift = 0;
  for (const h of lineHunks(before, kept)) {
    const touches = theirs.from < h.aTo && theirs.to > h.aFrom || (h.aFrom === h.aTo && theirs.from < h.aFrom && theirs.to > h.aFrom)
      || (theirs.from === theirs.to && theirs.from > h.aFrom && theirs.from < h.aTo);
    if (touches) return null;
    if (h.aTo <= theirs.from) shift += (h.bTo - h.bFrom) - (h.aTo - h.aFrom);
  }
  return applyText(kept, { from: theirs.from + shift, to: theirs.to + shift, insert: theirs.insert });
}

function parsed(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const sameValue = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
function ids(list: unknown[]): string[] | null {
  const out = list.map((v) => (isObject(v) && typeof v.id === 'string' ? v.id : null));
  return out.every((v) => v !== null) && new Set(out).size === out.length ? (out as string[]) : null;
}

/** `ours` with what changed from `base` to `theirs` made too. Where both changed one value, theirs is kept. Lists of
 *  things with ids (board items, design layers) are merged by id. */
function merged(base: unknown, ours: unknown, theirs: unknown): unknown {
  if (sameValue(base, theirs)) return ours;
  if (sameValue(base, ours) || sameValue(ours, theirs)) return theirs;
  if (isObject(base) && isObject(ours) && isObject(theirs)) {
    const out: Record<string, unknown> = {};
    for (const k of [...new Set([...Object.keys(ours), ...Object.keys(theirs)])]) {
      const v = merged(base[k], ours[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(base) && Array.isArray(ours) && Array.isArray(theirs)) {
    const [bi, oi, ti] = [ids(base), ids(ours), ids(theirs)];
    if (bi && oi && ti) {
      const byId = (list: unknown[], at: string[]) => new Map(at.map((id, n) => [id, list[n]]));
      const [b, t] = [byId(base, bi), byId(theirs, ti)];
      const out: unknown[] = [];
      const outIds: string[] = [];
      oi.forEach((id, n) => {
        if (b.has(id) && !t.has(id)) return; // taken away there
        out.push(t.has(id) ? merged(b.get(id), ours[n], t.get(id)) : ours[n]);
        outIds.push(id);
      });
      ti.forEach((id, n) => {
        if (b.has(id) || outIds.includes(id)) return; // not new there
        const after = n > 0 ? outIds.indexOf(ti[n - 1]!) : -1;
        out.splice(after + 1, 0, theirs[n]);
        outIds.splice(after + 1, 0, id);
      });
      return out;
    }
    if (base.length === ours.length && ours.length === theirs.length) return ours.map((v, n) => merged(base[n], v, theirs[n]));
  }
  return theirs;
}

/** Where `b` differs from `a`, line by line: each hunk is `a`'s characters aFrom..aTo standing for `b`'s bFrom..bTo. */
function lineHunks(a: string, b: string): Array<{ aFrom: number; aTo: number; bFrom: number; bTo: number }> {
  const lines = (t: string) => t.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const [x, y] = [lines(a), lines(b)];
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let end = 0;
  while (end < x.length - start && end < y.length - start && x[x.length - 1 - end] === y[y.length - 1 - end]) end++;
  const xs = x.slice(start, x.length - end);
  const ys = y.slice(start, y.length - end);
  // Matching lines in the middle (longest common run of lines), when small enough to work out; otherwise one hunk.
  const pairs: Array<[number, number]> = [];
  if (xs.length && ys.length && xs.length * ys.length <= 1_000_000) {
    const n = xs.length; const m = ys.length;
    const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) table[i]![j] = xs[i] === ys[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (xs[i] === ys[j]) { pairs.push([i, j]); i++; j++; } else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++; else j++;
    }
  }
  const offsets = (list: string[]) => { const o = [0]; for (const l of list) o.push(o[o.length - 1]! + l.length); return o; };
  const [ox, oy] = [offsets(x), offsets(y)];
  const hunks: Array<{ aFrom: number; aTo: number; bFrom: number; bTo: number }> = [];
  let [i, j] = [start, start];
  for (const [pi, pj] of [...pairs.map(([p, q]) => [p + start, q + start] as [number, number]), [x.length - end, y.length - end] as [number, number]]) {
    if (pi > i || pj > j) hunks.push({ aFrom: ox[i]!, aTo: ox[pi]!, bFrom: oy[j]!, bTo: oy[pj]! });
    [i, j] = [pi + 1, pj + 1];
  }
  return hunks;
}

// Texts shown because of a change from another window, by what they became: an undo history seeing its text change
// this way carries its steps (`carried`) instead of dropping them.
const FROM_ELSEWHERE = new Map<string, string>();
/** The text `now` was before another window changed it, if that is how it came. */
export function cameFrom(now: string): string | undefined {
  return FROM_ELSEWHERE.get(now);
}
function cameFromElsewhere(before: string, after: string): void {
  FROM_ELSEWHERE.delete(after);
  FROM_ELSEWHERE.set(after, before);
  while (FROM_ELSEWHERE.size > 8) FROM_ELSEWHERE.delete(FROM_ELSEWHERE.keys().next().value!);
}

/** The app's side: the text it shows, and a way to show another that came from elsewhere. */
export interface LiveTextApp {
  text(): string;
  show(text: string): void;
  /** Whether a text is one the app can read (a JSON file still parses). */
  accept?(text: string): boolean;
}

const COMPACT_EVERY = 200;
const open = new Set<LiveText>();
let beat: ReturnType<typeof setInterval> | null = null;
function heartbeat(api: LiveApi): void {
  if (beat) return;
  beat = setInterval(() => {
    if (!open.size) { clearInterval(beat!); beat = null; return; }
    void api.alive([...open].map((d) => d.client).filter((c): c is string => !!c)).catch(() => {});
  }, ALIVE_MS);
}

export class LiveText {
  client: string | null = null;
  /** Alone, a window owns its file; joining says whether it still does. */
  owner = true;
  private version = 0;
  /** The text as the host has it at `version`. */
  private confirmed = '';
  /** This window's steps not yet confirmed, on top of `confirmed`. */
  private pending: TextStep[] = [];
  /** What the app shows: `confirmed` with `pending` applied. */
  private local = '';
  private started = false;
  private stopped = false;
  private pushing = false;
  private sinceCompact = 0;
  private off: Array<() => void> = [];

  constructor(private readonly api: LiveApi, readonly path: string, private readonly app: LiveTextApp, private readonly onOwner: (owner: boolean) => void = () => {}) {}

  async start(): Promise<void> {
    this.off.push(this.api.onSteps((s) => { if (s.path === this.path) void this.received(s); }));
    this.off.push(this.api.onOwner((o) => { if (o.path === this.path) this.setOwner(o.owner === this.client); }));
    const joined = await this.api.join(this.path);
    if (this.stopped) { void this.api.leave(this.path, joined.client); return; }
    this.client = joined.client;
    open.add(this);
    heartbeat(this.api);
    // Said first, so a window that is not the owner does not save the copy it is about to show.
    this.setOwner(joined.owner);
    const mine = this.app.text();
    if (joined.base === null) {
      const seeded = await this.api.seed(this.path, joined.client, 0, mine);
      if (this.stopped) return;
      if (seeded.ok) this.begin(0, mine);
      else this.adopt(seeded.base, seeded.steps ?? [], seeded.version ?? 0);
    } else {
      this.adopt(joined.base, joined.steps, joined.version);
    }
    // Typed while joining: it goes on top of the copy now shown.
    const now = this.app.text();
    if (now !== mine) this.changed(now);
  }

  stop(): void {
    this.stopped = true;
    this.off.forEach((f) => f());
    this.off = [];
    open.delete(this);
    if (this.client) void this.api.leave(this.path, this.client).catch(() => {});
  }

  /** The app's text changed (typed, undone, read again from the file): the change goes to the other windows. */
  changed(text: string): void {
    if (!this.started || this.stopped) return;
    const step = textStep(this.local, text);
    if (!step) return;
    this.pending.push(step);
    this.local = text;
    void this.send();
  }

  private begin(version: number, text: string): void {
    this.version = version;
    this.confirmed = text;
    this.local = text;
    this.pending = [];
    this.started = true;
  }

  /** Starts from the host's copy: its base and the steps since. */
  private adopt(base: unknown, steps: unknown[], version: number): void {
    let text = typeof base === 'string' ? base : '';
    for (const s of steps) { const step = asStep(s); if (step) text = applyText(text, step); }
    this.begin(version + steps.length, text);
    const before = this.app.text();
    if (before !== text) { cameFromElsewhere(before, text); this.app.show(text); }
  }

  private setOwner(owner: boolean): void {
    if (owner === this.owner) return;
    this.owner = owner;
    this.onOwner(owner);
  }

  private async send(): Promise<void> {
    if (this.pushing || this.stopped || !this.client || !this.pending.length) return;
    this.pushing = true;
    const sent = this.pending.length;
    try {
      const done = await this.api.push(this.path, this.client, this.version, this.pending.slice(0, sent));
      if (!done.ok) await this.catchUp();
    } catch {
      // The host went away (the window is closing): nothing more to send.
    } finally {
      this.pushing = false;
    }
    if (this.pending.length && !this.stopped) void this.send();
  }

  private async received(s: LiveSteps): Promise<void> {
    if (!this.started) return;
    if (s.version > this.version) { await this.catchUp(); return; }
    const skip = this.version - s.version;
    if (skip >= s.steps.length) return;
    this.apply(s.steps.slice(skip), s.clients.slice(skip));
  }

  private apply(steps: unknown[], clients: string[]): void {
    let foreign = false;
    steps.forEach((raw, i) => {
      const step = asStep(raw);
      this.version++;
      if (!step) return;
      if (clients[i] === this.client && this.pending.length) {
        // One of this window's own, back confirmed.
        this.confirmed = applyText(this.confirmed, this.pending.shift()!);
        return;
      }
      foreign = true;
      this.confirmed = applyText(this.confirmed, step);
      this.pending = this.pending.map((p) => stepPast(p, step));
    });
    if (foreign) {
      let next = this.pending.reduce(applyText, this.confirmed);
      if (this.app.accept && !this.app.accept(next)) { this.pending = []; next = this.confirmed; }
      const before = this.local;
      this.local = next;
      if (next !== before) { cameFromElsewhere(before, next); this.app.show(next); }
    }
    if (this.owner && (this.sinceCompact += steps.length) >= COMPACT_EVERY && !this.pending.length) {
      this.sinceCompact = 0;
      void this.api.compact(this.path, this.client!, this.version, this.confirmed).catch(() => {});
    }
    if (this.pending.length) void this.send();
  }

  private async catchUp(): Promise<void> {
    const missed = await this.api.since(this.path, this.version);
    if (!missed.ok || this.stopped) return;
    if (missed.reset) {
      // Too far behind to replay: start again from the host's copy; what was typed here and not taken goes on top.
      const mine = this.local;
      this.adopt(missed.base, missed.steps, missed.version);
      this.changed(mine);
      return;
    }
    if (missed.version === this.version && missed.steps.length) this.apply(missed.steps, missed.clients);
  }
}

function asStep(raw: unknown): TextStep | null {
  const s = raw as Partial<TextStep> | null;
  return s && typeof s.from === 'number' && typeof s.to === 'number' && typeof s.insert === 'string' && s.from >= 0 && s.to >= s.from ? { from: s.from, to: s.to, insert: s.insert } : null;
}

/** For tests: forgets the windows' keep-alive. */
export function stopLiveTextHeartbeat(): void {
  if (beat) clearInterval(beat);
  beat = null;
  open.clear();
}

export function parsesAsJson(text: string): boolean {
  try { JSON.parse(text); return true; } catch { return false; }
}

/** Undo steps held as whole texts, carried over a change from another window (`carried`); null when one cannot be,
 *  so the history is dropped instead. */
export function carriedAll(kept: readonly string[], before: string, after: string): string[] | null {
  const out: string[] = [];
  for (const k of kept) {
    const next = carried(k, before, after);
    if (next === null) return null;
    out.push(next);
  }
  return out;
}
