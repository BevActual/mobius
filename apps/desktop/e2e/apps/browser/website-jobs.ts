import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { dataOf, callsTool, says, startModel, type ModelFixture, type ModelReply } from '../../model-fixture';

/** Made-up sites for what Mobius does on a website, each on an address of its own. What a site is sent is kept in `got`. */
export interface Site { origin: string; host: string; got: { path: string; body: string }[]; close(): Promise<void> }

export async function startSite(pages: Record<string, string>): Promise<Site> {
  const got: Site['got'] = [];
  const server = http.createServer((req, res) => {
    const path = (req.url ?? '').split('?')[0]!;
    let body = '';
    req.on('data', (c: Buffer) => { body += c.toString('latin1'); });
    req.on('end', () => {
      if (req.method === 'POST') got.push({ path, body });
      const page = pages[`${req.method} ${path}`] ?? pages[path];
      res.writeHead(page === undefined ? 404 : 200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(page ?? 'Not here');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { origin: `http://${host}`, host, got, close: async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); } };
}

/** What a model is told, as its next step needs it. */
export class Told {
  constructor(private readonly messages: { role: string; content: unknown }[]) {}
  /** The last tool's answer. */
  get last(): string { return dataOf(String(this.messages.filter((m) => m.role === 'tool').at(-1)?.content ?? '')); }
  /** The number of the one thing on the page, as last told, whose line holds these words. */
  n(words: string): number {
    const page = this.messages.filter((m) => m.role === 'tool').map((m) => String(m.content)).findLast((c) => /^Page /m.test(c)) ?? '';
    const lines = page.split('\n').filter((l) => /^\s*\[\d+\]/.test(l) && l.includes(words));
    if (lines.length !== 1) throw new Error(`${lines.length} things hold “${words}” in:\n${page}`);
    return Number(/\[(\d+)\]/.exec(lines[0]!)![1]);
  }
}

/** A model that works a site from what it is told: one step for each request. */
export async function startWorker(steps: ((told: Told) => ModelReply)[]): Promise<ModelFixture & { failed: string[] }> {
  let at = 0;
  const failed: string[] = [];
  const model = await startModel([], {
    answers: (body) => {
      const { messages } = JSON.parse(body) as { messages: { role: string; content: unknown }[] };
      const step = steps[at++];
      if (!step) return says(['(no more steps)']);
      try { return step(new Told(messages)); } catch (e) { failed.push(String(e)); return says([`Failed: ${String(e)}`]); }
    },
  });
  return Object.assign(model, { failed });
}

export const open = (url: string) => () => callsTool('browser-open', { url });
export const look = (more: object = {}) => () => callsTool('browser-look', more);
export const act = (site: Site, steps: (t: Told) => object[], files: string[] = []) => (t: Told) => callsTool('browser-act', { site: site.origin, steps: steps(t), ...(files.length ? { files } : {}) });
export const commit = (site: Site, words: string, more: { control: string; ask: string; to?: string; details?: { label: string; value: string }[]; agrees?: string }) => (t: Told) => callsTool('browser-commit', { site: site.origin, n: t.n(words), ...more });
export const say = (text: string) => () => says([text]);
