import { afterEach, describe, expect, it, vi } from 'vitest';
import { chromiumDraws, invoke, listen, readReply } from './transport';

const w = globalThis as unknown as { __MOBIUS_CEF__?: string; __mobiusEmit?: (e: string, p: unknown, n?: number) => void; location?: { origin: string } };

describe('transport when Chromium draws the window', () => {
  afterEach(() => { delete w.__MOBIUS_CEF__; vi.unstubAllGlobals(); });

  it('posts calls to the page origin and gives back the value, or rejects with the error value', async () => {
    w.__MOBIUS_CEF__ = 'k1';
    expect(chromiumDraws()).toBe(true);
    const fetch = vi.fn(async (_url: string, init: RequestInit) => new Response(init.body === '{"namespace":"core","method":"getStatus","args":[]}' ? '"ready"' : '{"kind":"invalid","message":"no"}', { status: init.body?.toString().includes('getStatus') ? 200 : 422, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('location', { origin: 'mobius://app' });
    await expect(invoke('bridge', { namespace: 'core', method: 'getStatus', args: [] })).resolves.toBe('ready');
    expect(fetch.mock.calls[0]![0]).toBe('mobius://app/__ipc/bridge');
    expect(fetch.mock.calls[0]![1].headers).toMatchObject({ 'mobius-door': 'k1' });
    await expect(invoke('bridge', { namespace: 'x', method: 'y', args: [] })).rejects.toEqual({ kind: 'invalid', message: 'no' });
  });

  it('asks Rust once per event and hands each emit to every listener until it stops', async () => {
    w.__MOBIUS_CEF__ = 'k1';
    const fetch = vi.fn(async () => new Response('null', { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('location', { origin: 'mobius://app' });
    const a: unknown[] = [];
    const b: unknown[] = [];
    const stopA = await listen<number>('mobius:x', (e) => a.push(e.payload));
    await listen<number>('mobius:x', (e) => b.push(e.payload));
    expect(fetch).toHaveBeenCalledTimes(1);
    w.__mobiusEmit!('mobius:x', 1);
    stopA();
    w.__mobiusEmit!('mobius:x', 2);
    w.__mobiusEmit!('mobius:other', 3);
    expect(a).toEqual([1]);
    expect(b).toEqual([1, 2]);
  });

  it('gives an answer only after the events sent before it', async () => {
    w.__MOBIUS_CEF__ = 'k1';
    vi.stubGlobal('location', { origin: 'mobius://app' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('null', { headers: { 'content-type': 'application/json' } })));
    const order: string[] = [];
    await listen('mobius:tabs', () => order.push('event'));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('"t1"', { headers: { 'content-type': 'application/json', 'mobius-events': '7' } })));
    const opened = invoke('bridge', {}).then(() => order.push('answer'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(order).toEqual([]);
    w.__mobiusEmit!('mobius:tabs', null, 7);
    await opened;
    expect(order).toEqual(['event', 'answer']);
    // One that never comes holds nothing up for long, and only once.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('1', { headers: { 'content-type': 'application/json', 'mobius-events': '9' } })));
    await expect(invoke('bridge', {})).resolves.toBe(1);
    const again = performance.now();
    await invoke('bridge', {});
    expect(performance.now() - again).toBeLessThan(200);
  });

  it('reads a film as bytes', async () => {
    const film = await readReply<ArrayBuffer>(new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'application/octet-stream' } }));
    expect([...new Uint8Array(film)]).toEqual([1, 2, 3]);
  });
});
