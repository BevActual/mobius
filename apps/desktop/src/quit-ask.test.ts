import { describe, expect, it } from 'vitest';
import { quitWords } from './quit-ask';

describe('quitWords', () => {
  it('names one conversation and counts more', () => {
    expect(quitWords(['Lisbon offsite'], 1)).toBe('Mobius is still working on “Lisbon offsite”. Quitting stops it; you can carry on from the conversation later.');
    expect(quitWords(['A', 'B'], 2)).toContain('working on 2 conversations. Quitting stops them');
  });
  it('goes by the tray’s count when the window knows fewer', () => {
    expect(quitWords([], 3)).toContain('3 conversations');
    expect(quitWords(['A'], 2)).toContain('2 conversations');
  });
});
