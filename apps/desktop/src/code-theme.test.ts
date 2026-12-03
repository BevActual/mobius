import { describe, expect, it } from 'vitest';
import { themeCss } from './code-theme';

describe('editor colour themes', () => {
  it('dresses the editor alone in the theme, with its words coloured and styled', () => {
    const css = themeCss({ id: 'acme.night/Night', label: 'Night', extension: 'Night', dark: true, colors: { bg: '#101418', fg: '#eeeeee', cursor: '#ffcc00' }, tokens: { kw: { color: '#00ff00', italic: true, bold: true }, com: { color: '#888888', italic: true, bold: false } } });
    expect(css).toContain('.code-page[data-editor-theme] .ed { color-scheme: dark; --paper: #101418; --code-bg: #101418; --ink: #eeeeee;');
    expect(css).toContain('--tok-kw: #00ff00');
    // A kind the theme does not colour takes its text colour.
    expect(css).toContain('--tok-str: #eeeeee');
    expect(css).toContain('.ed-cursor { background: #ffcc00; }');
    expect(css).toContain('.tok-kw { font-style: italic; font-weight: var(--fw-semibold); }');
    expect(css).not.toContain('.ed-line[data-current]');
  });

  it('takes nothing but colours, and falls back to plain light or dark', () => {
    const css = themeCss({ id: 'x/y', label: 'y', extension: 'x', dark: false, colors: { bg: 'red;}body{display:none' as string }, tokens: { str: { color: 'url(x)', italic: false, bold: false } } });
    expect(css).not.toContain('display');
    expect(css).not.toContain('url(');
    expect(css).toContain('--paper: #ffffff');
  });
});
