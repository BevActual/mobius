import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { test } from '@playwright/test';

/**
 * `npm run e2e:local`: the real host, run by `mobius-dev-bridge` (crates/mobius-host/src/dev_bridge.rs) behind a web
 * server on 127.0.0.1, and the interface from the dev server in Chromium. The page gets a stand-in for the
 * shell's door (`shellStandIn`) that sends the interface's one command, `bridge`, and its event listening to that server,
 * so the interface runs its real bridge (src/bridge/tauri.ts) against the real host. What only the shell does (the
 * window, the tray, the browser's pages) is not there; a test that needs it is skipped, and Windows CI runs it.
 */

export interface DevBridge { url: string; token: string; process: ChildProcess; stop(): Promise<void> }

const root = path.resolve(import.meta.dirname, '..');

export async function startDevBridge(userData: string, env: Record<string, string>): Promise<DevBridge> {
  const exe = path.resolve(root, '../../target/debug', process.platform === 'win32' ? 'mobius-dev-bridge.exe' : 'mobius-dev-bridge');
  // Its input stays open while the test runs: when it closes, the bridge and its core end.
  const child = spawn(exe, [], { env: { ...process.env, MOBIUS_TEST: '1', MOBIUS_USER_DATA: userData, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  let heard = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    heard += chunk.toString();
    const lines = heard.split('\n');
    heard = lines.pop() ?? '';
    for (const line of lines) if (line.startsWith('[slow]') || process.env.MOBIUS_E2E_HOST_LOG) console.log(`[e2e host] ${test.info().titlePath.slice(1).join(' › ')}: ${line.trim()}`);
  });
  const [port, token] = await new Promise<[string, string]>((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('the dev bridge did not start in 15 s (built? npm run e2e:local builds it)')), 15_000);
    child.once('error', (error) => { clearTimeout(timer); reject(error); });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`the dev bridge ended at start (code ${code})`)); });
    child.stdout?.on('data', (chunk: Buffer) => {
      out += chunk.toString();
      const found = /MOBIUS_DEV_BRIDGE (\d+) ([0-9a-f]+)/.exec(out);
      if (found) { clearTimeout(timer); resolve([found[1]!, found[2]!]); }
    });
  });
  return {
    url: `http://127.0.0.1:${port}`,
    token,
    process: child,
    stop: async () => {
      child.stdin?.end();
      for (let i = 0; i < 60 && child.exitCode === null && child.signalCode === null; i++) await new Promise((resolve) => setTimeout(resolve, 50));
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    },
  };
}

/** Put in the page before anything of its own runs: the shell's side of src/bridge/transport.ts. */
export function shellStandIn({ url, token }: { url: string; token: string }): void {
  const w = window as unknown as { __MOBIUS_DOOR__: string; __MOBIUS_WINDOW__: string; __mobiusEmit?: (event: string, payload: unknown) => void };
  w.__MOBIUS_DOOR__ = 'local';
  w.__MOBIUS_WINDOW__ = 'main';
  const listening = new Set<string>();
  let opened: Promise<void> | null = null;
  // One stream of the host's events; listening waits until it is open, so nothing sent after `listen` is missed.
  const open = () => opened ??= new Promise<void>((resolve) => {
    const source = new EventSource(`${url}/events?t=${token}`);
    source.onopen = () => resolve();
    source.onmessage = (message) => {
      const { event, payload } = JSON.parse(message.data as string) as { event: string; payload: unknown };
      if (listening.has(event)) w.__mobiusEmit?.(event, payload);
    };
  });
  // Nor do they show a picture at a blob address (img-src there): what a program gives an image is refused here too.
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(this: HTMLImageElement, to: string) { src.set!.call(this, /^blob:/i.test(to) ? 'data:,' : to); } });
  const answer = (value: unknown, status = 200) => new Response(JSON.stringify(value ?? null), { status, headers: { 'content-type': 'application/json' } });
  const fetched = window.fetch.bind(window);
  window.fetch = async (from, how) => {
    const to = from instanceof Request ? from.url : String(from);
    // These pages run without the window's own rules (bypassCSP in harness.ts), which refuse to fetch a data address
    // (connect-src in interface_files.rs). Refused here too, so a local run fails where the app would.
    if (/^data:/i.test(to)) throw new TypeError('Failed to fetch');
    const command = to.startsWith(`${location.origin}/__ipc/`) || to.startsWith('/__ipc/') ? to.split('/__ipc/')[1] : undefined;
    if (command === undefined) return fetched(from, how);
    if (command === 'listen') {
      listening.add((JSON.parse(how?.body as string) as { event: string }).event);
      await open();
      return answer(null);
    }
    if (command !== 'bridge') return answer({ kind: 'not_available', message: `${command} is the shell's own.` }, 422);
    // Plain text, so the browser asks nothing first (no preflight); the token rides in the address.
    const reply = (await (await fetched(`${url}/bridge?t=${token}`, { method: 'POST', body: how?.body, headers: { 'content-type': 'text/plain' } })).json()) as { ok?: unknown; error?: unknown };
    return 'error' in reply ? answer(reply.error, 422) : answer(reply.ok);
  };
}
