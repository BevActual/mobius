import { describe, expect, it } from 'vitest';
import { parseDesign, type DesignDoc } from './design-format';
import { findText, matchesIn, replaceAllText, replaceInText } from './design-find';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };

describe('find and replace text in a design', () => {
  it('finds whole matches, with or without case', () => {
    expect(matchesIn('Sign in. sign IN again', 'sign in', false)).toEqual([0, 9]);
    expect(matchesIn('Sign in. sign IN again', 'Sign in', true)).toEqual([0]);
    expect(matchesIn('a.b', '.', true)).toEqual([1]);
    expect(matchesIn('abc', '', true)).toEqual([]);
  });

  it('moves styled runs with the text around them', () => {
    // "Buy now" bold on "now"; "Buy" becomes "Purchase".
    const r = replaceInText('Buy now', [{ from: 4, to: 7, weight: 700 }], 'Buy', 'Purchase', true);
    expect(r).toEqual({ text: 'Purchase now', runs: [{ from: 9, to: 12, weight: 700 }], count: 1 });
    // A run over a matched word ends within what replaced it.
    const s = replaceInText('Hello world', [{ from: 0, to: 5, italic: true }], 'Hello', 'Hi', true);
    expect(s.runs).toEqual([{ from: 0, to: 2, italic: true }]);
    // A run on a word replaced by nothing goes.
    expect(replaceInText('a bold b', [{ from: 2, to: 6, weight: 700 }], 'bold', '', true).runs).toBeUndefined();
  });

  it('replaces in text layers and copies’ own text, and counts them', () => {
    const d = read({ version: 1, styles: [], frames: [
      { id: 'f1', name: 'Home', w: 200, h: 200, children: [
        { id: 't1', type: 'text', text: 'Sign in to Acme', x: 0, y: 0, w: 100, h: 20 },
        { id: 'r1', type: 'rect', x: 0, y: 0, w: 10, h: 10 },
        { id: 'c1', type: 'instance', of: 'btn', x: 0, y: 40, w: 80, h: 30, overrides: { label: { text: 'Acme login' } } },
      ] },
      { id: 'btn', name: 'Button', component: true, w: 80, h: 30, children: [{ id: 'label', type: 'text', text: 'Go', x: 0, y: 0, w: 80, h: 30 }] },
    ] });
    expect(findText(d, 'acme', false)).toEqual([
      { frame: 'f1', layer: 't1', count: 1 },
      { frame: 'f1', layer: 'c1', override: 'label', count: 1 },
    ]);
    expect(replaceAllText(d, 'acme', 'Mobius', false)).toEqual({ count: 2, layers: 2 });
    expect(d.frames[0]!.children[0]!.text).toBe('Sign in to Mobius');
    expect(d.frames[0]!.children[2]!.overrides!.label!.text).toBe('Mobius login');
    expect(findText(d, 'acme', false)).toEqual([]);
  });
});
