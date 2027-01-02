import { expect, it } from 'vitest';
import { scrollToShow } from './list-place';

it('a change in view stays where it is, and one that is not comes into view whole when it fits', () => {
  expect(scrollToShow(100, 400, 700)).toBe(0);
  // Below the clear part, above it, and with its bar alone out of view.
  expect(scrollToShow(900, 1000, 700)).toBe(740);
  expect(scrollToShow(-300, -200, 700)).toBe(-460);
  expect(scrollToShow(650, 750, 700)).toBe(490);
  // So long that a quarter down would push its end out: nearer the top, then its start at the top.
  expect(scrollToShow(900, 1550, 700)).toBe(850);
  expect(scrollToShow(900, 2900, 700)).toBe(884);
});
