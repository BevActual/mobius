import { describe, expect, it } from 'vitest';
import { meetingKey, meetingOfKey, roomLabel, teamCallChoices } from './calendar-meeting';

const rooms = [
  { account: 'm', room: '!plans:t', name: '#plans', team: 'Northway' },
  { account: 'm', room: '!general:t', name: '#general', team: 'Northway' },
];

describe('an event’s team call', () => {
  it('goes to and from one text', () => {
    expect(meetingKey({ account: 'm', room: '!general:t' })).toBe('m !general:t');
    expect(meetingOfKey('m !general:t')).toEqual({ account: 'm', room: '!general:t' });
    expect(meetingOfKey('')).toBeNull();
    expect(meetingKey(null)).toBe('');
  });

  it('offers none, then conversations by name, keeping one that is no longer listed', () => {
    expect(teamCallChoices(rooms, '').map((c) => c.label)).toEqual(['None', '#general', '#plans']);
    expect(teamCallChoices(rooms, 'x !gone:t').at(-1)).toEqual({ value: 'x !gone:t', label: 'A team conversation' });
    expect(roomLabel(rooms, { account: 'm', room: '!general:t' })).toBe('#general · Northway');
    expect(roomLabel(rooms, { account: 'm', room: '!gone:t' })).toBe('a team conversation');
  });
});
