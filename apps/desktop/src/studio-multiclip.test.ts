import { describe, expect, it } from 'vitest';
import { MAX_SHOWN, focusOn, loopedNotes, toggleShown } from './studio-multiclip';

describe('multi-clip editing', () => {
  it('adds and takes away shown tracks, never the edited one, eight in all', () => {
    expect(toggleShown([], 'b', 'a')).toEqual(['b']);
    expect(toggleShown(['b'], 'b', 'a')).toEqual([]);
    expect(toggleShown(['b'], 'a', 'a')).toEqual(['b']);
    const seven = ['b', 'c', 'd', 'e', 'f', 'g', 'h'];
    expect(toggleShown(seven, 'i', 'a')).toEqual(seven);
    expect(seven.length + 1).toBe(MAX_SHOWN);
  });

  it('keeps the track edited before in view when another is edited', () => {
    expect(focusOn(['b', 'c'], 'a', 'b')).toEqual(['a', 'c']);
    expect(focusOn(['b'], null, 'b')).toEqual([]);
  });

  it('goes round a shorter clip to fill the span', () => {
    const n = { pitch: 60, start: 1, length: 2, velocity: 1 };
    expect(loopedNotes([n], 4, 8).map((x) => x.start)).toEqual([1, 5]);
    // A note running past the span is cut at it; one past the clip's own end is not played.
    expect(loopedNotes([{ ...n, start: 3 }, { ...n, start: 5 }], 4, 4)).toEqual([{ ...n, start: 3, length: 1 }]);
    expect(loopedNotes([n], 0, 8)).toEqual([]);
  });
});
