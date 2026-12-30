import { expect, it } from 'vitest';
import { goneWords } from './mail-gone';

it('says a message has gone, or why it is still in Drafts', () => {
  expect(goneWords({ id: 'd1', subject: ' Harness lead time ' })).toBe('Sent “Harness lead time”');
  expect(goneWords({ id: 'd1', subject: '' })).toBe('Sent your message');
  expect(goneWords({ id: 'd1', subject: 'Packs', problem: 'The mail could not be sent: Connection error: Connection refused (os error 111)' })).toBe('“Packs” wasn’t sent: The mail server could not be reached. It’s in Drafts.');
  expect(goneWords({ id: 'd1', subject: '', problem: 'The server did not answer.' })).toBe('Your message wasn’t sent: The server did not answer. It’s in Drafts.');
});
