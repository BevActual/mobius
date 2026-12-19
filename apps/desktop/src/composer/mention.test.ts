import { describe, expect, it } from 'vitest';
import { fileMatches, mentionQuery, withoutMention } from './mention';

describe('mentionQuery', () => {
  it('finds the @word at the caret', () => {
    expect(mentionQuery('fix @bud', 8)).toEqual({ at: 4, query: 'bud' });
    expect(mentionQuery('@', 1)).toEqual({ at: 0, query: '' });
    expect(mentionQuery('look at @Src/A', 14)).toEqual({ at: 8, query: 'src/a' });
  });
  it('is not an email, a finished word, or a word being edited', () => {
    expect(mentionQuery('mail a@b.com', 12)).toBeNull();
    expect(mentionQuery('fix @budget now', 15)).toBeNull();
    expect(mentionQuery('fix @budget', 7)).toBeNull();
    expect(mentionQuery('no at sign', 10)).toBeNull();
  });
});

describe('withoutMention', () => {
  it('takes the @word out, keeping one space', () => {
    expect(withoutMention('fix @bud', 4, 8)).toEqual({ text: 'fix', caret: 3 });
    expect(withoutMention('fix @bud please', 4, 8)).toEqual({ text: 'fix please', caret: 4 });
    expect(withoutMention('@bud', 0, 4)).toEqual({ text: '', caret: 0 });
  });
});

describe('fileMatches', () => {
  const files = ['src/budget.js', 'tests/budget.test.js', 'package.json', 'src/deep/nested/budget-old.js', 'README.md', 'src/main.js'];
  it('puts names that start with it first, shorter paths first', () => {
    expect(fileMatches(files, 'bud')).toEqual(['src/budget.js', 'tests/budget.test.js', 'src/deep/nested/budget-old.js']);
  });
  it('then names and paths that hold it', () => {
    expect(fileMatches(files, 'test')).toEqual(['tests/budget.test.js']);
    expect(fileMatches(files, 'src/')).toEqual(['src/main.js', 'src/budget.js', 'src/deep/nested/budget-old.js']);
  });
  it('lists the top files with nothing typed, at most the limit', () => {
    expect(fileMatches(files, '', 3)).toEqual(['README.md', 'package.json', 'src/main.js']);
  });
});
