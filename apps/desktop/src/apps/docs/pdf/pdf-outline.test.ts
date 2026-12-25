import { describe, expect, it } from 'vitest';
import { currentLine, flatOutline } from './pdf-outline';

describe('a PDF’s contents', () => {
  it('flattens the outline in reading order with depths', () => {
    const lines = flatOutline([{ title: ' Intro ', dest: 'a' }, { title: 'Terms', dest: 'b', items: [{ title: 'Rent', dest: 'c' }, { title: '', dest: 'd' }] }]);
    expect(lines.map((l) => [l.title, l.depth])).toEqual([['Intro', 0], ['Terms', 0], ['Rent', 1], ['Untitled', 1]]);
  });
  it('the line being read is the last one starting on or before the page', () => {
    const lines = [{ title: 'A', depth: 0, dest: null, page: 1 }, { title: 'B', depth: 0, dest: null, page: 3 }, { title: 'B1', depth: 1, dest: null, page: 3 }, { title: 'C', depth: 0, dest: null, page: null }];
    expect(currentLine(lines, 2)).toBe(0);
    expect(currentLine(lines, 3)).toBe(2);
    expect(currentLine(lines, 9)).toBe(2);
    expect(currentLine([], 1)).toBe(-1);
  });
});
