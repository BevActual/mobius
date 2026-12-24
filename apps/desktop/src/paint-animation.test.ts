import { describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
import { ANIMATION, animatedPng, chunksOf, readAnimation } from './paint-animation';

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
    expect(readAnimation(JSON.stringify(ANIMATION))).toEqual({ settings: ANIMATION });
    expect(readAnimation('{"fps":600,"before":-2,"after":9,"hold":0,"loop":false,"length":48}')).toEqual({ settings: { fps: 60, before: 0, after: 3, hold: 1, loop: false, length: 48 } });
  });

  it('knows a flipbook from before the timeline', () => {
    expect(readAnimation('{"fps":8,"onion":2,"background":false}')).toEqual({ settings: { fps: 8, before: 2, after: 2, hold: 1, loop: true }, flipbook: { background: false } });
    expect(readAnimation('{}')!.flipbook).toEqual({ background: true });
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

  it('holds a frame for as long as it is held, and plays once when it does not loop', () => {
    const cs = chunksOf(animatedPng([png(10), png(200)], 24, [3, 1], false));
    const u = (c: { data: Uint8Array }) => new DataView(c.data.buffer, c.data.byteOffset);
    expect([u(cs[1]!).getUint32(0), u(cs[1]!).getUint32(4)]).toEqual([2, 1]);
    expect(cs.filter((c) => c.type === 'fcTL').map((c) => [u(c).getUint16(20), u(c).getUint16(22)])).toEqual([[3, 24], [1, 24]]);
  });
});
