import { describe, expect, it } from 'vitest';
import { joinBody, splitBody, tailParts } from './mail-body';

describe('a draft body: what is written, then the signature and quote Mail put under it', () => {
  const reply = '\n\n-- \nAna\nNorthway\n\nOn Sun, 8 Nov 2026, Rui <rui@example.com> wrote:\n> Hi!\n>\n> Rui';
  it('a new reply has nothing written yet, and comes back exactly as it was', () => {
    const parts = splitBody(reply);
    expect(parts.own).toBe('');
    expect(parts.tail.startsWith('-- \nAna')).toBe(true);
    expect(joinBody(parts)).toBe(reply);
  });
  it('what is written goes above, with one blank line before the signature', () => {
    expect(joinBody({ ...splitBody(reply), own: 'We are **8**.\n' })).toBe(`We are **8**.${reply}`);
  });
  it('shows the signature and folds the quote', () => {
    expect(tailParts(splitBody(reply).tail)).toEqual({ signature: 'Ana\nNorthway', quote: 'On Sun, 8 Nov 2026, Rui <rui@example.com> wrote:\n> Hi!\n>\n> Rui' });
    const fwd = splitBody('\n\nBegin forwarded message:\n\nFrom: Rui\n\nHello');
    expect(fwd).toEqual({ own: '', tail: 'Begin forwarded message:\n\nFrom: Rui\n\nHello' });
    expect(tailParts(fwd.tail)).toEqual({ signature: '', quote: 'Begin forwarded message:\n\nFrom: Rui\n\nHello' });
  });
  it('a message with none of Mail’s lines is all the person’s own', () => {
    expect(splitBody('Hi Lee,\n\nSee you Saturday.')).toEqual({ own: 'Hi Lee,\n\nSee you Saturday.', tail: '' });
    expect(joinBody({ own: 'Hi', tail: '' })).toBe('Hi');
  });
});

describe('a link’s address as typed', () => {
  it('takes a web address, a bare site, or a mail address, and nothing else', async () => {
    const { linkAddress } = await import('./MailBody');
    expect(linkAddress('https://a.example/x')).toBe('https://a.example/x');
    expect(linkAddress('example.com/list')).toBe('https://example.com/list');
    expect(linkAddress('lee@example.com')).toBe('mailto:lee@example.com');
    expect(linkAddress('javascript:alert(1)')).toBeNull();
    expect(linkAddress('two words')).toBeNull();
  });
});
