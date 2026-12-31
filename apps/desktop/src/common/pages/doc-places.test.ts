import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetPlaces, keepView, keptView, notePlace, placeOf } from './doc-places';

describe('a document’s place', () => {
  beforeEach(forgetPlaces);
  it('is kept by document and fitted to the document as it is now', () => {
    notePlace('docs:a', { top: 420, from: 90, to: 120 });
    notePlace('docs:b', { top: 0, from: 1, to: 1 });
    expect(placeOf('docs:a', 500)).toEqual({ top: 420, from: 90, to: 120 });
    expect(placeOf('docs:a', 100)).toEqual({ top: 420, from: 90, to: 99 });
    expect(placeOf('docs:c', 100)).toBeNull();
  });
  it('lets go of the oldest when there are too many', () => {
    for (let i = 0; i < 201; i++) notePlace(`docs:${i}`, { top: i, from: 1, to: 1 });
    expect(placeOf('docs:0', 10)).toBeNull();
    expect(placeOf('docs:200', 10)!.top).toBe(200);
  });
  it('is kept over a restart where that is asked for', () => {
    const held = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => held.set(k, v) } });
    keepView('slides:Talks/A.md', 3);
    keepView('slides:Talks/B.md', 1);
    keepView('slides:Talks/A.md', 2);
    forgetPlaces();
    expect(keptView('slides:Talks/A.md')).toBe(2);
    expect(keptView('slides:Talks/B.md')).toBe(1);
    expect(keptView('slides:Talks/C.md')).toBeNull();
    held.set('mobius.places', 'not json');
    expect(keptView('slides:Talks/A.md')).toBeNull();
  });
  afterEach(() => vi.unstubAllGlobals());
});
