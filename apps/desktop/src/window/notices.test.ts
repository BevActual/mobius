import { describe, expect, it } from 'vitest';
import type { ChatChannel, MailMessage } from '@mobius/shared';
import { mailSaid, messagesSaid } from './notices';

const mail = (id: string, name: string, over: Partial<MailMessage> = {}) => ({ id, from: { name, email: `${name.toLowerCase()}@example.com` }, seen: false, subject: 'A secret', ...over }) as MailMessage;
const channel = (id: string, unread: number, over: Partial<ChatChannel> = {}): ChatChannel => ({ id, account: 'a', name: id, kind: 'channel', unread, mentions: 0, said: { text: 'A secret' }, ...over });

describe('what Mail and Messages say while Mobius is in the background', () => {
  it('names who wrote, never what, and only what came since', () => {
    const inbox = [mail('1', 'Ana'), mail('2', 'Lee'), mail('3', 'Shop'), mail('4', 'Ana', { seen: true })];
    expect(mailSaid(inbox, null, null)).toBeNull();
    expect(mailSaid(inbox, new Set(['2', '3']), null)).toEqual({ title: 'Ana', body: 'New mail' });
    expect(mailSaid(inbox, new Set(), new Set(['ana@example.com', 'lee@example.com']))).toEqual({ title: '2 new emails', body: 'From Ana and Lee' });
    expect(mailSaid(inbox, new Set(), null)).toEqual({ title: '3 new emails', body: 'From Ana, Lee and 1 more' });
    expect(mailSaid(inbox, new Set(['1', '2', '3']), null)).toBeNull();
  });

  it('counts a conversation when it has more unread than before, unless it is muted or the last words are your own', () => {
    const before = new Map([['a/team', { unread: 1, mentions: 0 }], ['a/ops', { unread: 0, mentions: 0 }], ['a/Lee', { unread: 0, mentions: 0 }]]);
    const now = [channel('team', 1), channel('ops', 2), channel('Lee', 1, { kind: 'direct' }), channel('new', 4)];
    expect(messagesSaid(now, before, [], false)).toEqual({ title: 'New messages', body: 'In ops and Lee' });
    expect(messagesSaid(now, before, ['a/ops'], false)).toEqual({ title: 'Lee', body: 'New message' });
    expect(messagesSaid(now, before, [], true)).toEqual({ title: 'Lee', body: 'New message' });
    expect(messagesSaid([channel('ops', 2, { mentions: 1 })], before, [], true)).toEqual({ title: 'ops', body: 'New message' });
    expect(messagesSaid([channel('ops', 2, { said: { me: true, text: '' } })], before, [], false)).toBeNull();
  });
});
