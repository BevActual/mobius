import { describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
import { ANIMATION, animatedPng, chunksOf, frameShows, framesOf, readAnimation } from './paint-animation';

const L = (id: string, visible = true) => ({ id, visible });
// Top first, as Paint lists them: three frames over the paper.
const layers = [L('c'), L('b'), L('hid', false), L('a'), L('paper')];

/** A 2 × 1 PNG of one grey. */
function png(grey: number): Uint8Array {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 0;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from([0, grey, grey]))), chunk('IEND', Buffer.alloc(0))]));
}

describe('animation frames', () => {
  it('reads its settings, kept in range, and nothing when off', () => {
    expect(readAnimation(null)).toBeNull();
    expect(readAnimation('{bad')).toBeNull();
    expect(readAnimation('{"fps":60,"onion":-2,"background":false}')).toEqual({ fps: 24, onion: 0, background: false });
    expect(readAnimation('{}')).toEqual(ANIMATION);
  });

  it('plays the layers bottom first, leaving out hidden ones and the background', () => {
    expect(framesOf(layers, ANIMATION).map((l) => l.id)).toEqual(['a', 'b', 'c']);
    expect(framesOf(layers, { ...ANIMATION, background: false }).map((l) => l.id)).toEqual(['paper', 'a', 'b', 'c']);
  });

  it('shows the frame over the background, the ones either side faint, the rest hidden', () => {
    const shows = frameShows(layers, { ...ANIMATION, onion: 1 }, 'b');
    expect(shows).toEqual([
      { kind: 'onion', side: 1, away: 1 }, { kind: 'as-is' }, { kind: 'hidden' }, { kind: 'onion', side: -1, away: 1 }, { kind: 'as-is' },
    ]);
    expect(frameShows(layers, ANIMATION, 'a', 0).map((s) => s.kind)).toEqual(['hidden', 'hidden', 'hidden', 'as-is', 'as-is']);
    // A hidden layer marked still shows (as itself) so it isn't lost; nothing else does.
    expect(frameShows(layers, ANIMATION, 'hid').map((s) => s.kind)).toEqual(['hidden', 'hidden', 'as-is', 'hidden', 'as-is']);
  });

  it('joins frames into an animated PNG that loops at the speed asked', () => {
    const out = animatedPng([png(10), png(200), png(90)], 12);
    const cs = chunksOf(out);
    expect(cs.map((c) => c.type)).toEqual(['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'fcTL', 'fdAT', 'IEND']);
    const actl = new DataView(cs[1]!.data.buffer, cs[1]!.data.byteOffset);
    expect([actl.getUint32(0), actl.getUint32(4)]).toEqual([3, 0]);
    const fctl = new DataView(cs[4]!.data.buffer, cs[4]!.data.byteOffset);
    expect([fctl.getUint32(0), fctl.getUint32(4), fctl.getUint16(20), fctl.getUint16(22)]).toEqual([1, 2, 1, 12]);
    // The second frame's pixels, after its sequence number.
    expect([...zlib.inflateSync(Buffer.from(cs[5]!.data.subarray(4)))]).toEqual([0, 200, 200]);
    expect(new DataView(cs[5]!.data.buffer, cs[5]!.data.byteOffset).getUint32(0)).toBe(2);
  });
});
