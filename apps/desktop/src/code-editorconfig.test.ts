import { describe, expect, it } from 'vitest';
import { globRegex, parseEditorConfig, styleFor, tidyForSave } from './code-editorconfig';

describe('.editorconfig', () => {
  const top = parseEditorConfig('root = true\n\n[*]\nindent_style = space\nindent_size = 4\ntrim_trailing_whitespace = true\n\n[*.{js,ts}]\nindent_size = 2\n\n[Makefile]\nindent_style = tab\n\n[*.md]\ntrim_trailing_whitespace = false\ninsert_final_newline = true\n', '');
  const inner = parseEditorConfig('[*.ts]\nindent_style = tab\ntab_width = 8\n', 'legacy');

  it('reads globs the way editors do', () => {
    expect(globRegex('*.{js,ts}').test('src/a.ts')).toBe(true);
    expect(globRegex('*.{js,ts}').test('src/a.tsx')).toBe(false);
    expect(globRegex('/lib/**.py').test('lib/x/y.py')).toBe(true);
    expect(globRegex('Makefile').test('Makefile')).toBe(true);
    expect(globRegex('file[0-9].txt').test('file3.txt')).toBe(true);
  });

  it('picks each file\'s style, nearer files and later sections winning', () => {
    expect(styleFor([top], 'src/a.ts')).toEqual({ tabs: false, size: 2, trimTrailing: true, finalNewline: null });
    expect(styleFor([top], 'README.py')).toMatchObject({ size: 4 });
    expect(styleFor([top], 'Makefile')).toMatchObject({ tabs: true, size: 4 });
    expect(styleFor([top], 'docs/x.md')).toMatchObject({ trimTrailing: false, finalNewline: true });
    expect(styleFor([top, inner], 'legacy/old.ts')).toMatchObject({ tabs: true, size: 2 });
    expect(styleFor([], 'a.ts')).toMatchObject({ tabs: false, size: 2 });
  });

  it('tidies a file as it is saved', () => {
    expect(tidyForSave('a  \nb\t\n', { tabs: false, size: 2, trimTrailing: true, finalNewline: null })).toBe('a\nb\n');
    expect(tidyForSave('a', { tabs: false, size: 2, trimTrailing: false, finalNewline: true })).toBe('a\n');
    expect(tidyForSave('a\n\n', { tabs: false, size: 2, trimTrailing: false, finalNewline: false })).toBe('a');
  });
});
