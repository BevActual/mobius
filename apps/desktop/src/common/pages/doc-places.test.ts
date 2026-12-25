import { beforeEach, describe, expect, it } from 'vitest';
import { forgetPlaces, notePlace, placeOf } from './doc-places';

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
});
