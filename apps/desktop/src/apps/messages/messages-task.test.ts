import { describe, expect, it } from 'vitest';
import { taskAt } from '../../FreeFor';

// Thursday, December 24, 2026.
const sent = new Date(2026, 11, 24, 9, 0);

describe('the task a deadline in a message makes', () => {
  it('is the line it stands in, without the day at its end', () => {
    expect(taskAt('Morning!\nCan you send the drawing by Tuesday?\nThanks', 'by Tuesday', '2026-12-29', sent)).toBe('Can you send the drawing?');
  });
  it('keeps the day where the sentence goes on after it', () => {
    expect(taskAt('We need the quote by Tuesday or we lose the slot', 'by Tuesday', '2026-12-29', sent)).toBe('We need the quote by Tuesday or we lose the slot');
  });
  it('keeps the whole line when the day picked is not its first', () => {
    expect(taskAt('Draft by Tuesday, final by January 8', 'by January 8', '2027-01-08', sent)).toContain('Draft by Tuesday, final');
  });
});
