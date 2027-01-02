import { expect, it } from 'vitest';
import { providerOf } from './MailAccounts';

it('knows the provider from an address that names it, and guesses at no other', () => {
  expect(['Dana@Gmail.com', 'a@me.com', 'a@yahoo.co.uk', 'a@yahoo.de', 'a@fastmail.fm', 'a@gmail.co', 'a@brightpine.example', 'gmail.com'].map(providerOf)).toEqual(['gmail', 'icloud', 'yahoo', 'yahoo', 'fastmail', null, null, null]);
});
