import { describe, expect, it } from 'vitest';
import { draftOf, emptyRule, ruleLine, ruleOf, ruleReady } from './MailRules';

describe('Mail rules in the window', () => {
  it('is ready to keep with something to look for and something to do', () => {
    expect(ruleReady(emptyRule({ from: 'rui@' }))).toBe(false);
    expect(ruleReady(emptyRule({ read: true }))).toBe(false);
    expect(ruleReady(emptyRule({ from: ' rui@ ', read: true }))).toBe(true);
    expect(ruleReady(emptyRule({ list: true, category: 'updates' }))).toBe(true);
  });

  it('goes to Mail and comes back as the same form, with delete winning over archive', () => {
    const d = emptyRule({ id: 'r1', name: ' News ', from: ' design.example ', list: true, category: 'updates', archive: true, trash: true });
    const rule = ruleOf(d);
    expect(rule).toEqual({ id: 'r1', name: 'News', on: true, when: { from: 'design.example', to: '', subject: '', words: '', list: true }, then: { category: 'updates', read: false, flag: false, archive: false, trash: true } });
    expect(draftOf({ id: 'r1', name: 'News', on: true, when: rule.when!, then: rule.then! })).toEqual({ ...d, name: 'News', from: 'design.example', archive: false });
  });

  it('says what a rule does in a line', () => {
    expect(ruleLine({ id: 'r', name: 'n', on: true, when: { from: 'rui@example.com', words: 'invoice', list: true }, then: { category: 'transactions', read: true, archive: true } }))
      .toBe('From rui@example.com, mentions “invoice”, from a mailing list: to Transactions, mark read, archive');
  });
});
