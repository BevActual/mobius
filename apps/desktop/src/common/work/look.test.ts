import { expect, it } from 'vitest';
import { askToLook, lookAsked, lookShown } from './look';

it('an ask to look waits for its own file, and is over once the change was shown', () => {
  askToLook('tasks/Round 1.md');
  lookShown('docs/Plan.md');
  expect([lookAsked('tasks/Round 1.md'), lookAsked('docs/Plan.md')]).toEqual([true, false]);
  lookShown('tasks/Round 1.md');
  expect(lookAsked('tasks/Round 1.md')).toBe(false);
});
