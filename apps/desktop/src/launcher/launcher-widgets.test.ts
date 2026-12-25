import type { CalendarEvent, MailMessage, UsageRow } from '@mobius/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLocaleForTests } from '../common/time/dates';
import { launcherWidgets, moveWidget, settleWidgets, untilLabel, WIDGETS, type WidgetSources } from './launcher-widgets';

// Thursday 12 November 2026, 9:30.
const now = new Date(2026, 10, 12, 9, 30);
const none: WidgetSources = { events: [], dueToday: [], mail: [], unread: 0, usage: [] };
const all = settleWidgets([]);
const event = (title: string, start: string, end: string, allDay = false): CalendarEvent => ({ id: title, calendar: 'Home', title, start, end, allDay, location: '', notes: '', repeats: false });
const mail = (id: string, name: string, dateMs: number, seen = false): MailMessage => ({ id, account: 'a', box: 'inbox', uid: 1, from: { name, email: `${name}@x.org` }, to: [], cc: [], subject: 's', dateMs, seen, flagged: false, preview: '', category: 'primary', attachments: [] });
const usage = (input: number, output: number, costUsd: number | null, requests = 1, gateway = 'openai'): UsageRow => ({ day: '2026-11-12', gateway, model: 'm', app: 'agent', kind: 'chat', requests, inputTokens: input, outputTokens: output, costUsd });

describe('launcher widgets', () => {
  beforeEach(() => setLocaleForTests('en-GB'));
  afterEach(() => setLocaleForTests(null));

  it('shows every widget but model usage until it is turned on, in the default order, and says so quietly when there is nothing', () => {
    expect(all.map((c) => c.id)).toEqual(WIDGETS.map((w) => w.id));
    expect(all.filter((c) => !c.on).map((c) => c.id)).toEqual(['usage']);
    const shown = launcherWidgets(all.map((c) => ({ ...c, on: true })), none, now);
    expect(shown.map((w) => [w.id, w.value, !!w.quiet])).toEqual([
      ['event', 'Nothing else today', true], ['tasks', 'All done', true], ['mail', 'Inbox clear', true], ['usage', 'No calls yet', true],
    ]);
  });

  it('keeps the chosen order, leaves out what is off, and adds a widget not chosen yet at the end', () => {
    const kept = settleWidgets([{ id: 'mail', on: true }, { id: 'event', on: false }, { id: 'mail', on: false }]);
    expect(kept).toEqual([{ id: 'mail', on: true }, { id: 'event', on: false }, { id: 'tasks', on: true }, { id: 'usage', on: false }]);
    expect(launcherWidgets(kept, none, now).map((w) => w.id)).toEqual(['mail', 'tasks']);
    expect(moveWidget(kept, 'tasks', -1).map((c) => c.id)).toEqual(['mail', 'tasks', 'event', 'usage']);
    expect(moveWidget(kept, 'mail', -1)).toEqual(kept);
  });

  it('names the next timed event, how long until it, and opens its day; one going on says until when', () => {
    const events = [event('Offsite', '2026-11-12', '2026-11-12', true), event('Done', '2026-11-12T08:00', '2026-11-12T09:00'), event('Standup', '2026-11-12T10:00', '2026-11-12T10:15')];
    const [next] = launcherWidgets([{ id: 'event', on: true }], { ...none, events }, now);
    expect(next).toMatchObject({ value: 'Standup', detail: '10:00 · in 30 min', target: { app: 'calendar', date: '2026-11-12' } });
    const [nowOn] = launcherWidgets([{ id: 'event', on: true }], { ...none, events: [event('Review', '2026-11-12T09:00', '2026-11-12T10:00')] }, now);
    expect(nowOn?.detail).toBe('Now · until 10:00');
    expect(untilLabel(80 * 60_000)).toBe('in 1 hr 20 min');
    expect(untilLabel(120 * 60_000)).toBe('in 2 hr');
  });

  it('counts tasks due and unread mail, naming the first task and who wrote last', () => {
    const task = (text: string) => ({ list: 'Work', task: { id: text, text, done: false } as never });
    const shown = launcherWidgets(all, { ...none, dueToday: [task('Send the deck'), task('Call Sam')], mail: [mail('1', 'Ada', 1), mail('2', 'Lin', 5), mail('3', 'Old', 9, true)], unread: 2 }, now);
    expect(shown.find((w) => w.id === 'tasks')).toMatchObject({ value: '2 tasks', detail: 'Send the deck', target: { app: 'tasks', list: 'Work' } });
    expect(shown.find((w) => w.id === 'mail')).toMatchObject({ value: '2 messages', detail: 'Last from Lin', target: { app: 'mail', id: '2' } });
  });

  it('adds up the tokens and cost of model calls today, and leaves usage out while it is still being read', () => {
    const [w] = launcherWidgets([{ id: 'usage', on: true }], { ...none, usage: [usage(40_000, 2_500, 0.31, 3), usage(1_000, 500, 0.11, 1)] }, now);
    expect(w).toMatchObject({ value: '44K tokens', detail: '$0.42 · 4 calls' });
    const [plan] = launcherWidgets([{ id: 'usage', on: true }], { ...none, usage: [usage(900, 100, null, 1, 'claude-code')] }, now);
    expect(plan?.detail).toBe('Plan · 1 call');
    expect(launcherWidgets([{ id: 'usage', on: true }], { ...none, usage: undefined }, now)).toEqual([]);
  });
});
