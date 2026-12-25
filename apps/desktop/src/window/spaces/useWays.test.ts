import { describe, expect, it } from 'vitest';
import { shortWay, wayBack } from './useWays';

describe('a way’s name in a button', () => {
  it('reads as a sentence', () => {
    expect(`Keep ${shortWay('In March')}`).toBe('Keep March');
    expect(`Keep ${shortWay('Half the budget')}`).toBe('Keep Half the budget');
    expect(`Keep ${shortWay('As planned')}`).toBe('Keep as planned');
    expect(`Put ${wayBack('As planned')} back`).toBe('Put “As planned” back');
    expect(`Put ${wayBack('In January')} back`).toBe('Put January back');
    expect(shortWay('In')).toBe('In');
  });
});
