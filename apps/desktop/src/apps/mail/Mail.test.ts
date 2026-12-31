import { describe, expect, it } from 'vitest';
import { listEndLine, listEndWords, mailPlace, nameFor, splitOf, splitsFor } from './Mail';
import { inviteWhen } from './MailInvite';
import { sortSplits } from './useMail';
import type { MailMessage } from '@mobius/shared';

describe('listEndWords', () => {
  it('splits a line into the title and the line under it', () => {
    expect(listEndWords('Your inbox is empty.')).toEqual({ title: 'Your inbox is empty' });
    expect(listEndWords('No flagged mail. Flag a message to keep it here.')).toEqual({ title: 'No flagged mail', line: 'Flag a message to keep it here.' });
  });
});

describe('listEndLine', () => {
  it('says a view is empty in one plain line', () => {
    expect(listEndLine({ kind: 'box', box: 'inbox', category: 'all' }, 0, '')).toBe('Your inbox is empty.');
    expect(listEndLine({ kind: 'box', box: 'flagged', category: 'all' }, 0, '')).toBe('No flagged mail. Flag a message to keep it here.');
    expect(listEndLine({ kind: 'drafts', only: 'mobius' }, 0, '')).toBe('No suggested replies to review.');
    expect(listEndLine({ kind: 'box', box: 'inbox', category: 'all' }, 0, 'kestrel')).toBe('Nothing matches.');
  });
  it('ends a short list quietly', () => {
    expect(listEndLine({ kind: 'box', box: 'inbox', category: 'primary' }, 3, '')).toBe('That’s everything that matters.');
    expect(listEndLine({ kind: 'box', box: 'inbox', category: 'all' }, 3, '')).toBe('That’s everything in your inbox.');
    expect(listEndLine({ kind: 'waiting' }, 0, '')).toBe('Nothing waiting on a reply. Pick Remind if no reply when you send.');
    expect(listEndLine({ kind: 'box', box: 'sent', category: 'all' }, 2, '')).toBe('That’s everything in Sent.');
    expect(listEndLine({ kind: 'drafts' }, 1, '')).toBe('That’s every draft.');
  });
});

describe('the split inbox', () => {
  it('names the tab a view is, and none for labels and other boxes', () => {
    expect(splitOf({ kind: 'box', box: 'inbox', category: 'primary' })).toBe('important');
    expect(splitOf({ kind: 'box', box: 'inbox', category: 'other' })).toBe('other');
    expect(splitOf({ kind: 'waiting' })).toBe('waiting');
    expect(splitOf({ kind: 'box', box: 'inbox', category: 'updates' })).toBeNull();
    expect(splitOf({ kind: 'box', box: 'archive', category: 'all' })).toBeNull();
    expect(mailPlace({ kind: 'box', box: 'inbox', category: 'primary' })).toBe('Important');
    expect(mailPlace({ kind: 'box', box: 'archive', category: 'all' })).toBe('Done');
    expect(mailPlace({ kind: 'box', box: 'later', category: 'all' })).toBe('Later');
  });
});

describe('nameFor', () => {
  const messages = [{ from: { name: 'Priya Nair', email: 'priya@northway.example' } }] as unknown as Parameters<typeof nameFor>[1];
  it('shows the name a message from that address gave', () => {
    expect(nameFor('priya@northway.example', messages)).toBe('Priya Nair');
    expect(nameFor('Priya <PRIYA@northway.example>, sam@x.example', messages)).toBe('Priya Nair');
  });
  it('falls back to the name in the address, then the address', () => {
    expect(nameFor('"Sam Okafor" <sam@x.example>', messages)).toBe('Sam Okafor');
    expect(nameFor('sam@x.example', messages)).toBe('sam@x.example');
  });
});

describe('own split tabs', () => {
  const m = (id: string, seen: boolean, category: MailMessage['category']) => ({ id, seen, category }) as MailMessage;
  it('sit between Important and Waiting, and name the list', () => {
    expect(splitsFor([{ name: 'GitHub', query: 'from:github.com' }]).map((x) => x.label)).toEqual(['Important', 'GitHub', 'Waiting', 'Other']);
    expect(splitOf({ kind: 'box', box: 'inbox', category: 'all', split: 'GitHub' })).toBe('own:GitHub');
    expect(mailPlace({ kind: 'box', box: 'inbox', category: 'all', split: 'GitHub' })).toBe('GitHub');
  });
  it('take each message once, the first split first, and count what they take out of Important and Other', () => {
    const { taken, counts } = sortSplits([{ name: 'A', query: 'a' }, { name: 'B', query: 'b' }], [[m('1', false, 'primary'), m('2', true, 'primary')], [m('1', false, 'primary'), m('3', false, 'updates')]]);
    expect([...taken].sort()).toEqual(['1', '2', '3']);
    expect(counts).toEqual({ each: { A: 1, B: 1 }, primary: 1, other: 1 });
  });
});

describe('invitations', () => {
  it('say when in words', () => {
    expect(inviteWhen('2026-11-12T14:00', '2026-11-12T15:00')).toMatch(/Nov.*12.*2:00 PM to 3:00 PM|12.*Nov.*14:00 to 15:00/);
    expect(inviteWhen('2026-11-12', '2026-11-13')).not.toContain(' to ');
    expect(inviteWhen('2026-11-12', '2026-11-14')).toContain(' to ');
  });
});
