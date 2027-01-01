import { describe, expect, it } from 'vitest';
import { Went, nameAfter, placeAfter } from './moved';

describe('what is open follows its file', () => {
  it('goes through a move of itself, of its folder, and of both', () => {
    expect(placeAfter('notes/Work/A.md', [{ from: 'notes/Work/A.md', to: 'notes/Work/B.md' }, { from: 'notes/Work', to: 'notes/Job' }])).toBe('notes/Job/B.md');
    expect(placeAfter('notes/Workshop/A.md', [{ from: 'notes/Work', to: 'notes/Job' }])).toBe('notes/Workshop/A.md');
  });
  it('is nothing of the app once it left its folder or is another kind of file', () => {
    expect(nameAfter('notes', 'Work/A.md', [{ from: 'notes/Work/A.md', to: 'docs/Work/A.md' }])).toBeNull();
    expect(nameAfter('canvas', 'Boat', [{ from: 'canvas/Boat.ora', to: 'canvas/Ship.ora' }], '.ora')).toBe('Ship');
    expect(nameAfter('canvas', 'Boat', [{ from: 'canvas/Boat.ora', to: 'canvas/Boat.zip' }], '.ora')).toBeNull();
  });
  it('knows an old name until another thing is opened there', () => {
    const w = new Went();
    w.went('A', 'B'); w.went('B', 'C');
    expect(w.now('A')).toBe('C');
    w.went('C', 'A');
    expect([w.now('A'), w.now('B')]).toEqual(['A', 'A']);
    w.opened('B');
    expect(w.now('B')).toBe('B');
  });
});
