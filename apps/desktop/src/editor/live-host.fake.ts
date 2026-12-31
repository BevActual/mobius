import type { LiveApi, LiveSteps } from './live-document';

/** The host's authority (live_docs.rs) in memory, with its events held until `flush`, as the IPC delivers them later. */
export function host() {
  type Doc = { base: unknown | null; baseVersion: number; steps: Array<{ step: unknown; client: string }>; clients: string[] };
  const docs = new Map<string, Doc>();
  const files = new Map<string, string>();
  let n = 0;
  const stepsListeners = new Set<(s: LiveSteps) => void>();
  const ownerListeners = new Set<(o: { path: string; owner: string | null }) => void>();
  const queue: Array<() => void> = [];
  const version = (d: Doc) => d.steps.length;
  const api: LiveApi = {
    join: async (path) => {
      const client = `c${++n}`;
      const d = docs.get(path) ?? { base: null, baseVersion: 0, steps: [], clients: [] };
      docs.set(path, d);
      d.clients.push(client);
      const after = d.base === null ? [] : d.steps.slice(d.baseVersion);
      return { client, base: d.base, version: d.baseVersion, steps: after.map((s) => s.step), clients: after.map((s) => s.client), owner: d.clients[0] === client };
    },
    seed: async (path, _client, v, doc) => {
      const d = docs.get(path)!;
      if (d.base === null) { d.base = doc; d.baseVersion = v; return { ok: true, version: v }; }
      return { ok: false, base: d.base, version: d.baseVersion, steps: d.steps.map((s) => s.step), clients: d.steps.map((s) => s.client) };
    },
    push: async (path, client, v, steps) => {
      const d = docs.get(path)!;
      if (v !== version(d)) return { ok: false, version: version(d) };
      steps.forEach((step) => d.steps.push({ step, client }));
      const said: LiveSteps = { path, version: v, steps, clients: steps.map(() => client) };
      queue.push(() => stepsListeners.forEach((l) => l(said)));
      return { ok: true, version: version(d) };
    },
    since: async (path, v) => {
      const d = docs.get(path)!;
      const after = d.steps.slice(v);
      return { ok: true, version: v, steps: after.map((s) => s.step), clients: after.map((s) => s.client) };
    },
    compact: async () => ({ ok: true }),
    file: async (path) => ({ text: files.get(path) ?? null }),
    fileIs: async (path, text) => { files.set(path, text); return {}; },
    leave: async (path, client) => {
      const d = docs.get(path)!;
      const was = d.clients[0];
      d.clients = d.clients.filter((c) => c !== client);
      if (!d.clients.length) docs.delete(path);
      else if (d.clients[0] !== was) queue.push(() => ownerListeners.forEach((l) => l({ path, owner: d.clients[0]! })));
      return {};
    },
    alive: async () => ({}),
    onSteps: (l) => { stepsListeners.add(l); return () => stepsListeners.delete(l); },
    onOwner: (l) => { ownerListeners.add(l); return () => ownerListeners.delete(l); },
  };
  /** Delivers every event said so far, and what they set off, until nothing more is said. */
  const flush = async () => {
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 0));
      if (!queue.length) continue;
      queue.splice(0).forEach((f) => f());
    }
  };
  return { api, flush, docs };
}

