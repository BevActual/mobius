import { describe, expect, it } from 'vitest';
import type { MailContent, MailMessage } from '@mobius/shared';
import { forwarded, inBox, quoted, replyAllTo, withPeople, withSignature } from './useMail';

const person = (name: string, email: string) => ({ name, email });
const RUI: MailContent = {
  id: 'a/inbox/7', from: person('Rui Almeida', 'rui@example.com'), to: [person('Ana', 'ana@example.com'), person('Bea', 'bea@example.com')],
  cc: [person('', 'rui@example.com'), person('Caro', 'caro@example.com')], subject: 'Terrace', dateMs: Date.UTC(2026, 10, 8, 9, 2),
  text: 'Hi!\n\nEight on the 13th?\n\nRui\n\n', html: null, attachments: [],
};

describe('replies and forwards', () => {
  it('quotes the message under room to write, line by line', () => {
    const body = quoted(RUI);
    expect(body.startsWith('\n\nOn ')).toBe(true);
    expect(body).toContain('Rui Almeida <rui@example.com> wrote:\n> Hi!\n>\n> Eight on the 13th?\n>\n> Rui');
    expect(body.endsWith('> Rui')).toBe(true);
  });
  it('Reply all on a reply already begun adds only the people it leaves out', () => {
    const begun = { id: 'd1', account: 'a', to: 'Rui <RUI@example.com>', cc: 'caro@example.com', subject: 'Re: Terrace', body: 'Yes', replyTo: RUI.id, by: 'you' as const, why: '', updatedMs: 1 };
    expect(withPeople(begun, replyAllTo(RUI, ['ana@example.com'])).cc).toBe('caro@example.com, bea@example.com');
    expect(withPeople(begun, { to: 'rui@example.com', cc: '' })).toBe(begun);
  });
  it('Reply all writes to the sender, copies everyone else once, and leaves you out', () => {
    expect(replyAllTo(RUI, ['ANA@example.com'])).toEqual({ to: 'rui@example.com', cc: 'bea@example.com, caro@example.com' });
  });
  it('Reply all to your own message still has someone to write to', () => {
    expect(replyAllTo({ ...RUI, from: person('Ana', 'ana@example.com'), to: [], cc: [] }, ['ana@example.com']).to).toBe('ana@example.com');
  });
  it('a forward carries who it was from, to whom, and the text', () => {
    const body = forwarded(RUI);
    expect(body).toContain('Begin forwarded message:\n\nFrom: Rui Almeida <rui@example.com>\nSubject: Terrace');
    expect(body).toContain('To: Ana <ana@example.com>, Bea <bea@example.com>');
    expect(body).toContain('Cc: rui@example.com, Caro <caro@example.com>');
    expect(body.endsWith('Rui')).toBe(true);
  });
});

describe('mailboxes', () => {
  const m = (id: string, more: Partial<MailMessage>): MailMessage => ({ id, account: 'a', box: 'inbox', uid: 1, from: person('', 'x@y.z'), to: [], cc: [], subject: id, dateMs: 0, seen: true, flagged: false, preview: '', category: 'primary', attachments: [], ...more });
  const all = [m('plain', {}), m('flagged', { flagged: true }), m('archived', { archived: true }), m('sent-flagged', { box: 'sent', flagged: true }), m('sent-archived', { box: 'sent', archived: true })];
  it('Flagged holds flagged mail from Inbox, Archive and Sent', () => {
    expect(inBox('flagged', all).map((x) => x.id)).toEqual(['flagged', 'sent-flagged']);
  });
  it('Later holds what is put off, soonest back first; Other is everything but Important', () => {
    const now = 1_000;
    const later = [m('back-soon', { laterMs: 2_000 }), m('back-later', { laterMs: 5_000 }), m('due', { laterMs: 500 }), m('sorted', { category: 'updates' })];
    expect(inBox('later', later, 'all', now).map((x) => x.id)).toEqual(['back-soon', 'back-later']);
    expect(inBox('inbox', later, 'other', now).map((x) => x.id)).toEqual(['sorted']);
  });
  it('Archive holds archived inbox mail only', () => {
    expect(inBox('archive', all).map((x) => x.id)).toEqual(['archived']);
  });
});

describe('a signature', () => {
  it('goes under where the person writes and above a quoted message', () => {
    expect(withSignature('', 'Ana')).toBe('\n\n-- \nAna');
    expect(withSignature('\n\nOn Mon, Sam wrote:\n> hi', ' Ana\nNorthway \n')).toBe('\n\n-- \nAna\nNorthway\n\nOn Mon, Sam wrote:\n> hi');
  });
  it('adds nothing when the account has none', () => {
    expect(withSignature('\n\nquoted', '')).toBe('\n\nquoted');
    expect(withSignature('', undefined)).toBe('');
  });
});
