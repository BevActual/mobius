import { expect, it } from 'vitest';
import { unaddressed } from './mail-to';

it('finds the names that are no address yet', () => {
  expect(['ruth', 'lee@example.com, ruth', 'Lee Park <lee@example.com>; ana@localhost,', '"Okafor, Sam" <sam@example.com>', 'Ruth <ruth>', '', 'ruth@'].map(unaddressed)).toEqual([['ruth'], ['ruth'], [], [], ['Ruth <ruth>'], [], ['ruth@']]);
});
