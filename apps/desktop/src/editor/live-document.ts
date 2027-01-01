import { withArrived } from './editor-load';
import { collab, getVersion, receiveTransaction, sendableSteps } from 'prosemirror-collab';
import { Node as PMNode } from '@tiptap/pm/model';
import type { EditorState, Plugin, PluginKey, Transaction } from '@tiptap/pm/state';
import { useEffect, useState } from 'react';
import { Step } from '@tiptap/pm/transform';

/**
 * One live copy of an open document, shared by every tab and window (docs/design/live-documents.md). The host keeps
 * it (live_docs.rs): a base document and the steps made since, in order. Each editor runs ProseMirror's collab plugin
 * and syncs through it, so a change typed in one window shows in the others at once, and each window's undo takes back
 * only what was typed there, with what came from elsewhere mapped through it.
 *
 * One window owns the file: it saves it and reads it again when something outside changes it. `owner` says which.
 */

/** What the host answers on joining: `base` null when this is the first window, which then gives the document. */
export interface LiveJoined { client: string; base: unknown | null; version: number; steps: unknown[]; clients: string[]; owner: boolean }
export interface LiveSteps { path: string; version: number; steps: unknown[]; clients: string[] }
export type LiveSince = { ok: true; version: number; steps: unknown[]; clients: string[]; reset?: boolean; base?: unknown } | { ok: false; error?: string };

/** The bridge's `live` calls (window.mobius.live). */
export interface LiveApi {
  join(path: string): Promise<LiveJoined>;
  seed(path: string, client: string, version: number, doc: unknown): Promise<{ ok: boolean; base?: unknown; version?: number; steps?: unknown[]; clients?: string[] }>;
  push(path: string, client: string, version: number, steps: unknown[]): Promise<{ ok: boolean; version?: number }>;
  since(path: string, version: number): Promise<LiveSince>;
  compact(path: string, client: string, version: number, doc: unknown): Promise<{ ok: boolean }>;
  /** What the file held when the owner last read or wrote it: what the copy is a change of. */
  file(path: string): Promise<{ text: string | null }>;
  fileIs(path: string, text: string): Promise<unknown>;
  leave(path: string, client: string): Promise<unknown>;
  alive(clients: string[]): Promise<unknown>;
  onSteps(listener: (s: LiveSteps) => void): () => void;
  onOwner(listener: (o: { path: string; owner: string | null }) => void): () => void;
}

/** The editor, as this needs it: its state, a way to change it, and a way to add a plugin to it. */
export interface LiveEditor {
  state(): EditorState;
  dispatch(tr: Transaction): void;
  /** Adds a plugin (Tiptap: `editor.registerPlugin`), or takes one away when `remove` is given. */
  plugin(add: Plugin | null, remove?: Plugin): void;
}

/** How often each window says it is still there (the host forgets one quiet for 15 s). */
export const ALIVE_MS = 5_000;
/** Confirmed steps after which the owner gives the host its document, so a window opening it later starts there. */
const COMPACT_EVERY = 200;

const HELD = 'mobius.live-held';
const heldNow = (): Record<string, string> => { try { return JSON.parse(window.sessionStorage.getItem(HELD) ?? '{}') as Record<string, string>; } catch { return {}; } };
let heldBefore: Record<string, string> | null = null;
/** This window has `path` as `client`. Loaded again, a page cannot say goodbye: the client it had here before would hold
 *  the document until it is found silent. It is let go now that this one has the copy, with what was not saved in it. */
