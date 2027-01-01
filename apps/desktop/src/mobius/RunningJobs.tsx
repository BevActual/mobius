import { useEffect, useRef } from 'react';
import type { ConversationInfo } from '@mobius/shared';
import { readRuns } from './background';

/** The other chats Mobius is working on now: one handed off to the background, one a schedule started, any left running. */
export function runningElsewhere(conversations: readonly ConversationInfo[], open: string): ConversationInfo[] {
  return conversations.filter((c) => c.id !== open && (c.activity === 'working' || c.activity === 'needs_you'));
}

/** What a row says it is: needs you first, then yours (you took over, so it does nothing), then handed off, then just working. */
export function jobState(c: ConversationInfo, background: ReadonlySet<string>): string {
  if (c.activity === 'needs_you' || c.waiting > 0) return 'Needs you';
  if (c.theirs) return 'You have control';
  return background.has(c.id) ? 'In the background' : 'Working';
}

/**
 * Running jobs (docs/design/mobius-agent.md, "The panel"): the work Mobius is doing in other chats, listed under this
 * one, each with Stop and a press to open it. No tabs: it is a short list, and gone when nothing else runs.
 */
export function RunningJobs({ conversations, open, onOpen, onHome = false, atRest = false }: { conversations: readonly ConversationInfo[]; open: string; onOpen: (id: string) => void; /** Home lists the same work itself, so only the words for screen readers stay. */ onHome?: boolean; /** At rest the panel lists the chats that need you itself (Waiting for you), so only the rest show here. */ atRest?: boolean }) {
  const jobs = runningElsewhere(conversations, open);
  // A stopped row goes with the focus on it: the next row's Stop, or the message box, takes it.
  const list = useRef<HTMLUListElement>(null);
  const stopped = useRef<string | null>(null);
  const ids = jobs.map((c) => c.id).join('\u0000');
  useEffect(() => {
    if (!stopped.current || jobs.some((c) => c.id === stopped.current)) return;
    stopped.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    (list.current?.querySelector<HTMLElement>('.msg-action') ?? document.querySelector<HTMLElement>('[aria-label="Message Mobius"]'))?.focus();
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const handed = readRuns();
  const background = new Set(handed.map((r) => r.conversation));
  // A chat handed off is named as its Inbox row will be: by what was handed off, not the chat's first words.
  const listed = atRest ? jobs.filter((c) => jobState(c, background) !== 'Needs you') : jobs;
  const nameOf = (c: ConversationInfo) => handed.find((r) => r.conversation === c.id)?.ask || c.title;
  // Said politely as it changes: a job that starts, one that now needs you.
  const needing = jobs.filter((c) => jobState(c, background) === 'Needs you');
  const said = jobs.length === 0 ? '' : needing.length > 0 ? `${needing.map(nameOf).join(', ')} ${needing.length === 1 ? 'needs' : 'need'} you` : `Also running: ${jobs.map(nameOf).join(', ')}`;
  // One status that stays on the page, its words changing: a live region added with its words already set can go unsaid.
  const status = <span className="sr-only" role="status" aria-label="Running jobs status">{said}</span>;
  return (
    <>
    {status}
    {!onHome && listed.length > 0 && <section className="msg-queue running-jobs" aria-label="Running jobs">
      <div className="msg-queue-head">
        <span className="msg-queue-title" aria-hidden="true">{listed.length === 1 ? 'Also running' : `Also running · ${listed.length}`}</span>
      </div>
      <ul ref={list} className="msg-queue-list">
        {listed.map((c) => (
          <li key={c.id} className="msg-queue-item running-job" data-needs-you={jobState(c, background) === 'Needs you' || undefined}>
            <button type="button" className="running-job-open" onClick={() => onOpen(c.id)} title={`Open ${nameOf(c)}`}>
              <span className="running-job-mark" aria-hidden="true" />
              <span className="msg-queue-text">{nameOf(c)}</span>
              <span className="running-job-state">{jobState(c, background)}</span>
            </button>
            <button type="button" className="msg-action" aria-label={`Stop ${nameOf(c)}`} onClick={() => { stopped.current = c.id; void window.mobius.agent.cancel(c.id); }}>Stop</button>
          </li>
        ))}
      </ul>
    </section>}
    </>
  );
}
