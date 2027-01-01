import type { ApprovalModeChoice, LivePlan, LiveStep } from '@mobius/shared';
import { appName } from '../apps';
import { changeTarget, programName, toolTarget } from '../common/work/actions';
import type { HubTarget } from '../common/work/search-hub';
import { appOfTool } from '../mobius/activity';
import { askTurn, turnStart, turnSteps } from '../mobius/ask-steps';
import type { Item } from '../mobius/conversation';

/** The most steps the open bar shows of a long job: the one it is on, two before it, and what comes next. */
export const PLAN_SHOWS = 6;

/** What Mobius is told it may do in this chat: how it asks, and whether the person turned Run everything on here. */
export interface PlanAsks { mode: ApprovalModeChoice; everything: boolean }

/** What the open Live bar shows of the job in hand, and what its step is using, to open. */
export interface LivePlanHandle { view: LivePlan; using: HubTarget | null }

const SENDS = /^(?:then |and |finally )?(?:send|email|invite|reply to|pay|buy|order)\b/i;
/**
 * Whether a step still to come will ask first. Only what is certain is said: it sends or pays, and the person is asked
 * before every such step. Under Auto and Run everything some go ahead, so there nothing is promised.
 */
export const asksFirst = (step: string, { mode, everything }: PlanAsks): boolean => !everything && (mode === 'manual' || mode === 'propose') && SENDS.test(step.trim());

const last = (path: string) => path.replace(/\\/g, '/').split('/').pop() ?? '';
const titleOf = (t: HubTarget): string => 'title' in t ? t.title : 'workbook' in t ? t.workbook : 'list' in t && t.list ? t.list : 'path' in t ? last(t.path) : 'name' in t ? t.name : '';

/** The thing the running step has in hand: a file, a list, a website, a program. Null when its tool names none. */
function usingOf(turn: readonly Item[]): { using: NonNullable<LiveStep['using']>; target: HubTarget | null } | null {
  // What was used before the plan last moved on belongs to the step before.
  const since = turn.findLastIndex((i) => i.kind === 'tool' && i.name === 'todo.write');
  const tool = turn.slice(since + 1).findLast((i) => i.kind === 'tool' && i.status !== 'failed' && i.status !== 'declined' && i.status !== 'cancelled');
  if (tool?.kind !== 'tool') return null;
  const args = (tool.args && typeof tool.args === 'object' ? tool.args : {}) as Record<string, unknown>;
  const s = (key: string) => (typeof args[key] === 'string' ? (args[key] as string).trim() : '');
  const program = tool.name.startsWith('computer.') ? s('app') : '';
  if (program) return { using: { app: null, name: programName(program), opens: false }, target: null };
  const path = s('path');
  const target = toolTarget(tool.name, args) ?? (path ? changeTarget(path) : null);
  const app = target && target.app !== 'agent' && target.app !== 'open' ? target.app : appOfTool(tool.name, args);
  let site = '';
  if (tool.name.startsWith('browser.') || tool.name.startsWith('web.')) try { site = new URL(s('url')).hostname.replace(/^www\./, ''); } catch { /* No address. */ }
  const name = site || (target && titleOf(target)) || last(path) || (app ? appName(app) : '');
  return name ? { using: { app, name: name.slice(0, 60), opens: !!target }, target } : null;
}

/** The running job's steps for the open bar, or null when it has none yet. */
export function livePlan(items: readonly Item[], busy: boolean, asks: PlanAsks): LivePlanHandle | null {
  const asked = busy ? askTurn(items, busy)?.asked : undefined;
  if (asked === undefined) return null;
  const turn = items.slice(turnStart(items) + 1);
  const all = turnSteps(turn, busy);
  if (all.length === 0) return null;
  const at = all.findLastIndex((s) => s.state === 'now');
  // Between two steps the newest done is where it is.
  const here = at >= 0 ? at : all.findLastIndex((s) => s.state !== 'next');
  const from = Math.max(0, Math.min(here - 2, all.length - PLAN_SHOWS));
  const now = at >= 0 ? usingOf(turn) : null;
  const steps = all.slice(from, from + PLAN_SHOWS).map((s, i): LiveStep => ({
    text: s.text.length > 90 ? `${s.text.slice(0, 89)}…` : s.text, state: s.state,
    ...(now && from + i === at ? { using: now.using } : {}),
    ...(s.state === 'next' && asksFirst(s.text, asks) ? { asks: true } : {}),
  }));
  return { view: { asked, steps, before: from, after: Math.max(0, all.length - from - PLAN_SHOWS) }, using: now?.target ?? null };
}

/** A choice as the bar shows it: what it is, and under it why, when Mobius wrote one after a colon or a dash. */
export function choiceParts(choice: string): { name: string; note?: string } {
  const at = /: | [–—-] /.exec(choice);
  const name = at ? choice.slice(0, at.index).trim() : '';
  const note = at ? choice.slice(at.index + at[0].length).trim() : '';
  return name && note ? { name, note: `${note.charAt(0).toUpperCase()}${note.slice(1)}` } : { name: choice };
}
