import { describe, expect, it } from 'vitest';
import type { BackupState } from '@mobius/shared';
import { whenMade, whereItIs } from './BackupEverything';

const now = new Date(2027, 0, 8, 9, 0);
const state: BackupState = { to: 'E:\\', there: true, running: false, made: new Date(2027, 0, 8, 2, 10).getTime(), files: 12, bytes: 4000, missed: 0, error: null, late: false };

describe('what the Where row says', () => {
  it('names the place and the last backup', () => {
    expect(whereItIs(state, now)).toMatch(/^E:\\\. Last one: Today at 2:10\sAM\.$/);
    expect(whenMade(new Date(2027, 0, 7, 2, 10).getTime(), now)).toMatch(/^Yesterday at/);
    expect(whenMade(new Date(2026, 11, 30, 2, 10).getTime(), now)).toContain('2026');
  });
  it('says what is wrong: no drive, a try that failed, files that could not be read', () => {
    expect(whereItIs({ ...state, there: false }, now)).toContain('It is not connected now.');
    expect(whereItIs({ ...state, error: 'The drive is full.' }, now)).toContain('The last try did not work: The drive is full.');
    expect(whereItIs({ ...state, missed: 1 }, now)).toContain('without 1 file that could not be read');
    expect(whereItIs({ ...state, to: '', made: null }, now)).toContain('Choose another drive');
  });
});