export function heldHere(api: LiveApi, path: string, client: string): void {
  try {
    // Only after a reload: a window opened from this one starts with a copy of the list, and those are still in use.
    heldBefore ??= (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload' ? heldNow() : {};
    const was = heldBefore[path];
    delete heldBefore[path];
    window.sessionStorage.setItem(HELD, JSON.stringify({ ...heldNow(), [path]: client }));
    if (was && was !== client) void api.leave(path, was).catch(() => {});
  } catch { /* Not kept: the old client is dropped once it has been silent. */ }
}

const open = new Set<LiveDocument>();
let beat: ReturnType<typeof setInterval> | null = null;
function heartbeat(api: LiveApi): void {
  if (beat) return;
  beat = setInterval(() => {
    if (!open.size) { clearInterval(beat!); beat = null; return; }
    void api.alive([...open].map((d) => d.client).filter((c): c is string => !!c)).catch(() => {});
  }, ALIVE_MS);
}

export class LiveDocument {
  client: string | null = null;
  owner = false;
  private plugin: Plugin | null = null;
  private pushing = false;
  private stopped = false;
  private sinceCompact = 0;
  private off: Array<() => void> = [];

  constructor(private readonly api: LiveApi, readonly path: string, private readonly editor: LiveEditor, private readonly onOwner: (owner: boolean) => void = () => {}) {}

  /** Joins the document: the editor already shows the file; it then shows the live copy, if another window has it. */
  async start(): Promise<void> {
    const asOpened = this.editor.state().doc;
    this.off.push(this.api.onSteps((s) => { if (s.path === this.path) void this.received(s); }));
    this.off.push(this.api.onOwner((o) => { if (o.path === this.path) this.setOwner(o.owner === this.client); }));
    const joined = await this.api.join(this.path);
    if (this.stopped) { void this.api.leave(this.path, joined.client); return; }
    this.client = joined.client;
    open.add(this);
    heartbeat(this.api);
    let version = joined.version;
    /** What was typed before the copy came: put on top of it below. */
    let typed: PMNode | null = null;
    if (joined.base === null) {
      const seeded = await this.api.seed(this.path, joined.client, 0, this.editor.state().doc.toJSON());
      if (seeded.ok) version = 0;
      else {
        typed = this.editor.state().doc;
        version = this.adopt(seeded.base, seeded.steps ?? [], seeded.version ?? 0);
      }
    } else {
      typed = this.editor.state().doc;
      version = this.adopt(joined.base, joined.steps, joined.version);
    }
    this.install(version);
    this.setOwner(joined.owner);
    if (typed && !typed.eq(asOpened)) this.editor.dispatch(withArrived(this.editor.state(), asOpened, typed).setMeta('mobius-load', false));
    heldHere(this.api, this.path, joined.client);
  }

  /** Leaves the document (the tab or window closed): the owner passes on, or the copy goes with the last window. */
  stop(): void {
    this.stopped = true;
    this.off.forEach((f) => f());
    this.off = [];
    open.delete(this);
    if (this.client) void this.api.leave(this.path, this.client).catch(() => {});
    if (this.plugin) this.editor.plugin(null, this.plugin);
    this.plugin = null;
  }

  /** Call after each of this editor's own transactions: new steps go to the host. */
  changed(): void {
    void this.send();
  }

  private setOwner(owner: boolean): void {
    if (owner === this.owner) return;
    this.owner = owner;
    this.onOwner(owner);
  }

  /** Shows the document the host has (its base and the steps since), without it becoming something to undo. */
  private adopt(base: unknown, steps: unknown[], version: number): number {
    const state = this.editor.state();
    let doc = PMNode.fromJSON(state.schema, base);
    for (const s of steps) {
      const done = Step.fromJSON(state.schema, s).apply(doc);
      if (!done.doc) break;
      doc = done.doc;
    }
    // Only what differs is replaced: a window coming back to a page it left (with its undo kept, editor-load.ts) keeps
    // an undo history that still fits the page, which a whole page put in again would not.
    const start = state.doc.content.findDiffStart(doc.content);
    if (start === null) return version + steps.length;
    let { a: endA, b: endB } = state.doc.content.findDiffEnd(doc.content)!;
    const overlap = start - Math.min(endA, endB);
    if (overlap > 0) { endA += overlap; endB += overlap; }
    const tr = state.tr.replace(start, endA, doc.slice(start, endB)).setMeta('addToHistory', false).setMeta('mobius-live', true);
    this.editor.dispatch(tr);
    return version + steps.length;
  }

  private install(version: number): void {
    const plugin = collab({ version, clientID: this.client! });
    if (this.plugin) this.editor.plugin(null, this.plugin);
    this.plugin = plugin;
    this.editor.plugin(plugin);
  }

  private async send(): Promise<void> {
    if (this.pushing || this.stopped || !this.plugin || !this.client) return;
    const sendable = sendableSteps(this.editor.state());
    if (!sendable) return;
    this.pushing = true;
    try {
      const done = await this.api.push(this.path, this.client, sendable.version, sendable.steps.map((s) => s.toJSON()));
      // Taken: the steps come back with everyone else's (`received`), which confirms them. Turned down: what was
      // missed is read, these are rebased on it, and they go again.
      if (!done.ok) await this.catchUp();
    } finally {
      this.pushing = false;
    }
    if (sendableSteps(this.editor.state())) void this.send();
  }

  private async received(s: LiveSteps): Promise<void> {
    if (!this.plugin) return;
    const have = getVersion(this.editor.state());
    if (s.version > have) { await this.catchUp(); return; }
    if (s.version < have) {
      const skip = have - s.version;
      if (skip >= s.steps.length) return;
      this.apply(s.steps.slice(skip), s.clients.slice(skip));
      return;
    }
    this.apply(s.steps, s.clients);
  }

  private apply(steps: unknown[], clients: string[]): void {
    const state = this.editor.state();
    const parsed = steps.map((j) => Step.fromJSON(state.schema, j));
    this.editor.dispatch(receiveTransaction(state, parsed, clients, { mapSelectionBackward: true }));
    if (this.owner && (this.sinceCompact += steps.length) >= COMPACT_EVERY) {
      this.sinceCompact = 0;
      const now = this.editor.state();
      void this.api.compact(this.path, this.client!, getVersion(now), now.doc.toJSON()).catch(() => {});
    }
    if (sendableSteps(this.editor.state())) void this.send();
  }

  private async catchUp(): Promise<void> {
    const have = getVersion(this.editor.state());
    const missed = await this.api.since(this.path, have);
    if (!missed.ok || this.stopped) return;
    if (missed.reset) {
      // Too far behind to replay: start again from the host's copy (what was typed here and not yet taken is lost;
      // a window is only this far behind after sleeping through ten thousand steps).
      this.install(this.adopt(missed.base, missed.steps, missed.version));
      return;
    }
    if (missed.version === getVersion(this.editor.state()) && missed.steps.length) this.apply(missed.steps, missed.clients);
  }
}

/** For tests: forgets the windows' keep-alive. */
export function stopLiveHeartbeat(): void {
  if (beat) clearInterval(beat);
  beat = null;
  open.clear();
}

/**
 * A Tiptap editor's live copy of `path` (null: none, as for an unsaved page). `owner` says whether this window saves
 * the file and reads it again when it changes outside; while it is false the app leaves both to the owner. Without the
 * app's host (the preview, unit tests) the editor simply stays on its own and owns its file.
 */
export function useLiveDocument(editor: TiptapLike | null, path: string | null): { owner: boolean; live: boolean } {
  const [owner, setOwner] = useState(true);
  const [live, setLive] = useState(false);
  useEffect(() => {
    const api = window.mobius?.live;
    if (!editor || !path || !api) return;
    const doc = new LiveDocument(api, path, {
      state: () => editor.state,
      dispatch: (tr) => editor.view.dispatch(tr),
      plugin: (add, remove) => {
        if (remove) editor.unregisterPlugin((remove as unknown as { spec: { key?: PluginKey } }).spec.key ?? 'collab$');
        if (add) editor.registerPlugin(add);
      },
    }, setOwner);
    const sent = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged && !transaction.getMeta('mobius-live') && !transaction.getMeta('collab$')) doc.changed();
    };
    editor.on('transaction', sent);
    let on = true;
    doc.start().then(() => { if (on) { setLive(true); setOwner(doc.owner); } }, () => { if (on) setOwner(true); });
    return () => {
      on = false;
      editor.off('transaction', sent);
      doc.stop();
      setLive(false);
      setOwner(true);
    };
  }, [editor, path]);
  return { owner, live };
}

/** What `useLiveDocument` needs of a Tiptap editor. */
export interface TiptapLike {
  state: EditorState;
  view: { dispatch(tr: Transaction): void };
  registerPlugin(plugin: Plugin): unknown;
  unregisterPlugin(key: string | PluginKey): unknown;
  on(event: 'transaction', f: (p: { transaction: Transaction }) => void): unknown;
  off(event: 'transaction', f: (p: { transaction: Transaction }) => void): unknown;
}
