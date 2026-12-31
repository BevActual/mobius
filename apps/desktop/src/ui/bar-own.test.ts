import { describe, expect, it } from 'vitest';
import { nameOf, putName, putSideList, putStep, sideListOf, stepOf, toggleSideList } from './bar-own';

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
  it('folds a list only in the app that has one now', () => {
    let asked = 0;
    expect(toggleSideList('notes')).toBe(false);
    const gone = putSideList('notes', true, () => { asked++; });
    expect([sideListOf('notes'), sideListOf('contacts')]).toEqual(['open', null]);
    expect([toggleSideList('notes'), toggleSideList('contacts'), asked]).toEqual([true, false, 1]);
    gone();
    expect(sideListOf('notes')).toBeNull();
    // Mail has its mailboxes as well: the dock's key is left to them.
    const mail = putSideList('mail', true, () => { asked++; }, true);
    expect([toggleSideList('mail', true), toggleSideList('mail'), asked]).toEqual([false, true, 2]);
    mail();
  });
  it('leaves the bar’s own name out only while the app draws one', () => {
    const gone = putName('browser');
    expect([nameOf('browser'), nameOf('mail')]).toEqual([true, false]);
    gone();
    expect(nameOf('browser')).toBe(false);
  });
});
