import { useEffect, useRef, useState } from 'react';
import type { AgentEvent, AgentNotification, Message, TodoItem } from '@mobius/shared';
import { appOfTool, toolLabel, type Activity } from '../../mobius/activity';
import { TODO_TOOL } from '../../mobius/conversation';

/**
 * Live progress of work running in the background (a task started from the launcher, an item assigned to Mobius):
 * what it is doing now, in a few words, for the launcher's Tasks and the Inbox's Working rows. Read from the agent's
 * events for those chats as they come, since only the open chat keeps its whole state in the window.
 */

export interface TaskProgress extends Activity {
  /** Steps taken so far (tool calls). */
  calls: number;
  /** Its plan, when it made one: each step by name, and how far it is. */
  plan?: readonly TodoItem[];
}

/** Where a run starts, before its first event. */
export const STARTING: TaskProgress = { label: 'Starting', app: null, needsYou: false, calls: 0 };

/** A plan as progress: its steps, and how many are done. */
const planned = (items: readonly TodoItem[]): Pick<TaskProgress, 'plan' | 'step'> => ({ plan: items, step: { done: items.filter((t) => t.status === 'done').length, total: items.length } });

/** The progress after one more event; the same object when the event changes nothing shown. */
export function nextProgress(was: TaskProgress, event: AgentEvent): TaskProgress {
  // While the person has paused it, what was already in hand still comes in: it stays paused until they resume.
  if (was.paused && !['paused', 'resumed', 'todo', 'done', 'failed', 'cancelled'].includes(event.kind)) return event.kind === 'tool_call' ? { ...was, calls: was.calls + 1 } : was;
  switch (event.kind) {
    case 'tool_call': return { ...was, label: toolLabel(event.name, event.arguments), app: appOfTool(event.name, event.arguments), needsYou: false, calls: was.calls + 1 };
    case 'tool_result': return was.needsYou ? { ...was, needsYou: false } : was;
    case 'needs_approval':
      return event.countdown_ms !== undefined
        ? { ...was, label: 'Going ahead in a moment', needsYou: false }
        : { ...was, label: 'Waiting for you to allow it', app: appOfTool(event.tool, event.arguments), needsYou: true };
    case 'question': return { ...was, label: 'Waiting for your answer', needsYou: true };
    case 'todo': return event.items.length ? { ...was, ...planned(event.items) } : was;
    case 'message': return { ...was, label: 'Writing', needsYou: false };
    case 'paused': return { ...was, label: 'Paused', needsYou: false, paused: { step: event.step, ...(event.of !== undefined ? { of: event.of } : {}) } };
    case 'resumed': { const { paused: _, ...rest } = was; return { ...rest, label: 'Working', needsYou: false }; }
    case 'done': return { ...was, label: 'Done', needsYou: false };
    case 'failed': return { ...was, label: 'Did not finish', needsYou: false };
    case 'cancelled': return { ...was, label: 'Stopped', needsYou: false };
    default: return was;
  }
}

/** "Reading Mail · step 2 of 5": a run's progress in one line. */
export function progressText(p: TaskProgress): string {
  return p.step && !p.needsYou && !p.paused ? `${p.label} · step ${Math.min(p.step.done + 1, p.step.total)} of ${p.step.total}` : p.label;
}

/** Where a run already is, from what its thread holds since it was last asked something: for one that began before it was watched. */
export function progressFrom(messages: readonly Message[]): TaskProgress | null {
  let was = STARTING;
  for (const m of messages.slice(messages.findLastIndex((x) => x.role === 'user') + 1)) {
    if (m.role !== 'assistant') continue;
    for (const call of m.tool_calls) {
      const items = call.name === TODO_TOOL ? (call.arguments as { items?: unknown } | null)?.items : undefined;
      was = nextProgress(was, { kind: 'tool_call', call_id: call.id, name: call.name, arguments: call.arguments });
      if (Array.isArray(items) && items.every((i: Partial<TodoItem> | null) => typeof i?.text === 'string' && typeof i.status === 'string')) was = nextProgress(was, { kind: 'todo', items: items as TodoItem[] });
    }
  }
  return was === STARTING ? null : was;
}

/** Progress for each of these chats, kept up as their events come. Chats no longer listed are forgotten. */
export function useTaskProgress(conversations: readonly string[]): Readonly<Record<string, TaskProgress>> {
  const [progress, setProgress] = useState<Record<string, TaskProgress>>({});
  const watched = useRef(new Set<string>());
  const asked = useRef(new Set<string>());
  const key = [...conversations].sort().join('\n');
  useEffect(() => {
    watched.current = new Set(conversations);
    setProgress((was) => {
      const kept = Object.fromEntries(Object.entries(was).filter(([id]) => watched.current.has(id)));
      return Object.keys(kept).length === Object.keys(was).length ? was : kept;
    });
    // One that began before it was watched has a plan already, or was paused: what it holds says so, unless news came first.
    const { agent } = window.mobius;
    for (const id of conversations) {
      if (asked.current.has(id)) continue;
      void Promise.all([agent.history(id), agent.control?.(id)]).then(([messages, control]) => {
        const from = progressFrom(messages ?? []), paused = control?.theirs ? { step: control.step ?? 0, ...(control.of ? { of: control.of } : {}) } : undefined;
        if (!watched.current.has(id) || (!from && !paused)) return;
        setProgress((was) => {
          const now = was[id], start = now ?? from ?? STARTING;
          if (now && (now.plan || !from?.plan) && (now.paused || !paused)) return was;
          return { ...was, [id]: { ...start, ...(!start.plan && from?.plan ? { plan: from.plan, step: from.step! } : {}), ...(paused ? { paused, label: 'Paused', needsYou: false } : {}) } };
        });
      }).catch(() => undefined);
    }
    asked.current = new Set(conversations);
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
