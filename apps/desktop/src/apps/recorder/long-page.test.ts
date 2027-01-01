import { describe, expect, it } from 'vitest';
import { LongPage, TALLEST, type Frame } from './long-page';

/** A made-up page: lines of "words" that differ from each other, as text does. */
function page(width: number, height: number, seed = 1): Frame {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  let n = seed;
  const next = () => { n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff; return (n >>> 8) / 0x7fffff; };
  for (let line = 6; line + 9 < height; line += 18) {
    for (let x = 12; x < width - 20;) {
      const w = 4 + Math.floor(next() * 26), ink = Math.floor(next() * 130);
      if (next() > 0.25) for (let y = line; y < line + 9; y++) for (let k = x; k < Math.min(width - 20, x + w); k++) data.fill(ink, (y * width + k) * 4, (y * width + k) * 4 + 3);
      x += w + 5;
    }
  }
  return { width, height, data };
}
const paint = (f: Frame, x: number, y: number, w: number, h: number, [r, g, b]: readonly number[]) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) f.data.set([r!, g!, b!, 255], (j * f.width + i) * 4); };
const copy = (to: Frame, x: number, y: number, from: Frame, fy: number, rows: number) => { for (let j = 0; j < rows; j++) to.data.set(from.data.subarray((fy + j) * from.width * 4, (fy + j + 1) * from.width * 4), ((y + j) * to.width + x) * 4); };
const blank = (width: number, height: number): Frame => ({ width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) });
const rowsOf = (p: ReturnType<LongPage['finish']>): Frame => { const out = blank(p.width, p.height); for (const b of p.blocks) out.data.set(b.data, b.y * p.width * 4); return out; };
/** How many rows of one picture differ from another's, in the columns given. */
const wrong = (a: Frame, ay: number, b: Frame, by: number, rows: number, ax: number, bx: number, w: number) => {
  let n = 0;
  for (let j = 0; j < rows; j++) for (let i = 0; i < w * 4; i++) if (a.data[((ay + j) * a.width + ax) * 4 + i] !== b.data[((by + j) * b.width + bx) * 4 + i]) { n++; break; }
  return n;
};

const W = 480, H = 400;
/** A window: a bar of its own above, a list at the left, a line below, and a scroll bar, with the page behind them. */
const WORDS = page(340, 2000);
const LIST = page(110, 340, 77);
function windowAt(scroll: number): Frame {
  const f = blank(W, H);
  paint(f, 0, 0, W, 40, [40, 44, 60]); paint(f, 20, 12, 90, 14, [230, 230, 240]);
  paint(f, 0, 40, 110, 340, [238, 240, 244]);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 100; x++) { const i = (y * 110 + x) * 4; if (LIST.data[i]! < 200) f.data.set(LIST.data.subarray(i, i + 4), ((y + 40) * W + x) * 4); }
  copy(f, 110, 40, WORDS, scroll, 340);
  paint(f, 450, 40, 30, 340, [250, 250, 250]);
  paint(f, 466, 40 + Math.round((scroll / 2000) * 340), 8, 58, [150, 150, 150]);
  paint(f, 0, 380, W, 20, [200, 210, 220]); paint(f, 8, 386, 60, 8, [20, 20, 20]);
  return f;
}

describe('a long page', () => {
  it('is joined exactly, with the bars once, the list beside the first screen and no scroll bar', () => {
    const long = new LongPage(windowAt(0));
    for (const at of [7, 60, 180, 181, 330, 500, 700, 760]) expect(long.add(windowAt(at)), `at ${at}`).toBe('added');
    expect(long.add(windowAt(760))).toBe('still');
    expect(long.height).toBe(H + 760);
    const out = rowsOf(long.finish()), start = windowAt(0), end = windowAt(760);
    expect(wrong(out, 40, WORDS, 0, 340 + 760, 110, 0, 338)).toBe(0);
    expect(wrong(out, 0, start, 0, 40, 0, 0, W)).toBe(0);
    expect(wrong(out, H + 740, end, 380, 20, 0, 0, W)).toBe(0);
    // The list is there once, then its own color goes on.
    expect(wrong(out, 40, start, 40, 340, 0, 0, 110)).toBe(0);
    for (const y of [400, 700, 1100]) expect([...out.data.subarray((y * W + 30) * 4, (y * W + 30) * 4 + 3)]).toEqual([238, 240, 244]);
    for (let y = 40; y < H + 740; y++) expect(out.data[(y * W + 470) * 4], `scroll bar in row ${y}`).toBe(250);
  });

  it('leaves out what went by too fast, and goes on from where it is scrolled back to', () => {
    const long = new LongPage(windowAt(0));
    long.add(windowAt(100));
    expect(long.add(windowAt(900))).toBe('lost');
    expect(long.add(windowAt(1300))).toBe('lost');
    expect(long.height).toBe(H + 100);
    expect(long.add(windowAt(240))).toBe('added');
    expect(long.add(windowAt(420))).toBe('added');
    expect(wrong(rowsOf(long.finish()), 40, WORDS, 0, 340 + 420, 110, 0, 338)).toBe(0);
  });

  it('is not made longer by scrolling up and down again', () => {
    const long = new LongPage(windowAt(200));
    expect(long.add(windowAt(300))).toBe('added');
    expect(long.add(windowAt(150))).toBe('still');
    expect(long.add(windowAt(20))).toBe('still');
    expect(long.add(windowAt(260))).toBe('still');
    expect(long.add(windowAt(380))).toBe('added');
    expect(long.height).toBe(H + 180);
    expect(wrong(rowsOf(long.finish()), 40, WORDS, 200, 340 + 180, 110, 0, 338)).toBe(0);
  });

  it('is not taken in by something moving on a page that stands still', () => {
    const film = (n: number) => { const f = windowAt(50); copy(f, 110, 60, page(340, 60, 500 + n), 0, 60); return f; };
    const long = new LongPage(film(0));
    for (let n = 1; n < 5; n++) expect(long.add(film(n))).toBe('still');
    expect(long.height).toBe(H);
  });

  it('never joins rows that are all alike', () => {
    const lines = (scroll: number) => { const f = blank(W, H); for (let y = 0; y < H; y++) if ((y + scroll) % 20 < 2) paint(f, 0, y, W, 1, [90, 90, 90]); return f; };
    const long = new LongPage(lines(0));
    expect(long.add(lines(7))).toBe('lost');
    expect(long.height).toBe(H);
  });

  it('takes the noise of a screen as no difference', () => {
    const noisy = (at: number, by: number) => { const f = windowAt(at); for (let i = 0; i < f.data.length; i++) if (i % 4 < 3) f.data[i] = f.data[i]! + ((i * 7 + by) % 5) - 2; return f; };
    const long = new LongPage(noisy(0, 1));
    expect(long.add(noisy(130, 3))).toBe('added');
    expect(long.height).toBe(H + 130);
  });

  it('ends at the tallest a picture gets, and when the window changes size', () => {
    const tall = page(200, TALLEST + 900, 5);
    const at = (y: number) => { const f = blank(200, H); copy(f, 0, 0, tall, y, H); return f; };
    const long = new LongPage(at(0));
    let y = 0, got = '';
    while (got !== 'full') { y += 250; got = long.add(at(y)); expect(got).toMatch(/added|full/); }
    expect(long.height).toBeLessThanOrEqual(TALLEST);
    expect(long.height).toBeGreaterThan(TALLEST - 260);
    expect(long.finish().blocks.reduce((n, b) => n + b.rows, 0)).toBe(long.height);
    expect(long.add(blank(200, 300))).toBe('resized');
  });
});
