import { expect, it } from 'vitest';
import { goneWords, serverWords } from './mail-gone';

it('says a message has gone, or why it is still in Drafts', () => {
  expect(goneWords({ id: 'd1', subject: ' Harness lead time ' })).toBe('Sent “Harness lead time”');
  expect(goneWords({ id: 'd1', subject: '' })).toBe('Sent your message');
  expect(goneWords({ id: 'd1', subject: 'Packs', problem: 'The mail could not be sent: Connection error: Connection refused (os error 111)' })).toBe('“Packs” wasn’t sent: The mail server could not be reached. It’s in Drafts.');
  expect(goneWords({ id: 'd1', subject: '', problem: 'The server did not answer.' })).toBe('Your message wasn’t sent: The server did not answer. It’s in Drafts.');
});

it('says a server’s refusal plainly and keeps its own words for Details', () => {
  const why = (said: string) => goneWords({ id: 'd1', subject: 'Packs', problem: `The mail could not be sent: ${said}` });
  expect(why('response error: incomplete response')).toBe('“Packs” wasn’t sent: The mail server stopped answering. It’s in Drafts.');
  expect(why('permanent error (535): 5.7.8 Username and Password not accepted')).toContain('did not take the account’s password');
  expect(why('permanent error (550): 5.1.1 The email account does not exist')).toContain('does not know an address it goes to');
  expect(why('permanent error (554): 5.7.1 Policy 81')).toContain('The mail server did not take it.');
  expect(serverWords('The mail could not be sent: response error: incomplete response')).toBe('response error: incomplete response');
  expect(serverWords('The server did not answer.')).toBeUndefined();
});
