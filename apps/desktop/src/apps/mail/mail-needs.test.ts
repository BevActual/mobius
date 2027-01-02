import { describe, expect, it } from 'vitest';
import type { MailDraft, MailMessage } from '@mobius/shared';
import { asksFirst, foldedOf, nothingIn, sentIn, withAsks } from './mail-needs';
import { threads } from './mail-threads';

const mail = (id: string, more: Partial<MailMessage> = {}): MailMessage => ({ id, account: 'a', box: 'inbox', uid: 1, from: { name: id, email: `${id}@example.com` }, to: [], cc: [], subject: id, dateMs: 10, seen: true, flagged: false, preview: '', category: 'primary', attachments: [], messageId: `<${id}>`, ...more });
const draft = (replyTo: string, more: Partial<MailDraft> = {}): MailDraft => ({ id: `d-${replyTo}`, account: 'a', to: '', cc: '', subject: '', body: '', replyTo, by: 'mobius', why: '', updatedMs: 1, ...more });

describe('what needs an answer', () => {
  const ana = mail('ana', { dateMs: 30 }), rui = mail('rui', { dateMs: 20, needsReply: true }), shop = mail('shop', { category: 'transactions', dateMs: 5 });
  const order = (list: MailMessage[], drafts: MailDraft[], sent: MailMessage[] = []) => { const got = asksFirst(threads(list), drafts, sentIn(sent)); return [got.asks, ...got.rows.map((t) => t.key)]; };
  it('comes first: what a kept plan said, and what a reply is written to', () => {
    expect(order([ana, rui], [])).toEqual([1, 'rui', 'ana']);
    expect(order([ana, mail('bo')], [draft('bo')])).toEqual([1, 'bo', 'ana']);
  });
  it('is nothing Mail does not know', () => { expect(order([ana, mail('q', { preview: 'Can you come?' })], [])).toEqual([0, 'ana', 'q']); });
  it('ends with an answer, from here or anywhere, and starts again with newer mail', () => {
    const sent = mail('s', { box: 'sent', dateMs: 25, references: ['<rui>'] });
    expect(order([ana, rui], [], [sent])[0]).toBe(0);
    expect(order([ana, { ...rui, dateMs: 26 }], [], [sent])[0]).toBe(1);
    expect(order([ana], [draft('ana', { by: 'you', sendAtMs: 99 })])[0]).toBe(0);
  });
  it('is found wherever it is in the inbox', () => {
    expect(withAsks([ana], [ana, shop], [draft('shop')], new Map()).map((m) => m.id)).toEqual(['ana', 'shop']);
    expect(withAsks([ana], [ana, shop], [], new Map()).map((m) => m.id)).toEqual(['ana']);
  });
});

it('with email sorted as it arrives, what holds nothing to do stands apart, and a move of your own is followed', () => {
  const sort = (id: string, group: 'reply' | 'later' | 'archive', by: 'here' | 'you', over: Partial<MailMessage> = {}) => mail(id, { sorted: { group, by }, needsReply: group === 'reply', dateMs: 5, ...over });
  const news = sort('news', 'archive', 'here', { category: 'updates' }), sale = sort('sale', 'archive', 'here'), ask = sort('ask', 'reply', 'you'), fine = sort('fine', 'later', 'here');
  const all = [news, sale, ask, fine], list = withAsks([sale, ask, fine], all, [], new Map(), nothingIn(all));
  const got = asksFirst(threads(list), [], new Map([[threads([ask])[0]!.key, 9]]));
  expect([got.asks, got.rows.map((t) => t.latest.id), got.nothing.map((t) => t.latest.id).sort()]).toEqual([1, ['ask', 'fine'], ['news', 'sale']]);
});

it('the rest is a row for each split of your own, and for each label with mail that no split took', () => {
  const shop = mail('shop', { category: 'transactions', seen: false }), news = mail('news', { category: 'updates' });
  expect(foldedOf([shop, news], [{ name: 'Shops' }, { name: 'Empty' }], [[shop], []])).toEqual([
    { split: 'Shops', faces: [shop.from], unread: 1 }, { split: 'Empty', faces: [], unread: 0 }, { label: 'updates', faces: [news.from], unread: 0 }]);
});
