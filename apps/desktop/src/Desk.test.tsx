import { beforeAll, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ConversationInfo } from '@mobius/shared';
import { Desk } from './Desk';

const noop = () => {};
const chat = (over: Partial<ConversationInfo>): ConversationInfo => ({ id: 'c1', title: 'Ideas page', messages: 2, updated_ms: 0, waiting: 0, activity: 'idle', ...over } as ConversationInfo);

beforeAll(() => {
  // The desk reads Mail's follow-ups through the bridge; there is none here.
  (globalThis as { window?: unknown }).window ??= { mobius: { agent: {} } };
});

describe('what needs you, on Home', () => {
  const render = (props: Partial<Parameters<typeof Desk>[0]>) => renderToStaticMarkup(
    <Desk rows={[]} changed={new Set()} activity={null} conversations={[]} onOpenApp={noop} onOpenConversation={noop} now={new Date(2026, 10, 25, 9)} {...props} />,
  );
  it('lists what waits across apps in one place: a chat, a change not kept, suggested replies', () => {
    const html = render({ conversations: [chat({ waiting: 1 })], changed: new Set(['notes'] as const), suggested: { count: 2, onOpen: noop } });
    expect(html).toContain('aria-label="Needs you"');
    expect(html).toContain('Ideas page: needs you');
    expect(html).toContain('Notes: changed by Mobius while you were away');
    expect(html).toContain('2 suggested replies');
    // A change is said once: not again under In your apps.
    expect(html).not.toContain('aria-label="In your apps"');
  });
  it('keeps Mobius at work apart from what waits, and says nothing needs you when nothing waits', () => {
    const html = render({ conversations: [chat({ activity: 'working' })], suggested: { count: 0, onOpen: noop } });
    expect(html).not.toContain('aria-label="Needs you"');
    expect(html).toContain('aria-label="Working"');
  });
  it('lists work finished in the background with Keep all, or Done when it changed nothing', () => {
    const html = render({ background: { items: [
      { conversation: 'c-1', ask: 'Tidy my notes', at: 1, files: ['notes/A.md', 'notes/B.md'], turn: 'c-1:abc' },
      { conversation: 'c-2', ask: 'What is due Friday?', at: 2, files: [], turn: null },
    ], onOpen: noop, onKeep: noop, onDone: noop } });
    expect(html).toContain('Finished in the background · 2 changes to keep');
    expect(html).toContain('aria-label="Keep all of Tidy my notes"');
    expect(html).toContain('aria-label="Done with What is due Friday?"');
  });
  it('puts the day under Today: its events, then what is due, and says neither again under In your apps', () => {
    const event = { id: 'e1', calendar: 'c', title: 'Design review', start: '2026-11-25T13:00', end: '2026-11-25T14:00', allDay: false, location: 'Room 4' };
    const task = { key: 'task:Home:Pay rent:2026-11-25', kind: 'task' as const, app: 'tasks' as const, name: 'Pay rent', text: 'Due today · Home', go: 'Open', at: 1 };
    const html = render({ today: [event as never], rows: [{ app: 'calendar', item: 'Design review', text: '13:00' }], inbox: { items: [task], onOpen: noop, onDone: async () => true } });
    expect(html).toContain('aria-label="Today"');
    expect(html.indexOf('Design review')).toBeLessThan(html.indexOf('Pay rent'));
    expect(html).toContain('Room 4');
    expect(html).not.toContain('aria-label="Needs you"');
    expect(html).not.toContain('aria-label="In your apps"');
  });
  it('shows the first rows of a long group, with the rest behind one button; one row over is simply shown', () => {
    const chats = (n: number) => Array.from({ length: n }, (_, i) => chat({ id: `c${i}`, title: `Chat ${i}`, waiting: 1 }));
    const long = render({ conversations: chats(9) });
    expect(long).toContain('Show 4 more');
    expect(long).not.toContain('Chat 5: needs you');
    expect(render({ conversations: chats(6) })).not.toContain('Show 1 more');
  });
  it('puts notices under what needs the person and the day', () => {
    const html = render({ conversations: [chat({ waiting: 1 })], connect: { mail: true, calendar: true, onMail: noop, onCalendar: noop } });
    expect(html.indexOf('aria-label="Needs you"')).toBeLessThan(html.indexOf('aria-label="Get started"'));
  });
});
