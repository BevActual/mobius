/**
 * The link to the computer: one page at a time, one call kept open, asked again on a new call when the old one is dead.
 * The sealing is in link/ (Rust, built for browsers); this is when to call and how long to wait.
 */
import type { Computer } from './keep';

interface Call { ask(head: string, body: Uint8Array): Promise<string>; hang_up(): void }
interface End { call(): Promise<Call> }
interface Module { default(): Promise<unknown>; PhoneEnd: { open(key: Uint8Array, computer: string, relays: string[]): Promise<End> } }

/** The computer can't be reached: it is off, asleep, or there is no connection. */
export class Away extends Error {}
/** This phone was removed on the computer, or was never let in. */
export class Removed extends Error {}
/** The computer answered, and this is what it said was wrong. */
export class Said extends Error {}

/** A computer that is off is only noticed by the link after half a minute, so the page gives up sooner. */
const CALL_WAIT = 9_000, ANSWER_WAIT = 65_000;
const within = <T>(p: Promise<T>, ms: number): Promise<T> => {
  let timer = 0;
  return Promise.race([p, new Promise<never>((_, no) => { timer = window.setTimeout(() => no(new Away('no answer')), ms); })]).finally(() => clearTimeout(timer));
};

/**
 * The relays Mobius itself has used or is moving to. A phone keeps the one that was in its code, and a computer moves with
 * an update, so a phone that has one of these calls through all of them and nobody scans again. Add the new relay here and
 * publish the page before a release uses it (`RELAY` in crates/mobius-host/src/sync/phone.rs).
 */
const OURS: readonly string[] = ['https://usw1-1.relay.n0.iroh.link'];
const plain = (relay: string) => { try { return new URL(relay).href.replace(/\.?\/$/, ''); } catch { return relay; } };
/** Where to call a computer whose code named this relay. One a person chose is called alone: theirs is no business of ours. */
export const relaysFor = (relay: string, ours = OURS): string[] => (ours.some((o) => plain(o) === plain(relay)) ? [relay, ...ours.filter((o) => plain(o) !== plain(relay))] : [relay]);

let module: Promise<Module> | undefined;
const load = () => (module ??= (async () => {
  const m = (await import(/* @vite-ignore */ new URL('link/mobius_phone_page.js', document.baseURI).href)) as Module;
  await m.default();
  return m;
})().catch((e: unknown) => { module = undefined; throw e; }));

export interface Link { ask<T>(ask: object, body?: Uint8Array): Promise<T> }

export function linkTo(c: Computer): Link {
  let end: Promise<End> | undefined, call: Promise<Call> | undefined;
  const reach = () => (call ??= (async () => {
    end ??= load().then((m) => m.PhoneEnd.open(c.key, c.computer, relaysFor(c.relay)));
    return within((await end.catch((e: unknown) => { end = undefined; throw e; })).call(), CALL_WAIT);
  })());
  const once = async (head: string, body: Uint8Array): Promise<string> => {
    const now = reach();
    try { return await within((await now).ask(head, body), ANSWER_WAIT); } catch (e) {
      if (call === now) { call = undefined; void now.then((x) => x.hang_up(), () => undefined); }
      throw e;
    }
  };
  return {
    async ask<T>(ask: object, body = new Uint8Array()): Promise<T> {
      const head = JSON.stringify(ask), had = call !== undefined;
      let text: string;
      try { text = await once(head, body); } catch (e) {
        // The phone slept, and the call it had went dead with it: one more, on a new call.
        const words = (x: unknown): Error => (/not connected|removed/.test(String(x)) ? new Removed(String(x)) : new Away(String(x)));
        if (!had) throw words(e);
        text = await once(head, body).catch((again: unknown) => { throw words(again); });
      }
      const said = JSON.parse(text) as { ok: T } | { error: string };
      if ('error' in said) throw new Said(said.error);
      return said.ok;
    },
  };
}

/** What a scanned code holds, or null when it isn't one of Mobius's. */
export function readCode(text: string): { computer: string; relay: string; code: string } | null {
  const at = text.indexOf('#');
  if (at < 0) return null;
  const p = new URLSearchParams(text.slice(at + 1)), computer = p.get('c') ?? '', code = p.get('w') ?? '', relay = p.get('r') ?? '';
  if (!/^[0-9a-f]{64}$/.test(computer) || !/^[\w-]{6,64}$/.test(code)) return null;
  try {
    const { protocol, hostname } = new URL(relay);
    return protocol === 'https:' || (protocol === 'http:' && hostname === '127.0.0.1') ? { computer, relay, code } : null;
  } catch { return null; }
}

/** What the computer calls this phone in its list. */
export function phoneName(agent = navigator.userAgent): string {
  return /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) ? 'iPad' : /Pixel [\w ]+?(?=[;)])/.exec(agent)?.[0].trim() ?? (/Android/.test(agent) ? 'Android phone' : 'Phone');
}
