import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

/** Stands in for the streets and the place search Maps uses: Monaco, and nothing else. */
export interface Streets { url: string; asked: string[]; /** Off: nothing answers, as with no internet. */ on: boolean; close(): Promise<void> }
const DIR = path.join(import.meta.dirname, 'fixtures', 'monaco');
export async function startStreets(places: Record<string, unknown[]> = {}): Promise<Streets> {
  const asked: string[] = [], state = { on: true };
  const server = http.createServer((q, s) => {
    const url = new URL(q.url ?? '/', 'http://127.0.0.1');
    if (!state.on) { q.socket.destroy(); return; }
    asked.push(decodeURIComponent(url.pathname + url.search));
    const json = (v: unknown) => { s.setHeader('content-type', 'application/json'); s.end(JSON.stringify(v)); };
    if (url.pathname === '/tiles') { json({ tiles: [`http://${q.headers.host}/t/{z}/{x}/{y}.pbf`], minzoom: 0, maxzoom: 14 }); return; }
    if (url.pathname === '/search') { json(places[url.searchParams.get('q') ?? ''] ?? []); return; }
    const t = /^\/t\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(url.pathname), file = t && path.join(DIR, `${t[1]}-${t[2]}-${t[3]}.pbf`);
    if (file && fs.existsSync(file)) { s.setHeader('content-encoding', 'gzip'); s.setHeader('content-type', 'application/x-protobuf'); s.end(fs.readFileSync(file)); return; }
    s.statusCode = 204; s.end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, asked, get on() { return state.on; }, set on(v) { state.on = v; }, close: () => new Promise((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}
