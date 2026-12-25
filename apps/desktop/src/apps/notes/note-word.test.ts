import { describe, expect, it } from 'vitest';
import { setWord } from '../music/studio-view';
import { noteExtras, noteWord } from '../music/song-format';

describe('a note’s word (Sing)', () => {
  it('is one word of up to 40 letters, set on the picked notes and taken off when empty', () => {
    expect(noteWord('  hello there ')).toBe('hello');
    expect(noteWord('x'.repeat(50))).toHaveLength(40);
    const notes = [{ pitch: 60, start: 0, length: 1, velocity: 1 }, { pitch: 62, start: 1, length: 1, velocity: 1 }];
    const sung = setWord(notes, new Set([1]), ' love ');
    expect(sung[1]!.word).toBe('love');
    expect(sung[0]).toBe(notes[0]);
    expect(setWord(sung, new Set([1]), '  ')[1]).not.toHaveProperty('word');
  });

  it('is read back from the song file only when it is a word', () => {
    expect(noteExtras({ word: ' la la ' })).toEqual({ word: 'la' });
    expect(noteExtras({ word: 7 })).toEqual({});
    expect(noteExtras({ word: '' })).toEqual({});
  });
});
