import { describe, expect, it } from 'vitest';
import { fillSnippet, firstPerson, putAt, readSnippets, withSnippet, withoutSnippet } from './mail-snippets';

describe('mail snippets', () => {
  it('reads what is kept, A to Z, leaving out empty and repeated names', () => {
    expect(readSnippets(JSON.stringify([{ name: 'Thanks', body: 'Thank you!' }, { name: 'directions', body: 'Take the 28.' }, { name: 'thanks', body: 'x' }, { name: '', body: 'y' }, 3]))).toEqual([
      { name: 'directions', body: 'Take the 28.' }, { name: 'Thanks', body: 'Thank you!' },
    ]);
    expect(readSnippets('not json')).toEqual([]);
  });
  it('replaces one of the same name, renames, and removes', () => {
    let list = withSnippet([], { name: 'Thanks', body: 'a' });
    list = withSnippet(list, { name: 'thanks', body: 'b' });
    expect(list).toEqual([{ name: 'thanks', body: 'b' }]);
    list = withSnippet(list, { name: 'Thank you', body: 'c' }, 'thanks');
    expect(list).toEqual([{ name: 'Thank you', body: 'c' }]);
    expect(withoutSnippet(list, 'Thank you')).toEqual([]);
  });
  it('fills the first person in To', () => {
    expect(firstPerson('"Sam Okafor" <sam@veltro.it>, lena@x.com')).toEqual({ name: 'Sam Okafor', first: 'Sam' });
    expect(firstPerson('lena.marsh@x.com')).toEqual({ name: 'Lena Marsh', first: 'Lena' });
    expect(fillSnippet('Hi {first name}, ({Name})', 'Sam Okafor <sam@veltro.it>')).toBe('Hi Sam, (Sam Okafor)');
    expect(fillSnippet('Hi {first name},', '')).toBe('Hi,');
  });
  it('puts text at the caret', () => {
    expect(putAt('Hello world', 6, 11, 'there')).toEqual({ text: 'Hello there', caret: 11 });
    expect(putAt('', 3, 3, 'x')).toEqual({ text: 'x', caret: 1 });
  });
});
