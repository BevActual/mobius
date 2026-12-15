import { describe, expect, it } from 'vitest';
import type { ConversationInfo, ProjectInfo } from '@mobius/shared';
import { spaceOnHome, progressOf, projectSummary, projectThreads, ruleApps, statusName, targetLine, threadLine, updateDue, UPDATE_EVERY_MS, priorityName, milestoneLine, dayOf } from './projects-view';

const NOW = Date.UTC(2026, 10, 12, 12, 0);
const MIN = 60_000;
const talk = (id: string, ago: number, extra: Partial<ConversationInfo> = {}): ConversationInfo => ({ id, title: id, updated_ms: NOW - ago, messages: 4, activity: 'idle', waiting: 0, ...extra });
const project = (threads: string[], rules: ProjectInfo['rules'] = {}): ProjectInfo => ({ id: 'p', name: 'Kestrel', rules, threads });

describe('a project page', () => {
  it('lists its threads newest first, and keeps ones the window does not know yet', () => {
    const rows = projectThreads(project(['a', 'b', 'c']), [talk('a', 60 * MIN), talk('b', 5 * MIN)]);
    expect(rows.map((r) => r.id)).toEqual(['b', 'a', 'c']);
    expect(rows[2]!.info).toBeUndefined();
  });

  it('says under each thread how much is in it and when it last moved', () => {
    expect(threadLine(talk('a', 12 * MIN, { messages: 14 }), NOW)).toBe('14 messages · 12 min ago');
    expect(threadLine(talk('a', 2 * MIN, { messages: 1 }), NOW)).toBe('1 message · 2 min ago');
    expect(threadLine(undefined, NOW)).toBe('Not started');
  });

  it('opens with one line: threads, what was made, what waits on you, and when it last moved', () => {
    const p = project(['a', 'b']);
    const talks = [talk('a', 12 * MIN, { waiting: 1 }), talk('b', 3 * 60 * MIN)];
    expect(projectSummary(p, talks, 4, NOW)).toBe('2 threads · 4 made · 1 waiting on you · updated 12 min ago');
    expect(projectSummary(project([]), [], 0, NOW)).toBe('No threads yet');
    expect(projectSummary(project(['a']), [talk('a', 30 * 60 * MIN)], 0, NOW)).toBe('1 thread · updated yesterday');
  });

  it('lists rules for the apps added from Abilities, and any app that already has a rule of its own', () => {
    const installed = (id: string) => ['notes', 'mail'].includes(id);
    expect(ruleApps(['notes', 'docs', 'mail', 'video'], { video: 'ask' }, installed)).toEqual(['notes', 'mail', 'video']);
  });
});

describe('a project’s status, target and progress', () => {
  it('names the status, counts progress from the task list, and says when the target has passed', () => {
    expect(statusName('started')).toBe('In progress');
    expect(statusName(undefined)).toBe('No status');
    expect(progressOf({ open: 5, done: 3 })).toEqual({ done: 3, total: 8, percent: 38 });
    expect(progressOf({ open: 0, done: 0 })).toEqual({ done: 0, total: 0, percent: 0 });
    expect(progressOf(undefined)).toBeNull();
    const now = new Date(2026, 10, 26, 15, 0);
    expect(targetLine('2026-11-26', 'started', now)).toEqual({ text: 'Today', late: false });
    expect(targetLine('2026-11-27', 'started', now)).toEqual({ text: 'Tomorrow', late: false });
    expect(targetLine('2026-12-04', 'started', now)).toEqual({ text: 'Dec 4', late: false });
    expect(targetLine('2027-01-15', 'planned', now)).toEqual({ text: 'Jan 15, 2027', late: false });
    expect(targetLine('2026-11-20', 'started', now)).toEqual({ text: 'Nov 20', late: true });
    expect(targetLine('2026-11-20', 'completed', now)).toEqual({ text: 'Nov 20', late: false });
    expect(targetLine(undefined, 'started', now)).toBeNull();
  });
});

describe('project updates', () => {
  const now = new Date(2026, 10, 26, 15, 0);
  it('are due a week after the last, only for work in progress', () => {
    const t = now.getTime();
    expect(updateDue({ status: 'started' }, t)).toBe(true);
    expect(updateDue({ status: 'planned' }, t)).toBe(false);
    expect(updateDue({ status: 'started', updates: [{ id: 'u', at: t - 2 * 86_400_000, health: 'on_track', text: 'x' }] }, t)).toBe(false);
    expect(updateDue({ status: 'started', updates: [{ id: 'u', at: t - UPDATE_EVERY_MS - 1, health: 'on_track', text: 'x' }] }, t)).toBe(true);
  });
  it('names priorities and says when a milestone is late', () => {
    expect(priorityName('urgent')).toBe('Urgent');
    expect(priorityName(undefined)).toBe('No priority');
    const now = new Date(2026, 10, 12);
    expect(milestoneLine({ target: '2026-11-10', done: false }, now)?.late).toBe(true);
    expect(milestoneLine({ target: '2026-11-10', done: true }, now)?.late).toBe(false);
    expect(dayOf('2026-02-30')?.getMonth()).toBe(2);
    expect(dayOf('soon')).toBeNull();
  });
});

describe('a space on Home', () => {
  it('says where its goal stands, and lists its things, its threads newest first and its links', () => {
    const now = new Date(2026, 10, 12, 12);
    const p: ProjectInfo = { id: 'p1', name: 'Lisbon offsite', rules: {}, threads: ['a', 'b'], status: 'started', target: '2026-11-10',
      items: [{ id: 'i1', app: 'docs', ref: '{"app":"docs","path":"Work/Offsite plan.md"}', label: 'Offsite plan' }],
      links: [{ id: 'l1', title: 'Hotel', url: 'https://www.hotel.example/lisbon' }] };
    const got = spaceOnHome(p, [talk('a', 60 * MIN, { title: 'Where to stay' }), talk('b', 5 * MIN, { title: ' ' })], now);
    expect(got.line).toBe('In progress · due Nov 10 · late');
    expect(got.late).toBe(true);
    expect(got.things.map((t) => t.label)).toEqual(['Offsite plan']);
    expect(got.threads.map((t) => t.title)).toEqual(['New chat', 'Where to stay']);
    expect(got.links[0]!.host).toBe('hotel.example');
    // A space need not have a goal: no status and no day, no line.
    const plain = spaceOnHome({ id: 'p2', name: 'Personal', rules: {}, threads: [] }, [], now);
    expect([plain.line, plain.things.length, plain.threads.length, plain.links.length]).toEqual(['', 0, 0, 0]);
    expect(spaceOnHome({ ...p, status: 'planned', target: '2026-11-13' }, [], now).line).toBe('Planned · due tomorrow');
  });
});
