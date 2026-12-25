import { describe, expect, it } from 'vitest';
import { askWhy, lessonSource, lessonText } from './review-learn';

describe('what Mobius remembers after a Discard', () => {
  it('ties a reason to the app it was given in, as one tidy line', () => {
    expect(lessonText('Docs', '  too formal.  ')).toBe('In Docs: too formal');
    expect(lessonText('Slides', 'Keep my   headings\n as they are')).toBe('In Slides: keep my headings as they are');
  });
  it('keeps a reason about every app, or one that names its app, as written', () => {
    expect(lessonText('Mail', 'never sign off with Cheers')).toBe('Never sign off with Cheers');
    expect(lessonText('Docs', 'docs should use British spelling')).toBe('Docs should use British spelling');
    expect(lessonText('', 'shorter please')).toBe('Shorter please');
  });
  it('keeps nothing for an empty reason, and cuts a long one', () => {
    expect(lessonText('Docs', '   ')).toBe('');
    const long = lessonText('Docs', 'word '.repeat(100));
    expect(long.length).toBeLessThanOrEqual(280);
    expect(long.endsWith('…')).toBe(true);
  });
  it('says where it came from, and asks by default', () => {
    expect(lessonSource('Docs')).toBe('a Discard in Docs');
    expect(lessonSource('')).toBe('a Discard');
    expect(askWhy()).toBe(true);
  });
});
