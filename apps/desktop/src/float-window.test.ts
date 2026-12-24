import { describe, expect, it } from 'vitest';
import { tallest } from './FloatWindow';

describe('how tall the floating Mobius grows', () => {
  it('leaves the work under it in sight', () => {
    expect(tallest(900)).toBe(630);
    expect(tallest(2160)).toBe(720);
  });

  it('keeps room for an answer on a low screen', () => {
    expect(tallest(400)).toBe(320);
  });
});
