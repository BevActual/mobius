import { describe, expect, it } from 'vitest';
import { KeptStates } from './editor-load';

describe('KeptStates', () => {
  it('gives a document back the state it was left in, only while its text is unchanged, and once', () => {
    const kept = new KeptStates<string>();
    kept.keep('a.md', 'state of a', '# A');
    expect(kept.take('a.md', '# A changed')).toBeNull();
    kept.keep('a.md', 'state of a', '# A');
    expect(kept.take('a.md', '# A')).toBe('state of a');
    expect(kept.take('a.md', '# A')).toBeNull();
  });
  it('keeps the last few documents, dropping the one left longest ago', () => {
    const kept = new KeptStates<number>(2);
    kept.keep('a', 1, 'a');
    kept.keep('b', 2, 'b');
    kept.keep('a', 3, 'a');
    kept.keep('c', 4, 'c');
    expect(kept.size).toBe(2);
    expect(kept.take('b', 'b')).toBeNull();
    expect(kept.take('a', 'a')).toBe(3);
  });
});
