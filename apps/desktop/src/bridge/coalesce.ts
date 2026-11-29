/**
 * Many readers of one thing at once share calls: each app on screen, the turn's marks and Files all ask what the last
 * turn changed as it ends, and each answer costs the host several git runs. On a busy computer a dozen at once took
 * up to six seconds each and starved the turn's own edits (studio.spec's demo ask, docs/developers/testing.md).
 *
 * A caller always gets an answer from a call that started after it asked, so nothing written before it asked is
 * missed: while one call is out, everyone who asks meanwhile waits for it to end and then shares the next one. So at
 * most one call per key is out, and one more waits.
 */
export function coalesced<A extends string, R>(run: (key: A) => Promise<R>): (key: A) => Promise<R> {
  const out = new Map<A, Promise<unknown>>();
  const next = new Map<A, Promise<R>>();
  const start = (key: A): Promise<R> => {
    const p = run(key);
    const done = p.then(() => undefined, () => undefined).then(() => { if (out.get(key) === done) out.delete(key); });
    out.set(key, done);
    return p;
  };
  return (key: A) => {
    const queued = next.get(key);
    if (queued) return queued;
    const running = out.get(key);
    if (!running) return start(key);
    const p = running.then(() => { next.delete(key); return start(key); });
    next.set(key, p);
    return p;
  };
}
