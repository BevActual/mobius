import { describe, expect, it } from 'vitest';
import { shortWay, wayBack, wayChoices, wayKept } from './useWays';

describe('a way’s name in a button', () => {
  it('reads as a sentence', () => {
    expect(`Keep ${shortWay('In March')}`).toBe('Keep March');
    expect(`Keep ${shortWay('Half the budget')}`).toBe('Keep Half the budget');
    expect(`Keep ${shortWay('As planned')}`).toBe('Keep as planned');
    expect(`Put ${wayBack('As planned')} back`).toBe('Put “As planned” back');
    expect(`Put ${wayBack('In January')} back`).toBe('Put January back');
    expect(`Keep ${shortWay('To March')}`).toBe('Keep March');
    expect(`Keep ${wayKept('It moves a week later')}`).toBe('Keep “It moves a week later”');
    expect(`Keep ${wayKept('In March')}`).toBe('Keep March');
    expect(shortWay('In')).toBe('In');
  });
  it('is said in full on a switch of two, and short on one of three', () => {
    const march = { id: 'a', name: 'In March', other: 'As planned' }, june = { id: 'b', name: 'In June', other: 'As planned' };
    expect(wayChoices([])).toEqual([]);
    expect(wayChoices([march]).map((c) => c.label)).toEqual(['As planned', 'In March']);
    expect(wayChoices([march, june]).map((c) => c.label)).toEqual(['As planned', 'March', 'June']);
  });
});
