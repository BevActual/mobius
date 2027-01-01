import { describe, expect, it } from 'vitest';
import { changeWords, isHeadOff, looksWords, nudgeOf, numberAt, parseLab, percent, shown, weightOf, withHead, withNudge, withNumber, withText, wordsOf, writeLab, type LabPage } from './lab-format';

const page = (changes: LabPage['changes'] = []): LabPage => ({ text: 'The capital of France is', changes, rest: {} });

describe('a page in Lab', () => {
  it('is read and written back with what it does not know kept', () => {
    const text = JSON.stringify({ version: 1, model: 'qwen3-0.6b', note: 'mine', text: 'The sky is', changes: [{ kind: 'headOff', layer: 21, head: 14 }] });
    const read = parseLab(text)!;
    expect(read.page.changes).toEqual([{ kind: 'headOff', layer: 21, head: 14 }]);
    expect(JSON.parse(writeLab(read.page))).toEqual(JSON.parse(text));
  });
  it('leaves out changes that can not be made, and says how many', () => {
    const read = parseLab(JSON.stringify({ text: 'x', changes: [{ kind: 'headOff', layer: 99, head: 1 }, { kind: 'nudge', layer: 11, word: 3, toward: '', by: 1 }, { kind: 'number', layer: 1, head: 1, row: 1, column: 2, to: 0.5 }, { kind: 'nudge', layer: 11, word: 3, toward: ' Italy ', by: 7 }] }))!;
    expect(read.left).toBe(2);
    expect(read.page.changes[1]).toEqual({ kind: 'nudge', layer: 11, word: 3, toward: 'Italy', by: 1 });
    expect(parseLab('{')).toBeNull();
    expect(parseLab('{"changes":[]}')).toBeNull();
  });
  it('has one nudge, which goes with the sentence it was about', () => {
    const one = withNudge(page([{ kind: 'headOff', layer: 2, head: 3 }]), { kind: 'nudge', layer: 11, word: 3, toward: 'Italy', by: 0.5 });
    const two = withNudge(one, { kind: 'nudge', layer: 9, word: 3, toward: 'Spain', by: 1 });
    expect(two.changes.length).toBe(2);
    expect(nudgeOf(two)?.toward).toBe('Spain');
    expect(withNudge(two, { ...nudgeOf(two)!, by: 0 }).changes).toEqual([{ kind: 'headOff', layer: 2, head: 3 }]);
    expect(withText(two, 'The sky is')).toEqual({ text: 'The sky is', changes: [{ kind: 'headOff', layer: 2, head: 3 }], rest: {} });
  });
  it('turns heads off and on, and changes single numbers', () => {
    const at = { layer: 21, head: 14, row: 18, column: 25 };
    const p = withNumber(withHead(page(), 21, 14, true), at, 0.9);
    expect([isHeadOff(p, 21, 14), isHeadOff(p, 21, 13), numberAt(p, at)]).toEqual([true, false, 0.9]);
    expect(withNumber(withHead(p, 21, 14, false), at, null).changes).toEqual([]);
  });
});

describe('what Lab says', () => {
  it('puts pieces together as words', () => {
    expect(wordsOf([{ text: 'In', word: 0 }, { text: ' Port', word: 1 }, { text: 'ugal', word: 1 }])).toEqual(['In', 'Portugal']);
    expect([shown(' Paris'), shown(' '), shown('\n'), shown(' ________')]).toEqual(['Paris', 'space', 'new line', '___']);
    expect([percent(0.657), percent(0.0001), percent(0)]).toEqual(['66%', 'under 1%', '0%']);
  });
  it('says where a head looks and what was changed', () => {
    const pieces = ['The', ' capital', ' of', ' France', ' is'].map((text) => ({ text }));
    expect(looksWords([0.2, 0, 0, 0.75, 0.05], pieces)).toBe('At “is”, this head looks back at “France” most.');
    expect(looksWords([0.9, 0, 0, 0.05, 0.05], pieces)).toContain('nothing to do');
    expect(looksWords([0.1, 0, 0, 0, 0.9], pieces)).toContain('the word itself');
    expect(changeWords({ kind: 'nudge', layer: 11, word: 3, toward: 'Italy', by: 1 }, ['The', 'capital', 'of', 'France', 'is'])).toBe('“France” toward “Italy” at layer 11');
    expect([weightOf(0.66, 0), weightOf(0.66, 0.9), weightOf(0.5, 0.25)]).toEqual([1, 0, 0.5]);
  });
});
