import { describe, expect, it } from 'vitest';
import { parseDesign, writeDesign, type DesignDoc } from './design-format';
import { frameSvg } from './design-svg';
import { smartMoves } from './design-present';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if ('error' in r) throw new Error(r.error); return r.doc; };

describe('prototype links', () => {
  it('read and write how a link comes in, whether it opens over, and a frame’s screen', () => {
    const d = read({ version: 1, frames: [
      { id: 'f1', h: 1600, screen: 852, children: [
        { id: 'a', link: 'f2', transition: 'slide', overlay: true },
        { id: 'b', link: 'back', overlay: true, transition: 'spin' },
        { id: 'c', transition: 'slide' },
      ] },
      { id: 'f2', children: [] },
    ] });
    const [a, b, c] = d.frames[0]!.children;
    expect(d.frames[0]!.screen).toBe(852);
    expect([a!.link, a!.transition, a!.overlay]).toEqual(['f2', 'slide', true]);
    // Back never opens over; a made-up transition and one with no link are dropped.
    expect([b!.overlay, b!.transition, c!.transition]).toEqual([undefined, undefined, undefined]);
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });
});

describe('smart animate', () => {
  const doc = () => read({ version: 1, frames: [
    { id: 'f1', w: 400, h: 300, children: [
      { id: 'a', name: 'Card', x: 20, y: 20, w: 100, h: 50 },
      { id: 'b', name: 'Dot', x: 0, y: 0, w: 10, h: 10, opacity: 0.5 },
      { id: 'c', name: 'Dot', x: 50, y: 50, w: 10, h: 10 },
      { id: 'g', name: 'Gone', x: 0, y: 0, w: 10, h: 10 },
    ] },
    { id: 'f2', w: 400, h: 300, children: [
      { id: 'a2', name: 'Card', x: 40, y: 60, w: 200, h: 100, link: 'f1', transition: 'smart' },
      { id: 'b2', name: 'Dot', x: 0, y: 0, w: 10, h: 10 },
      { id: 'c2', name: 'Dot', x: 50, y: 50, w: 10, h: 10 },
      { id: 'n2', name: 'New', x: 5, y: 5, w: 10, h: 10 },
      { id: 'h2', name: 'Card', x: 0, y: 0, w: 10, h: 10, hidden: true },
    ] },
  ] });

  it('is read and written as a link transition', () => {
    const d = doc();
    expect(d.frames[1]!.children[0]!.transition).toBe('smart');
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });

  it('moves each layer from the one of the same name, in order, and fades in the rest', () => {
    const d = doc();
    const moves = smartMoves(d.frames[0]!, d.frames[1]!);
    // Card: from 20,20 100x50 to 40,60 200x100 = half size, placed so its corner lands on the old one.
    expect(moves.get('a2')).toEqual({ from: 'translate(0px, -10px) scale(0.5, 0.5)', opacity: 1 });
    // The first Dot comes from the first, fading up from its old opacity; the second did not move.
    expect(moves.get('b2')).toEqual({ from: 'none', opacity: 0.5 });
    expect(moves.get('c2')).toEqual({ from: 'none', opacity: 1 });
    expect(moves.get('n2')).toEqual({ from: null, opacity: 0 });
    expect(moves.has('h2')).toBe(false);
  });

  it('tags the top-level layers when asked, and only then', () => {
    const d = doc();
    const tagged = frameSvg(d, d.frames[1]!, {}, () => 0, { tag: true });
    expect(tagged.match(/data-layer="([^"]+)"/g)).toEqual(['data-layer="a2"', 'data-layer="b2"', 'data-layer="c2"', 'data-layer="n2"']);
    expect(frameSvg(d, d.frames[1]!, {}, () => 0)).not.toContain('data-layer');
  });
});
