import { describe, expect, it } from 'vitest';
import { FIRST_ROWS } from '../../MoreRows';
import { firstFrameRows } from './NotesSidebar';

describe('firstFrameRows', () => {
  it('draws a screenful of rows on a visit, two-line rows in a laptop window and one-line rows in it', () => {
    expect(firstFrameRows(true, 900)).toBe(18);
    expect(firstFrameRows(false, 900)).toBe(30);
  });
  it('draws more on a tall screen, never more than the first hundred', () => {
    expect(firstFrameRows(true, 2160)).toBe(40);
    expect(firstFrameRows(false, 8000)).toBe(FIRST_ROWS);
  });
});
