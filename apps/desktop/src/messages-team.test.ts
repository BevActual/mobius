import { describe, expect, it } from 'vitest';
import type { ChatChannel } from '@mobius/shared';
import { channelNameOf, othersIn, teamName } from './messages-team';

const team = {
  me: '@pa1:team.example',
  people: [
    { account: 'a1', user: '@pa1:team.example', name: 'Ann Lee' },
    { account: 'a2', user: '@pa2:team.example', name: 'Ben Okafor' },
    { account: 'a3', user: '@pa3:team.example', name: 'Ada Wu' },
  ],
};
const room = (over: Partial<ChatChannel>): ChatChannel => ({ id: '!r:team.example', account: 'm', name: 'general', kind: 'channel', unread: 0, mentions: 0, ...over });

describe('team chat in Messages', () => {
  it('names a direct conversation by the other person’s name in the team, and leaves channels alone', () => {
    expect(teamName(room({ kind: 'direct', name: '@pa2:team.example' }), team)).toBe('Ben Okafor');
    expect(teamName(room({ kind: 'direct', name: 'Someone else' }), team)).toBe('Someone else');
    expect(teamName(room({ name: '@pa2:team.example' }), team)).toBe('@pa2:team.example');
    expect(teamName(room({ kind: 'direct', name: '@pa2:team.example' }), undefined)).toBe('@pa2:team.example');
  });

  it('offers everyone but the person themselves, by name, found by any part of it', () => {
    expect(othersIn(team).map((p) => p.name)).toEqual(['Ada Wu', 'Ben Okafor']);
    expect(othersIn(team, ' oka ').map((p) => p.name)).toEqual(['Ben Okafor']);
    expect(othersIn({ people: team.people }).length).toBe(3);
  });

  it('shapes a typed channel name the way channels are named', () => {
    expect(channelNameOf('  Design Review! ')).toBe('design-review');
    expect(channelNameOf('#launch  plans')).toBe('launch-plans');
    expect(channelNameOf('Été 2027')).toBe('été-2027');
    expect(channelNameOf('!!!')).toBe('');
  });
});
