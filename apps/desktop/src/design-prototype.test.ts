import { describe, expect, it } from 'vitest';
import { parseDesign, writeDesign, type DesignDoc } from './design-format';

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
