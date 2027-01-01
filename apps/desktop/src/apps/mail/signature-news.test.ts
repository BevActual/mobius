import { expect, test } from 'vitest';
import type { Contact } from '@mobius/shared';
import { newNumber } from './signature-news';

const card = (phones: string[] = []): Contact => ({ book: 'Contacts', id: 'p', name: 'Priya Raman', emails: [], phones: phones.map((value) => ({ value, label: 'cell' })), org: '', title: '', note: '', birthday: '', addresses: [], urls: [], groups: [], photo: '', version: 'v' });

test('a number under their name that is not on the card is found, with its kind', () => {
  expect(newNumber('Hi Ana,\n\nThe parts ship Friday.\n\nThanks,\nPriya\n\nPriya Raman | Buyer\nMobile: +44 7700 900999\nFax: +44 113 496 0001', card(['+44 7700 900123']))).toEqual({ value: '+44 7700 900999', label: 'cell' });
  expect(newNumber('Best,\nPriya Raman\n(555) 010-0199', card())).toEqual({ value: '(555) 010-0199', label: 'work' });
});

test('one the card has, however it is written, is not news', () => {
  expect(newNumber('Priya Raman\nM: 07700 900 123', card(['+44 7700 900123']))).toBeNull();
});

test('other numbers, other people and quoted mail are left alone', () => {
  expect(newNumber('Hi Priya,\nCall Sam on +44 7700 900456.', card())).toBeNull();
  expect(newNumber('Order 4829137755 is on its way.\nPriya\nInvoice no 4829 1377 55\n2026-12-23 10:30:00', card())).toBeNull();
  expect(newNumber('Yes.\n\nOn Tue, Dec 22, 2026 at 9:00 AM Ana wrote:\n> Priya Raman\n> +44 7700 900999', card())).toBeNull();
  expect(newNumber('Priya Raman\nFax: +44 113 496 0001', card())).toBeNull();
});
