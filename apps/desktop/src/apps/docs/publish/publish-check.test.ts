import { describe, expect, it } from 'vitest';
import { checkPublication, pictureDpi } from './publish-check';
import type { Flowed } from './publish-flow';
import { newPublication } from './publish-format';

describe('the check before printing', () => {
  it('reads a picture’s dots an inch at its frame’s size, covering or shown whole', () => {
    const frame = { id: 'p1', kind: 'picture' as const, x: 0, y: 0, w: 101.6, h: 50.8 };
    expect(pictureDpi(frame, { w: 1200, h: 1200 })).toBe(300);
    expect(pictureDpi({ ...frame, fit: 'fit' }, { w: 1200, h: 1200 })).toBe(600);
  });

  it('finds words that don’t fit, empty, missing and coarse pictures, text past the margins and edges short of the bleed', () => {
    const pub = newPublication('a4', 2, false);
    pub.stories.s1 = 'Lots';
    pub.pages[0]!.items.push(
      { id: 'p1', kind: 'picture', x: 15, y: 15, w: 50, h: 50 },
      { id: 'p2', kind: 'picture', x: 15, y: 70, w: 50, h: 50, src: 'F files/gone.png' },
      { id: 'p3', kind: 'picture', x: 15, y: 130, w: 100, h: 100, src: 'F files/small.png' },
      { id: 'p4', kind: 'picture', x: 15, y: 130, w: 20, h: 20, src: 'F files/big.png' },
      { id: 's1', kind: 'shape', shape: 'rect', x: 0, y: 260, w: 210, h: 37 },
      { id: 's2', kind: 'shape', shape: 'rect', x: -3, y: -3, w: 216, h: 20 },
      { id: 't9', kind: 'text', story: 's9', x: 5, y: 5, w: 40, h: 10 },
    );
    pub.stories.s9 = '';
    const flowed = new Map<string, Flowed>([
      ['s1', { html: new Map([['t1', '<p>a</p>'], ['t2', '<p>b</p>']]), overset: true, left: 12 }],
    ]);
    const pictures = new Map([['F files/gone.png', null], ['F files/small.png', { w: 400, h: 400 }], ['F files/big.png', { w: 2000, h: 2000 }]]);
    const issues = checkPublication(pub, flowed, pictures);
    expect(issues.map((i) => [i.kind, i.id])).toEqual([
      ['no-picture', 'p1'], ['missing-picture', 'p2'], ['coarse-picture', 'p3'], ['short-of-bleed', 's1'], ['past-margin', 't9'], ['overset', 't2'],
    ]);
    expect(issues.find((i) => i.kind === 'overset')!.text).toBe('12 words don’t fit in the text on page 2.');
    expect(issues.find((i) => i.kind === 'coarse-picture')!.text).toContain('prints at 102 dots an inch');
  });
});
