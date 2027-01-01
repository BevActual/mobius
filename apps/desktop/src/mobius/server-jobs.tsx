import { useCallback, useEffect, useState } from 'react';
import type { AgentJob } from '@mobius/shared';
import { appName } from '../apps';

/**
 * Jobs that keep running when the laptop is shut (docs/design/mobius-job-runner.md): sent from the composer's plus
 * menu to the person's runner, listed in Agents, and back on the Desk's Inbox with Keep and Discard once they are done or
 * need the person. What a job changed arrives by sync, like any other computer's changes.
 */

const failed = (v: unknown): v is { ok: false; message: string } => typeof v === 'object' && v !== null && (v as { ok?: unknown }).ok === false;

/** Whether the person has a job list to send to: sync is on and the bridge answers `jobs`. Asked once. */
export function useJobsAvailable(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const api = window.mobius?.serverSync;
    if (!api?.jobs || !api.addJob) return;
    let live = true;
    void api.jobs().then((got) => { if (live) setOn(!failed(got)); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return on;
}

/** The plus menu's "Run on my server": asks whether there is a job list each time the menu opens, hidden if not. */
export function RunOnServerItem({ disabled, onRun }: { disabled: boolean; onRun: () => void }) {
  if (!useJobsAvailable()) return null;
  return (
    <button type="button" role="menuitem" className="popmenu-item popmenu-separated" disabled={disabled} title="Your server does it, even with this computer shut; it shows on the Desk to keep or discard" onClick={onRun}>
      <span>Run on my server</span>
    </button>
  );
}

/** Sends a job to the runner, about `app` when one is open; answers a problem in words, or null when it went. */
export async function sendJob(ask: string, app?: string | null): Promise<string | null> {
  const add = window.mobius?.serverSync?.addJob;
  // Home and Agents are not an app a job is about.
  if (app === 'agent') app = null;
  if (!add) return 'Sync with your Mobius server is off.';
  const got = await add(ask, app ?? null).catch((e: unknown) => ({ ok: false as const, message: String(e) }));
  return failed(got) ? got.message : null;
}

export interface ServerJobs {
  jobs: AgentJob[];
  /** This computer is a runner itself. */
  runsHere: boolean;
  available: boolean;
  keep: (job: AgentJob) => Promise<boolean>;
  discard: (job: AgentJob) => Promise<boolean>;
  reload: () => void;
}

/** The job list, read now, every 15 s and when sync brings something in. */
export function useServerJobs(): ServerJobs {
  const [jobs, setJobs] = useState<AgentJob[]>([]);
  const [runsHere, setRunsHere] = useState(false);
  const [available, setAvailable] = useState(false);
  const reload = useCallback(() => {
    const api = window.mobius?.serverSync;
    if (!api?.jobs) return;
    void api.jobs().then((got) => {
      if (failed(got)) { setAvailable(false); return; }
      setAvailable(true);
      setJobs([...got.jobs].sort((a, b) => b.at - a.at));
      setRunsHere(got.runsHere);
    }).catch(() => undefined);
  }, []);
  useEffect(() => {
    reload();
    const timer = window.setInterval(reload, 15_000);
    const off = window.mobius?.serverSync?.onChanged?.(() => reload());
    return () => { window.clearInterval(timer); off?.(); };
  }, [reload]);
  const act = (run?: (id: string) => Promise<unknown>) => async (job: AgentJob) => {
    if (!run) return false;
    const got = await run(job.id).catch(() => ({ ok: false, message: '' }));
    reload();
    return !failed(got);
  };
  const api = window.mobius?.serverSync;
  return { jobs, runsHere, available, keep: act(api?.keepJob), discard: act(api?.discardJob), reload };
}

/** A job waits on the person: done (to keep or discard) or stopped on a question. */
export const jobWaits = (j: AgentJob): boolean => j.state === 'done' || j.state === 'needs-you';

const STATE_WORDS: Record<AgentJob['state'], string> = {
  waiting: 'Waiting for your server',
  running: 'Running on your server',
  'needs-you': 'Needs you',
  done: 'Done',
  failed: 'Failed',
  kept: 'Kept',
  discarded: 'Discarded',
  undone: 'Put back',
};

export const jobStateWord = (s: AgentJob['state']): string => STATE_WORDS[s] ?? s;

/** One line under a job's ask: what it did (its result's first line, or the files it changed), or where it came from while it is still to do; and the app it is about. */
export function jobLine(j: AgentJob): string {
  const first = (j.result ?? '').split('\n').map((l) => l.trim()).find(Boolean);
  const files = j.changed?.length ?? 0;
  const from = j.from === 'chat' ? 'Sent from a thread' : j.from ? `Sent from ${j.from}` : 'Sent';
  const did = j.state === 'done' || j.state === 'kept'
    ? first ?? (files > 0 ? `Changed ${files} file${files === 1 ? '' : 's'}` : 'Done')
    : j.state === 'needs-you' ? first ?? 'Stopped to ask you something'
    : j.state === 'failed' ? first ?? 'It could not finish'
    : from;
  return j.app && j.app !== 'agent' ? `${did} · ${appName(j.app)}` : did;
}

/** Agents › On your server: the runner's jobs, newest first, with Keep and Discard on the ones that wait. */
export function ServerJobsList({ jobs }: { jobs: ServerJobs }) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!jobs.available) return null;
  const run = (job: AgentJob, what: 'keep' | 'discard') => { setBusy(job.id); void jobs[what](job).finally(() => setBusy(null)); };
  return (
    <section className="agent-part" aria-label="On your server">
      <h2 className="agent-part-title"><span>On your server</span></h2>
      {jobs.jobs.length === 0
        ? <p className="agent-text agent-muted">Nothing sent yet. “Run on my server” in the message box’s + sends a job that keeps going when this computer is shut.</p>
        : (
          <ul className="server-jobs" aria-label="Jobs on your server">
            {jobs.jobs.slice(0, 30).map((j) => (
              <li key={j.id} className="server-job" data-state={j.state}>
                <span className="server-job-dot" aria-hidden="true" />
                <span className="server-job-text">
                  <span className="server-job-ask">{j.ask}</span>
                  <span className="server-job-line">{jobLine(j)}</span>
                </span>
                <span className="server-job-state">{jobStateWord(j.state)}</span>
                {jobWaits(j) && (
                  <span className="server-job-acts">
                    <button type="button" className="desk-act" disabled={busy === j.id} aria-label={`Discard ${j.ask}`} onClick={() => run(j, 'discard')}>Discard</button>
                    <button type="button" className="desk-act" data-primary disabled={busy === j.id} aria-label={`Keep ${j.ask}`} onClick={() => run(j, 'keep')}>Keep</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      {jobs.runsHere && <p className="agent-meta">This computer is your runner: it takes the jobs itself.</p>}
    </section>
  );
}
