import { describe, expect, it } from 'vitest';
import type { ChatMessage, FoundEntry } from '@mobius/shared';
import { fileAsked, offerFor, waiting } from './messages-do';

const NOW = new Date(2026, 11, 28, 12, 0); // a Monday
const msg = (id: string, text: string, more: Partial<ChatMessage> & { me?: boolean } = {}): ChatMessage => ({ id, channel: 'c', author: { id: more.me ? 'me' : 'p', name: more.me ? 'Ana Ruiz' : 'Priya Nair', ...(more.me ? { me: true } : {}) }, text, at: more.at ?? NOW.getTime() - 60_000 });
const file = (path: string, title?: string): FoundEntry => ({ path, name: path.split('/').pop()!, type: 'file', ...(title ? { title } : {}) } as FoundEntry);

describe('messages that wait on the person', () => {
  it('are the newest to them that they have not answered', () => {
    const list = [msg('1', 'Lunch?'), msg('2', 'Yes', { me: true }), msg('3', 'a'), msg('4', 'b'), msg('5', 'c')];
    expect(waiting(list, 'direct', 'Ana Ruiz', NOW.getTime()).map((m) => m.id)).toEqual(['4', '5']);
    expect(waiting(list.slice(0, 2), 'direct', 'Ana Ruiz', NOW.getTime())).toEqual([]);
  });
  it('in a room are only the ones that name them, and an old one asks no more', () => {
    const list = [msg('1', 'Can someone send it?'), msg('2', '@Ana can you send it?'), msg('0', '@Ana?', { at: NOW.getTime() - 5 * 86_400_000 })];
    expect(waiting(list, 'channel', 'Ana Ruiz', NOW.getTime()).map((m) => m.id)).toEqual(['2']);
  });
});

describe('what is offered', () => {
  const sheet = file('docs/Kestrel/Torque spec sheet.md', 'Torque spec sheet');
  it('is the file asked for and a task for its day', () => {
    const o = offerFor('@Ana can you send the torque spec sheet by Thursday?', NOW, [file('docs/Plan.md', 'Plan'), sheet], NOW)!;
    expect(o.file).toBe(sheet);
    expect(o.task).toMatchObject({ due: '2026-12-31', label: 'Task for Thursday' });
    expect(o.ask).toBeUndefined();
  });
  it('says a reminder only when there is a time to give one at', () => {
    expect(offerFor('Please finish it by Thursday at 3pm', NOW, [], NOW)!.task!.label).toMatch(/^Remind me Thursday at 3/);
  });
  it('is a look at the calendar for a time', () => {
    expect(offerFor('Can you do 3pm tomorrow?', NOW, [], NOW)!.ask).toBeTruthy();
  });
  it('is nothing for words that ask for nothing', () => {
    expect(offerFor('Axion confirmed the motor ships Friday.', NOW, [sheet], NOW)).toBeNull();
    expect(offerFor('The torque spec sheet looks right', NOW, [sheet], NOW)).toBeNull();
  });
  it('never guesses a file from part of its name or a plain word', () => {
    expect(fileAsked('Can you send the torque numbers?', [sheet])).toBeUndefined();
    expect(fileAsked('Can you send me the notes?', [file('notes/Notes.md', 'Notes')])).toBeUndefined();
  });
});
