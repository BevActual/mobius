import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { progressText, type TaskProgress } from '../../apps/tasks/task-progress';
import { Few } from './DeskFew';
import { grewFrom } from './desk-motion';
import type { DeskWindow } from './DeskLayer';

/** One piece of work Mobius has in hand. Today each is a thread; a job shared between helpers is one too, with its parts as the steps. */
export interface DeskJob { id: string; title: string; /** The space it is in, said on the Desk only. */ space?: string | undefined; progress: TaskProgress | undefined }

const StepMark = ({ status }: { status: string }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true">{status === 'done' ? <path d="m3.500 8.500 3 3 6-7" /> : status === 'in_progress' ? <circle cx="8" cy="8" r="4" data-now /> : <circle cx="8" cy="8" r="4" />}</svg>
);
const SAID: Record<string, string> = { done: 'Done', in_progress: 'Now', pending: 'Next' };

/** What went wrong with an answer from the agent, in words, or null when it went. */
const problemOf = (r: { ok: true } | { ok: false; error: string } | null | undefined, or: string): string | null => (r?.ok ? null : r && !r.ok ? r.error : or);

/**
 * What Mobius is working on (docs/design/desk.md). A job's row opens it where it is, over what lies beside it: its
 * steps, a line to tell it something, Pause, Stop, and the whole thread.
 */
export function DeskJobs({ w, jobs, later }: { w: DeskWindow; jobs: readonly DeskJob[]; /** What it does next, as rows. */ later: readonly ReactNode[] }) {
  const { conversation, handBack, setToast } = w;
  const [openId, setOpenId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [told, setTold] = useState<{ text: string; problem?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLElement>(null), was = useRef<DOMRect | null>(null);
  const job = jobs.find((j) => j.id === openId);
  const show = (id: string | null) => {
    if (!job !== (id === null)) was.current = box.current?.getBoundingClientRect() ?? null;
    setOpenId(id); setText(''); setTold(null);
  };
  useLayoutEffect(() => {
    // Low in a small window: brought clear of the field, as little as it takes.
    if (job) box.current?.scrollIntoView({ block: 'nearest' });
    grewFrom(box.current, was.current);
    was.current = null;
  }, [job?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Esc and a press anywhere else put it away, as with a menu. What is typed and not sent keeps it.
  const close = useRef(() => undefined as void);
  close.current = () => { const row = box.current?.querySelector<HTMLElement>('[aria-expanded="true"]'); show(null); row?.focus(); };
  useEffect(() => {
    if (!job) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); close.current(); } };
    const press = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !box.current?.querySelector('input')?.value) show(null); };
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', press);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', press); };
  }, [job?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const { agent } = window.mobius;
  const isPaused = (j: DeskJob) => !!j.progress?.paused;
  const pause = async (j: DeskJob, on: boolean): Promise<string | null> => {
    if (on) return problemOf(await agent.takeOver?.(j.id).catch(() => null), 'It could not be paused.');
    // The one in hand saves what the person has typed first, as its own Hand back does.
    if (j.id === conversation.id) return handBack();
    return problemOf(await agent.handBack?.(j.id).catch(() => null), 'It could not go on.');
  };
  const pauseEach = async (list: readonly DeskJob[], on: boolean) => {
    setBusy(true);
    setTold(null);
    const problems = (await Promise.all(list.map((j) => pause(j, on)))).filter((p) => p !== null);
    setBusy(false);
    if (problems[0]) setToast(problems[0]);
  };
  const tell = async () => {
    const said = text.trim();
    if (!job || !said || busy) return;
    setBusy(true);
    const problem = problemOf(await agent.steer?.(job.id, said).catch(() => null), 'It could not be told.');
    setBusy(false);
    if (problem) { setTold({ text: problem, problem: true }); return; }
    setText('');
    setTold({ text: isPaused(job) ? 'It hears this when it goes on.' : 'It hears this before its next step.' });
  };
  const open = (j: DeskJob) => { conversation.select(j.id); w.setFocusToken((n) => n + 1); };

  const running = jobs.filter((j) => !isPaused(j));
  const rows = jobs.map((j) => {
    const on = j.id === job?.id, p = j.progress, { step } = p ?? {}, plan = on ? p?.plan : undefined;
    return (
      <li key={j.id} className="dk-work" data-open={on || undefined}>
        <button type="button" className="dk-work-open" aria-expanded={on} onClick={() => show(on ? null : j.id)}><b title={j.title}>{j.title}</b><span role="status">{p ? progressText(p) : 'Working'}</span></button>
        {!on && j.space && <span className="dk-from" title={j.space}>{j.space}</span>}
        {!on && <button type="button" className="dk-dots dk-stop" aria-label={`Stop ${j.title}`} title="Stop" onClick={() => void agent.cancel(j.id)}><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="6" y="6" width="8" height="8" rx="1.5" /></svg></button>}
        {step && <span className="dk-done" data-paused={isPaused(j) || undefined} aria-hidden="true"><span style={{ width: `${Math.round((step.done / Math.max(1, step.total)) * 100)}%` }} /></span>}
        {on && (
          <div className="dk-steer">
            {plan && <ol className="dk-steps" aria-label="Steps">{plan.map((s, i) => <li key={i} data-status={s.status} aria-current={s.status === 'in_progress' ? 'step' : undefined}><StepMark status={s.status} /><span className="sr-only">{SAID[s.status] ?? ''}: </span><span>{s.text}</span></li>)}</ol>}
            <form className="dk-tell" onSubmit={(e) => { e.preventDefault(); void tell(); }}>
              <input aria-label={`Tell it something: ${j.title}`} placeholder="Tell it something" value={text} onChange={(e) => { setText(e.target.value); setTold(null); }} />
              <button type="submit" aria-label="Tell it" title="Tell it" disabled={!text.trim() || busy}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4.500M5.500 9 10 4.500 14.500 9" /></svg></button>
            </form>
            {told && <p role="status" data-problem={told.problem}>{told.text}</p>}
            <div className="dk-steer-do">
              <button type="button" className="dk-pill" disabled={busy} title={isPaused(j) ? undefined : 'It stops at its next safe step'} onClick={() => void pauseEach([j], !isPaused(j))}>{isPaused(j) ? 'Resume' : 'Pause'}</button>
              <button type="button" className="dk-pill" onClick={() => void agent.cancel(j.id)}>Stop</button>
              <button type="button" className="dk-pill" onClick={() => open(j)}>Open</button>
            </div>
          </div>
        )}
      </li>
    );
  });
  return (
    <div className="dk-doing" data-glide="doing">
      <section className="dk-panel" ref={box} data-fades data-open={!!job || undefined} aria-label="Mobius is working on">
        <header><h2>Mobius is working on</h2>{jobs.length > 1 && <button type="button" className="dk-quiet" disabled={busy} title={running.length ? 'Each stops at its next safe step' : undefined} onClick={() => void pauseEach(running.length ? running : jobs, running.length > 0)}>{running.length ? 'Pause all' : 'Resume all'}</button>}</header>
        <Few label="Mobius is working on" rows={rows} keep={jobs.findIndex((j) => j.id === job?.id)} />
        {job && later.length > 0 && <><h3>Next</h3><ul className="dk-rows dk-next">{later.slice(0, 3)}</ul></>}
      </section>
    </div>
  );
}
