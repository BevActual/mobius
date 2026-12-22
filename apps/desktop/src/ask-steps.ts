import { splitSteps } from '@mobius/shared';
import { toolLabel } from './activity';
import type { Item } from './conversation';

/** One line of what Mobius is doing for what was asked, in plain words. */
export interface AskStep { id: string; text: string; state: 'done' | 'now' | 'failed' | 'next' }
export interface AskTurn { asked: string; steps: AskStep[]; answer: string; problem: string | null; changed: boolean }

const CHANGES = /(^|\.)(edit|write|create|append|insert|replace|reply|add|set|move|delete|draft|update)/;
const short = (text: string) => { const line = text.trim().split('\n')[0] ?? ''; return line.length > 90 ? `${line.slice(0, 89)}…` : line; };

/**
 * The last thing asked, as the Ask box shows it: its steps (the plan's, when Mobius made one; otherwise its tools, a
 * step for each run of the same one), then what it said. `changed` is whether it changed something, so the answer is
 * in the work itself and the box can get out of the way.
 */
export function askTurn(items: readonly Item[], busy: boolean): AskTurn | null {
  let at = items.length - 1;
  while (at >= 0 && items[at]!.kind !== 'user') at -= 1;
  const user = items[at];
  if (!user || user.kind !== 'user') return null;
  const turn = items.slice(at + 1);
  const plan = [...turn].reverse().find((i) => i.kind === 'plan');
  const steps: AskStep[] = [];
  if (plan?.kind === 'plan' && plan.items.length > 0) {
    plan.items.forEach((t, i) => steps.push({ id: `${plan.id}-${i}`, text: t.text, state: t.status === 'done' ? 'done' : t.status === 'in_progress' && busy ? 'now' : 'next' }));
  } else {
    for (const i of turn) {
      if (i.kind !== 'tool') continue;
      const label = toolLabel(i.name, i.args);
      const path = (i.args as { path?: unknown } | undefined)?.path;
      const text = label === 'Changing a file' && typeof path === 'string' && path.startsWith('docs/') ? 'Changing the document' : label;
      const state = i.status === 'done' ? 'done' : i.status === 'running' || i.status === 'waiting' || i.status === 'paused' ? 'now' : 'failed';
      const last = steps.at(-1);
      if (last && last.text === text) { last.state = state; continue; }
      steps.push({ id: i.id, text, state });
    }
  }
  const said = [...turn].reverse().find((i) => i.kind === 'assistant' && i.text.trim());
  const error = turn.find((i) => i.kind === 'error');
  return {
    asked: short(splitSteps(user.text).shown), steps: steps.slice(-6),
    answer: said?.kind === 'assistant' ? said.text : '',
    problem: error?.kind === 'error' ? error.text : null,
    changed: turn.some((i) => i.kind === 'tool' && i.status === 'done' && CHANGES.test(i.name)),
  };
}
