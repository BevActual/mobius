import { describe, expect, it } from 'vitest';
import type { Recording } from '@mobius/shared';
import { dayOf, linesOf } from './RecorderHome';

const now = new Date(2026, 11, 31, 15, 0);
const rec = (name: string, kind: Recording['kind'], at: Date): Recording => ({ name, kind, about: { at: at.toISOString() }, clips: [] } as unknown as Recording);

describe('a recording in the strip', () => {
  it('says the day as a person would, and a voice that it is one', () => {
    expect(dayOf(rec('a', 'screen', new Date(2026, 11, 31, 0, 5)), now)).toBe('Today');
    expect(dayOf(rec('a', 'camera', new Date(2026, 11, 30, 23, 59)), now)).toBe('Yesterday');
    expect(dayOf(rec('a', 'voice', new Date(2026, 11, 28, 9)), now)).toBe('Monday, voice');
    expect(dayOf(rec('a', 'screen', new Date(2025, 1, 3)), now)).toBe('Feb 3, 2025');
  });
  it('keeps the name a person gave, and says the time of one Mobius named', () => {
    const at = new Date(2026, 11, 31, 11, 40);
    expect(linesOf(rec('Call with Sam', 'voice', at), now)).toEqual(['Call with Sam', 'Today, voice']);
    expect(linesOf(rec('Screen recording, Dec 31 at 11.40 AM', 'screen', at), now)).toEqual(['Screen recording', 'Today, 11:40 AM']);
    expect(linesOf(rec('Lunch, at 12', 'screen', at), now)).toEqual(['Lunch, at 12', 'Today']);
  });
});
