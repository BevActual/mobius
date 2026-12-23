import { describe, expect, it } from 'vitest';
import { changesLanded } from './landed';

describe('What Mobius changed, read a moment after it landed', () => {
  const before = 'Brief\n\nWe leave together.\n\n- Plan on the 13th\n';
  const landed = 'Brief\n\nWe leave together.\n\n- Plan on the 14th\n';
  it('leaves the words typed elsewhere meanwhile out of it, and in the page before', () => {
    const { was, lines } = changesLanded(before, landed, landed.replace('together.', 'together. Bring boots.'));
    expect(lines.filter((l) => l.kind !== 'same').map((l) => l.text)).toEqual(['- Plan on the 13th', '- Plan on the 14th']);
    expect(was).toBe(before.replace('together.', 'together. Bring boots.'));
  });
  it('is the plain comparison when nothing was typed', () => {
    expect(changesLanded(before, landed, landed).was).toBe(before);
  });
});
