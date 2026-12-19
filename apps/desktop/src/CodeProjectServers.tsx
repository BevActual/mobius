import { useCallback, useEffect, useState } from 'react';
import { isNotesFailure, type CodeProjectServers } from '@mobius/shared';

/**
 * The project's own tool servers, in Code's list: what the project's mcp.json would run, asked once (Start or Not now),
 * then started whenever the project opens while that file stays the same. Their tools reach Mobius like any
 * connector's, each call asked for as connectors' are.
 */
export function ProjectServersBar({ project }: { project: string }) {
  const [got, setGot] = useState<CodeProjectServers | null>(null);
  const [busy, setBusy] = useState(false);
  const [later, setLater] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await window.mobius.code?.projectServers?.(project).catch(() => null);
    const next = r && !isNotesFailure(r) ? r : null;
    setGot(next);
    return next;
  }, [project]);
  const start = useCallback(async () => {
    setBusy(true);
    setProblem(null);
    const r = await window.mobius.code?.startProjectServers?.(project).catch((e: unknown) => ({ ok: false as const, message: String(e) }));
    setBusy(false);
    if (r && isNotesFailure(r)) setProblem(r.message);
    await load();
  }, [project, load]);
  useEffect(() => {
    setLater(false);
    setProblem(null);
    void load().then((r) => {
      // Allowed before and not running yet: started as the project opens.
      if (r?.trusted && r.servers.some((s) => !s.running && !s.error)) void start();
    });
  }, [project]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!got || got.servers.length === 0) return null;
  const stop = async () => {
    setBusy(true);
    await window.mobius.code?.stopProjectServers?.(project).catch(() => null);
    setBusy(false);
    await load();
  };
  const named = (n: string) => n.replace(/^p_/, '');
  if (!got.trusted) {
    if (later) return null;
    return (
      <section className="code-servers" role="region" aria-label="Tool servers">
        <p className="code-servers-ask">This project lists {got.servers.length === 1 ? 'a tool server' : `${got.servers.length} tool servers`} for Mobius in <code>{got.file}</code>. Starting runs:</p>
        <ul className="code-servers-what">{got.servers.map((s) => <li key={s.name}><strong>{named(s.name)}</strong> <code>{s.what}</code></li>)}</ul>
        {problem && <p className="code-servers-problem" role="alert">{problem}</p>}
        <div className="code-servers-acts">
          <button type="button" className="btn quiet" onClick={() => setLater(true)}>Not now</button>
          <button type="button" className="btn" disabled={busy} title="Start them now and whenever this project opens, while the file stays the same" onClick={() => void start()}>{busy ? 'Starting…' : 'Start'}</button>
        </div>
      </section>
    );
  }
  return (
    <section className="code-servers" role="region" aria-label="Tool servers">
      <div className="code-servers-head"><span>Tool servers</span><button type="button" className="btn quiet" disabled={busy} title="Stop them, and ask again next time" onClick={() => void stop()}>Stop</button></div>
      <ul className="code-servers-list">
        {got.servers.map((s) => (
          <li key={s.name} title={s.error ?? s.what}>
            <span className="code-servers-dot" data-state={s.running ? 'on' : s.error ? 'failed' : 'off'} aria-hidden="true" />
            <span>{named(s.name)}</span>
            <span className="muted">{s.running ? 'Running' : s.error ? 'Did not start' : busy ? 'Starting…' : 'Stopped'}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
