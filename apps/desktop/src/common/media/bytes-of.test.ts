import { expect, it } from 'vitest';
import { bytesOf } from './bytes-of';

it('gives back every byte', () => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  expect(bytesOf(Buffer.from(all).toString('base64'))).toEqual(all);
  expect(bytesOf('')).toHaveLength(0);
});
