import { describe, expect, it } from 'vitest';
import { KeptSteps } from './kept-steps';

describe('undo kept per document while Mobius is open', () => {
  it('comes back with a document left unchanged, and goes when it changed meanwhile or too many were left', () => {
    const kept = new KeptSteps<string[]>(2);
    kept.get('a', () => []).push('typed');
    kept.left('a', 'v1');
    kept.arrived('a', 'v1');
    expect(kept.get('a', () => [])).toEqual(['typed']);
    kept.left('a', 'v1');
    kept.arrived('a', 'v2');
    expect(kept.get('a', () => [])).toEqual([]);
    kept.get('a', () => []).push('one');
    kept.get('b', () => []).push('two');
    kept.get('c', () => []).push('three');
    expect(kept.get('a', () => [])).toEqual([]);
    // Shown for the first time (nothing left before), nothing is dropped.
    kept.get('d', () => []).push('four');
    kept.arrived('d', 'any');
    expect(kept.get('d', () => [])).toEqual(['four']);
  });

  it("keeps the steps when the app's own write lands after the document was left", () => {
    const kept = new KeptSteps<string[]>();
    kept.get('a', () => []).push('typed');
    kept.left('a', 'v1');
    kept.wrote('a', 'v2');
    kept.arrived('a', 'v2');
    expect(kept.get('a', () => [])).toEqual(['typed']);
  });

  it('carries the steps over a change made meanwhile when it can, and drops them when it cannot', () => {
    const kept = new KeptSteps<string[]>(24, (steps, was, now) => (steps.every((t) => t.startsWith(was)) ? steps.map((t) => now + t.slice(was.length)) : null));
    kept.get('a', () => []).push('v1 typed');
    kept.left('a', 'v1');
    kept.arrived('a', 'v1 and more');
    expect(kept.get('a', () => [])).toEqual(['v1 and more typed']);
    kept.left('a', 'other');
    kept.arrived('a', 'changed');
    expect(kept.get('a', () => [])).toEqual([]);
  });
});
