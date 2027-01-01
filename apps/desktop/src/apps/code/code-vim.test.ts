import { describe, expect, it } from 'vitest';
import { vimKey, type VimIn, type VimMode, type VimReg } from './code-vim';

/** Types keys from a caret (`|` in the text) in Normal mode; the text with the caret after them, and the mode. */
function type(start: string, keys: string[], reg: VimReg | null = null) {
  let text = start.replace('|', '');
  let head = start.indexOf('|');
  let anchor = head;
  let mode: VimMode = 'normal';
  let pending = '';
  let r = reg;
  let search: VimIn['search'] = null;
  let goal: number | null = null;
  for (const key of keys) {
    if (mode === 'insert' && key.length === 1) { text = text.slice(0, head) + key + text.slice(head); head += 1; continue; }
    const out = vimKey({ text, head, anchor, mode, pending, reg: r, search, key, goal });
    pending = out.pending;
    if (out.reg) r = out.reg;
    if (out.search) search = out.search;
    if (out.goal !== undefined) goal = out.goal;
    if (out.edit) { text = text.slice(0, out.edit.from) + out.edit.insert + text.slice(out.edit.to); head = out.edit.caret; }
    if (out.head !== undefined) head = out.head;
    if (out.anchor !== undefined) anchor = out.anchor;
    if (out.mode) { if ((out.mode === 'visual' || out.mode === 'visual-line') && out.anchor === undefined) anchor = head; mode = out.mode; }
  }
  return { text: `${text.slice(0, head)}|${text.slice(head)}`, mode, reg: r };
}
const k = (s: string) => [...s];

describe('vim', () => {
  it('moves by characters, words, lines and their ends, with counts', () => {
    expect(type('|one two three\nfour', k('w')).text).toBe('one |two three\nfour');
    expect(type('|one two three\nfour', k('2w')).text).toBe('one two |three\nfour');
    expect(type('|one two three\nfour', k('e')).text).toBe('on|e two three\nfour');
    expect(type('one two thr|ee\nfour', k('b')).text).toBe('one two |three\nfour');
    expect(type('|one two three\nfour', k('$')).text).toBe('one two thre|e\nfour');
    expect(type('  on|e\nfour', k('^')).text).toBe('  |one\nfour');
    expect(type('  on|e\nfour', k('0')).text).toBe('|  one\nfour');
    expect(type('ab|cd\nxy\nlonger', k('jj')).text).toBe('abcd\nxy\nlo|nger');
    expect(type('ab|cd\nx\nlonger', k('j')).text).toBe('abcd\n|x\nlonger');
    expect(type('a\nb\n|c', k('gg')).text).toBe('|a\nb\nc');
    expect(type('|a\nb\nc', k('G')).text).toBe('a\nb\n|c');
    expect(type('|a\nb\nc', k('2G')).text).toBe('a\n|b\nc');
    expect(type('|call(a, b)', k('fb')).text).toBe('call(a, |b)');
    expect(type('|call(a, b)', k('t,')).text).toBe('call(|a, b)');
    expect(type('|call(a, b)', k('f(%')).text).toBe('call(a, b|)');
    expect(type('|a\nb\n\nc', k('}')).text).toBe('a\nb\n|\nc');
  });

  it('deletes, changes and yanks with motions, doubled for lines', () => {
    expect(type('|one two three', k('dw')).text).toBe('|two three');
    expect(type('|one two three', k('d2w')).text).toBe('|three');
    expect(type('one |two three', k('cwTWO')).text).toBe('one TWO| three');
    expect(type('|a\nb\nc', k('dd')).text).toBe('|b\nc');
    expect(type('a\n|b\nc', k('2dd')).text).toBe('|a');
    expect(type('  x = 1|;', k('D')).text).toBe('  x = |1');
    expect(type('|hello', k('x')).text).toBe('|ello');
    const yanked = type('|first\nsecond', k('yyjp'));
    expect(yanked.text).toBe('first\nsecond\n|first');
    expect(type('|ab', k('ylp')).text).toBe('a|ab');
    expect(type('|x\n  if (a) {', k('jcc')).text).toBe('x\n  |');
    expect(type('|a\nb', k('>>')).text).toBe('  |a\nb');
    expect(type('    |a', k('<<')).text).toBe('  |a');
  });

  it('enters Insert mode where Vim does, and Esc steps back onto the last character', () => {
    expect(type('|ab', ['a', 'X', 'Escape'])).toMatchObject({ text: 'a|Xb', mode: 'normal' });
    expect(type('  a|b', ['I', 'X', 'Escape']).text).toBe('  |Xab');
    expect(type('a|b', ['A', 'X', 'Escape']).text).toBe('ab|X');
    expect(type('  a|b\nc', ['o', 'X', 'Escape']).text).toBe('  ab\n  |X\nc');
    expect(type('a\n|b', ['O', 'X', 'Escape']).text).toBe('a\n|X\nb');
  });

  it('selects in Visual modes and works on the selection', () => {
    expect(type('|one two', k('vex')).text).toBe('| two');
    expect(type('|one\ntwo\nthree', k('Vjd')).text).toBe('|three');
    expect(type('|ab', k('vly$p'), null).text).toBe('aba|b');
    expect(type('|aBc', k('v$~')).text).toBe('|AbC');
  });

  it('replaces, joins, searches and runs : commands', () => {
    expect(type('|abc', k('rX')).text).toBe('|Xbc');
    expect(type('|a\n   b', k('J')).text).toBe('a| b');
    expect(type('|one two one', [...'/one', 'Enter']).text).toBe('one two |one');
    expect(type('|one two one', [...'/one', 'Enter', 'n']).text).toBe('|one two one');
    expect(type('|a\nb\nc', [...':3', 'Enter']).text).toBe('a\nb\n|c');
    expect(vimKey({ text: 'a', head: 0, anchor: 0, mode: 'normal', pending: ':w', reg: null, search: null, key: 'Enter' }).act).toBe('save');
    expect(vimKey({ text: 'a', head: 0, anchor: 0, mode: 'normal', pending: '', reg: null, search: null, key: 'u' }).act).toBe('undo');
  });
});
