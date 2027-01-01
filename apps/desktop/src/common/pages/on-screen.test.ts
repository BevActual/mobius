import { describe, expect, it } from 'vitest';
import { sharedWith, wholeAt } from './on-screen';

describe('words on screen', () => {
  it('stand by themselves, never inside a longer number or word', () => {
    expect(wholeAt('party on 13 March, launch on 3 March', '3 March')).toBe(29);
    expect(wholeAt('on 13 March', '3 March')).toBe(-1);
    expect(wholeAt('$1,200.50', '$1,200')).toBe(-1);
    expect(wholeAt('It is $1,200.', '$1,200')).toBe(6);
    expect(wholeAt('Samuel and Sam', 'Sam')).toBe(11);
    expect(wholeAt('anything', '')).toBe(-1);
  });
  it('are looked for in the block that reads most like the line', () => {
    expect(sharedWith('Crash test on Thursday', '- Crash test on Thursday')).toBe(1);
    expect(sharedWith('Deposit due Thursday', 'Crash test on Thursday')).toBe(0.25);
    expect(sharedWith('x', '')).toBe(0);
  });
});
