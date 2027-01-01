import { describe, expect, it } from 'vitest';
import { foldedRows } from './studio-fold';
import { keyPitches } from './song-format';

describe('folding the piano roll', () => {
  const cMajor = keyPitches('C major');
  it('shows every key unfolded, top first', () => {
    expect(foldedRows(64, 60, 'off', cMajor, [])).toEqual([64, 63, 62, 61, 60]);
  });
  it('folded to notes shows only the keys notes are on, or every key with none', () => {
    expect(foldedRows(72, 48, 'notes', cMajor, [60, 67, 60, 64])).toEqual([67, 64, 60]);
    expect(foldedRows(62, 60, 'notes', cMajor, [])).toEqual([62, 61, 60]);
  });
  it('folded to scale shows the key’s notes, and a note outside the key stays', () => {
    expect(foldedRows(72, 60, 'scale', cMajor, [])).toEqual([72, 71, 69, 67, 65, 64, 62, 60]);
    expect(foldedRows(72, 60, 'scale', cMajor, [66])).toEqual([72, 71, 69, 67, 66, 65, 64, 62, 60]);
    expect(foldedRows(69, 57, 'scale', keyPitches('A minor'), [])).toEqual([69, 67, 65, 64, 62, 60, 59, 57]);
  });
});
