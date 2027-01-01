import { describe, expect, it } from 'vitest';
import { cssAbbreviation, expandAbbreviation } from './code-emmet';

const expand = (line: string, mode: 'html' | 'jsx' | 'css' = 'html') => {
  const got = expandAbbreviation(line, line.length, mode);
  return got && `${line.slice(0, got.from)}${got.insert.slice(0, got.caret - got.from)}|${got.insert.slice(got.caret - got.from)}`;
};

describe('Emmet', () => {
  it('writes nested and repeated elements, with the caret in the first empty one', () => {
    expect(expand('  ul>li.item$*2')).toBe('  <ul>\n    <li class="item1">|</li>\n    <li class="item2"></li>\n  </ul>');
    expect(expand('div#main.box+p{Hi}')).toBe('<div id="main" class="box">|</div>\n<p>Hi</p>');
    expect(expand('a[href=/x]')).toBe('<a href="/x">|</a>');
    expect(expand('img')).toBe('<img src="" alt="">|');
    expect(expand('.card', 'jsx')).toBe('<div className="card">|</div>');
  });

  it('leaves words that are not abbreviations to Tab', () => {
    expect(expand('const total')).toBeNull();
    expect(expand('value = name', 'jsx')).toBeNull();
    expect(expand('')).toBeNull();
    expect(expand('see e.g')).toBeNull();
    expect(expand('  props.value', 'jsx')).toBeNull();
    expect(expand('return x.y', 'jsx')).toBeNull();
  });

  it('writes CSS properties', () => {
    expect(cssAbbreviation('m10')).toBe('margin: 10px;');
    expect(cssAbbreviation('w100p')).toBe('width: 100%;');
    expect(cssAbbreviation('df')).toBe('display: flex;');
    expect(expand('  p', 'css')).toBe('  padding: |;');
    expect(cssAbbreviation('color')).toBeNull();
  });
});

describe('paste', () => {
  it('fits pasted lines to the indent where they land', async () => {
    const { pasteIndented } = await import('./code-edit');
    const text = 'function f() {\n    \n}';
    const at = text.indexOf('\n    ') + 5;
    const got = pasteIndented(text, at, at, 'if (a) {\n  b()\n}');
    expect(got.insert).toBe('if (a) {\n      b()\n    }');
    expect(pasteIndented(text, at, at, '        x()\n          y()\n').insert).toBe('x()\n      y()\n');
    expect(pasteIndented(text, at, at, 'one line').insert).toBe('one line');
  });
});
