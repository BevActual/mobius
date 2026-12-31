import { describe, expect, it } from 'vitest';
import { nameOf, putName, putStep, stepOf } from './bar-own';

describe('what an app puts in the bar’s own places', () => {
  it('counts only for its own app, the last one first, until it is taken back', () => {
    const run = () => undefined;
    const notes = putStep('notes', { label: 'Notes', run }), deeper = putStep('notes', { label: 'Deck', run });
    expect(stepOf('notes')?.label).toBe('Deck');
    expect(stepOf('docs')).toBeNull();
    deeper();
    expect(stepOf('notes')?.label).toBe('Notes');
    notes();
    expect(stepOf('notes')).toBeNull();
  });
  it('leaves the bar’s own name out only while the app draws one', () => {
    const gone = putName('browser');
    expect([nameOf('browser'), nameOf('mail')]).toEqual([true, false]);
    gone();
    expect(nameOf('browser')).toBe(false);
  });
});
