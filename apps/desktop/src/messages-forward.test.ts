import { describe, expect, it } from 'vitest';
import type { ChatChannel, ChatMessage } from '@mobius/shared';
import { forwardChoices, forwardedText } from './messages-forward';

const channel = (id: string, name: string, last?: number): ChatChannel => ({ id, account: 'w', name, kind: 'channel', unread: 0, mentions: 0, ...(last ? { last } : {}) });

describe('forwarding a message', () => {
  it('says who wrote it and quotes every line', () => {
    const m: ChatMessage = { id: '1', channel: 'ops', author: { id: 'mia', name: 'Mia Hart' }, text: 'Two things:\n\nthe plate and the bracket ', at: 1 };
    expect(forwardedText(m)).toBe('Mia Hart wrote:\n> Two things:\n>\n> the plate and the bracket\n');
  });
  it('lists the latest conversations first, and finds one by part of its name', () => {
    const all = [channel('a', 'general', 5), channel('b', 'Ruth Ellis', 9), channel('c', 'random')];
    expect(forwardChoices(all, '').map((c) => c.id)).toEqual(['b', 'a', 'c']);
    expect(forwardChoices(all, ' RAN ').map((c) => c.id)).toEqual(['c']);
  });
});
