import { describe, expect, it } from 'vitest';
import { ansiCss, ansiRuns, color256, plainText } from './terminal-ansi';
import { commonStart, completeLine, findAll, searchHistory, suggestion, wordAt } from './terminal-complete';

describe('colours in what was printed', () => {
  it('styles runs of text and drops the codes', () => {
    const runs = ansiRuns('a \x1b[1;31mred\x1b[0m b \x1b[38;5;208mo\x1b[38;2;1;2;3mx\x1b[39m');
    expect(runs.map((r) => r.text)).toEqual(['a ', 'red', ' b ', 'o', 'x']);
    expect(runs[1]!.style).toEqual({ bold: true, fg: '#c50f1f' });
    expect(runs[3]!.style.fg).toBe(color256(208));
    expect(runs[4]!.style.fg).toBe('#010203');
  });
  it('a carriage return writes over its line; a backspace takes one back', () => {
    expect(plainText('Downloading 10%\rDownloading 100%\ndone')).toBe('Downloading 100%\ndone');
    expect(plainText('ab\bc')).toBe('ac');
    expect(plainText('one\r\ntwo\r\n')).toBe('one\ntwo\n');
    expect(plainText('50%\x1b[K\r7\x1b[K')).toBe('7');
  });
  it('leaves out other escapes: cursor moves and window titles', () => {
    expect(plainText('\x1b]0;title\x07hi\x1b[2Jthere\x1b[?25l')).toBe('hithere');
  });
  it('the 256 colours: the table, the cube and the greys', () => {
    expect(color256(1)).toBe('#c50f1f');
    expect(color256(16)).toBe('#000000');
    expect(color256(231)).toBe('#ffffff');
    expect(color256(232)).toBe('#080808');
  });
  it('as CSS, inverse swaps the colours', () => {
    expect(ansiCss({ fg: '#ff0000', inverse: true })).toEqual({ color: '#1c1c1e', backgroundColor: '#ff0000' });
    expect(ansiCss({ underline: true, strike: true, dim: true })).toEqual({ textDecoration: 'underline line-through', opacity: '0.65' });
  });
});

describe('typing at the prompt', () => {
  it('finds the word at the cursor, quotes too', () => {
    expect(wordAt('cat src/ma', 10)).toEqual({ start: 4, word: 'src/ma', quoted: false });
    expect(wordAt('cd "My Fo', 9)).toEqual({ start: 3, word: 'My Fo', quoted: true });
    expect(wordAt('ls ', 3)).toEqual({ start: 3, word: '', quoted: false });
  });
  it('completes a file with a space after it, a folder without, a name with spaces quoted', () => {
    expect(completeLine('cat src/ma', 10, 'main.rs', true)).toEqual({ line: 'cat src/main.rs ', cursor: 16 });
    expect(completeLine('cd co', 5, 'code/', true)).toEqual({ line: 'cd code/', cursor: 8 });
    expect(completeLine('cd My', 5, 'My Folder/', true).line).toBe('cd "My Folder/');
    expect(completeLine('cat RE', 6, 'READ', false).line).toBe('cat READ');
  });
  it('the start names share', () => {
    expect(commonStart(['README.md', 'readme.txt'])).toBe('README.');
    expect(commonStart(['src/', 'scripts/'])).toBe('s');
    expect(commonStart([])).toBe('');
  });
  it('suggests the rest of the latest command that starts the same', () => {
    const history = ['git status', 'git push', 'npm test'];
    expect(suggestion(history, 'git')).toBe(' status');
    expect(suggestion(history, 'git p')).toBe('ush');
    expect(suggestion(history, 'npm test')).toBe('');
    expect(suggestion(history, '')).toBe('');
  });
  it('finds earlier commands by any part, and text in what was printed', () => {
    expect(searchHistory(['git push', 'npm test', 'git status'], 'GIT')).toEqual(['git push', 'git status']);
    expect(findAll('Error: a; error: b', 'error')).toEqual([0, 10]);
    expect(findAll('aaa', '')).toEqual([]);
  });
});
