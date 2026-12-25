import { useEffect, useRef, useState } from 'react';
import type { AgentEvent, AgentNotification } from '@mobius/shared';
import { appOfTool, toolLabel, type Activity } from '../../mobius/activity';

/**
 * Live progress of work running in the background (a task started from the launcher, an item assigned to Mobius):
 * what it is doing now, in a few words, for the launcher's Tasks and the Inbox's Working rows. Read from the agent's
 * events for those chats as they come, since only the open chat keeps its whole state in the window.
 */

export interface TaskProgress extends Activity {
  /** Steps taken so far (tool calls). */
  calls: number;
}

/** Where a run starts, before its first event. */
export const STARTING: TaskProgress = { label: 'Starting', app: null, needsYou: false, calls: 0 };

/** The progress after one more event; the same object when the event changes nothing shown. */
export function nextProgress(was: TaskProgress, event: AgentEvent): TaskProgress {
  switch (event.kind) {
    case 'tool_call': return { ...was, label: toolLabel(event.name, event.arguments), app: appOfTool(event.name, event.arguments), needsYou: false, calls: was.calls + 1 };
    case 'tool_result': return was.needsYou ? { ...was, needsYou: false } : was;
    case 'needs_approval':
      return event.countdown_ms !== undefined
        ? { ...was, label: 'Going ahead in a moment', needsYou: false }
        : { ...was, label: 'Waiting for you to allow it', app: appOfTool(event.tool, event.arguments), needsYou: true };
    case 'question': return { ...was, label: 'Waiting for your answer', needsYou: true };
    case 'todo': {
      const total = event.items.length;
      return total ? { ...was, step: { done: event.items.filter((t) => t.status === 'done').length, total } } : was;
    }
    case 'message': return { ...was, label: 'Writing', needsYou: false };
    case 'paused': return { ...was, label: 'Paused', needsYou: false };
    case 'resumed': return { ...was, label: 'Working', needsYou: false };
    case 'done': return { ...was, label: 'Done', needsYou: false };
    case 'failed': return { ...was, label: 'Did not finish', needsYou: false };
    case 'cancelled': return { ...was, label: 'Stopped', needsYou: false };
    default: return was;
  }
}

/** "Reading Mail · step 2 of 5": a run's progress in one line. */
export function progressText(p: TaskProgress): string {
  return p.step && !p.needsYou ? `${p.label} · step ${Math.min(p.step.done + 1, p.step.total)} of ${p.step.total}` : p.label;
}

/** Progress for each of these chats, kept up as their events come. Chats no longer listed are forgotten. */
export function useTaskProgress(conversations: readonly string[]): Readonly<Record<string, TaskProgress>> {
  const [progress, setProgress] = useState<Record<string, TaskProgress>>({});
  const watched = useRef(new Set<string>());
  const key = [...conversations].sort().join('\n');
  useEffect(() => {
    watched.current = new Set(conversations);
    setProgress((was) => {
      const kept = Object.fromEntries(Object.entries(was).filter(([id]) => watched.current.has(id)));
      return Object.keys(kept).length === Object.keys(was).length ? was : kept;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the chats.
  }, [key]);
  useEffect(() => window.mobius.agent.onNotification((n: AgentNotification) => {
    if (n.method !== 'agent.event' || !watched.current.has(n.params.conversation)) return;
    const { conversation, event } = n.params;
    setProgress((was) => {
      const before = was[conversation] ?? STARTING;
      const after = nextProgress(before, event);
      return after === before ? was : { ...was, [conversation]: after };
    });
  }), []);
  return progress;
}
