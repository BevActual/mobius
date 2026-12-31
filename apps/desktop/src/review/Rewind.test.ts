import { describe, expect, it } from 'vitest';
import { rewindQuestion, turnOfLine } from './Rewind';
import { appsOf } from './ReviewStrip';

describe('rewind to here', () => {
  it('names the apps that will change, each once', () => {
    expect(appsOf(['notes/Work/Plan.md', 'sheets/Budget/Sheet 1.csv', 'notes/Home/List.md', 'tasks/Inbox.md'])).toEqual(['Notes', 'Sheets', 'Tasks']);
    expect(appsOf([])).toEqual([]);
  });

  it('asks once, saying how many later turns go and what will change', () => {
    expect(rewindQuestion(3, ['Mail', 'Sheets'])).toBe('Rewind 3 later turns? Mail, Sheets will change.');
    expect(rewindQuestion(1, ['Notes'])).toBe('Rewind 1 later turn? Notes will change.');
    expect(rewindQuestion(1, ['Notes'], 4)).toBe('Rewind 1 later turn? Notes will change. This also changes 4 files on your drive.');
    expect(rewindQuestion(2, ['Docs'], 0, 1)).toBe('Rewind 2 later turns? Docs will change. 1 file you or another thread changed too stays as it is.');
    expect(rewindQuestion(0, [])).toBe('Rewind to here? Nothing in your apps will change.');
  });

  it('finds the turn a line of the history happened in, from turns listed newest first', () => {
    const turns = [{ start: 'notes', when: 300 }, { start: 'sheets', when: 200 }, { start: 'photos', when: 100 }];
    expect(turnOfLine(turns, 150)?.start).toBe('photos');
    expect(turnOfLine(turns, 250)?.start).toBe('sheets');
    expect(turnOfLine(turns, 999)?.start).toBe('notes');
    expect(turnOfLine(turns, 50)).toBeUndefined();
  });
});
