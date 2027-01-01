import { describe, expect, it } from 'vitest';
import { parsePart, writePart, type Part } from './cad-format';
import { Block, doneAt, newMill, pathLines, readMill, stepAt, timeWords, toolAt } from './cad-mill';

const base64 = (v: number[]) => btoa(String.fromCharCode(...new Uint8Array(new Float32Array(v).buffer)));
/** A 20 by 20 by 10 block with one 4 mm slot across it, 6 deep. */
const data = {
  moves: base64([2, 10, 15, 0, 2, 10, 4, 1, 18, 10, 4, 1, 18, 10, 15, 0]), min: [0, 0, 0] as [number, number, number], max: [20, 20, 10] as [number, number, number], zero: [0, 0, 10] as [number, number, number], notes: [],
  tools: [{ name: '4 mm flat cutter', drill: false, d: 4, rpm: 10000, feed: 100, deep: 1 }], ops: [{ says: 'Clear around and inside', tool: 0, first: 0, count: 4, minutes: 3 }], files: [],
};

describe('CAD toolpaths', () => {
  it('keeps what it is cut from and with in the part’s file', () => {
    const part = { version: 1, shapes: [] } as Part;
    part.mill = { ...newMill(part), cutters: [{ d: 6, flutes: 3, feed: 800 }, { d: 2 }], zero: 'middle', tabs: false };
    const back = parsePart(writePart(part));
    expect('part' in back && back.part.mill).toEqual(part.mill);
    const odd = parsePart('{"version":1,"shapes":[],"mill":{"cutters":[{"d":"x"},{"d":-4},{"d":3}],"machine":"laser","of":"gone"}}');
    expect('part' in odd && odd.part.mill).toEqual({ material: 'Aluminum', machine: 'grbl', cutters: [{ d: 3 }] });
  });

  it('times each move, and draws cutting and air apart', () => {
    const job = readMill(data, 'Wood');
    expect(job.minutes).toBe(3);
    expect(job.ends[3]).toBeCloseTo(3);
    expect(job.ends[2]! - job.ends[1]!).toBeGreaterThan(job.ends[1]!);
    expect([doneAt(job, 0), doneAt(job, 3), stepAt(job, 2)]).toEqual([1, 4, 0]);
    const lines = pathLines(job);
    expect([lines.cut.length, lines.air.length, lines.cuts.at(-1)]).toEqual([12, 6, 2]);
    expect([timeWords(0.2), timeWords(52.4), timeWords(120), timeWords(185)]).toEqual(['under a minute', '52 min', '2 h', '3 h 5 min']);
  });

  it('cuts the block as the cutter goes, forward and back again', () => {
    const block = new Block(readMill(data, 'Wood'), 80);
    block.to(4);
    expect([block.at(10, 10), block.at(10, 11.5), block.at(10, 13), block.at(1, 10)]).toEqual([4, 4, 10, 4]);
    block.to(2);
    expect([block.at(2, 10), block.at(10, 10)]).toEqual([4, 10]);
    block.to(3);
    expect(block.at(10, 10)).toBe(4);
    // Every wall and top closes: what looks up and down covers the same ground.
    const s = block.surface();
    let up = 0, down = 0;
    for (let i = 0; i < s.length; i += 18) {
      const area = ((s[i + 6]! - s[i]!) * (s[i + 13]! - s[i + 1]!) - (s[i + 12]! - s[i]!) * (s[i + 7]! - s[i + 1]!)) / 2;
      if (s[i + 5] === 1) up += area; else if (s[i + 5] === -1) down += area;
    }
    expect(up).toBeGreaterThan(400);
    expect(up).toBeLessThan(440);
    expect(down).toBeCloseTo(-up, 0);
    expect(toolAt({ d: 4, drill: true }, [0, 0, 1], 20).length % 18).toBe(0);
  });
});
