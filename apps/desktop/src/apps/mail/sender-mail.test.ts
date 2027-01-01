import { expect, it } from 'vitest';
import type { MailMessage } from '@mobius/shared';
import { senderMail } from './sender-mail';

it('says how much came from a sender before a message, and when they were last written to', () => {
  const mail = (id: string, box: string, from: string, to: string, dateMs: number) => ({ id, box, from: { name: '', email: from }, to: [{ name: '', email: to }], dateMs }) as unknown as MailMessage;
  const all = [mail('1', 'inbox', 'Ana@x.org', 'me@x.org', 1), mail('2', 'sent', 'me@x.org', 'ana@x.org', 2), mail('3', 'inbox', 'ana@x.org', 'me@x.org', 3), mail('4', 'inbox', 'ana@x.org', 'me@x.org', 4)];
  expect(senderMail(all, 'ana@x.org ', '3')).toEqual({ earlier: 1, wrote: 2 });
  expect(senderMail(all, 'bo@x.org', '9')).toEqual({ earlier: 0, wrote: null });
});
