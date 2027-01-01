/**
 * A long page as one picture (docs/design/recorder.md): while the person scrolls, each picture of the window is matched
 * with the one before it, and what has newly come into view is added at the bottom.
 *
 * What stays still while the page moves is found, not asked for: a program's own bars above and below the page are kept
 * once, a list beside it is kept beside the first screen, and a scroll bar is painted out. A picture that cannot be
 * matched is never joined by guessing: it is left out until the person has scrolled back to where one matches.
 */

export interface Frame { width: number; height: number; data: Uint8ClampedArray }

/** The tallest a picture gets: beyond this the window can no longer draw it whole. */
export const TALLEST = 16_000;
/** And the most points in it, for a very wide window. */
const MOST_POINTS = 50_000_000;
/** Each row is known by this many light values across it. */
const ACROSS = 64;
/** How different two light values are before they count as different: what a screen's own encoding changes is less. */
const NEAR = 10;
/** The most of the window's height that bars above, and bars below, can take. */
const MOST_ABOVE = 0.35, MOST_BELOW = 0.25;
/** The most places compared for each distance tried. */
const SAMPLES = 2500;
/** How much of what changed the scrolling has to explain, and how much better than any other distance. */
const SURE = 0.8, CLEAR = 0.05;
const BANDS = 16;
/** A scroll bar is never wider than this. */
const SCROLL_BAR = 48;
/** Rows are kept in blocks this tall, so nothing is copied as the picture grows. */
const BLOCK = 1024;

/** The light of each row, in `ACROSS` steps from left to right. */
export function lightOf(f: Frame): Float32Array {
  const { width, height, data } = f, out = new Float32Array(height * ACROSS);
  for (let c = 0; c < ACROSS; c++) {
    const from = Math.floor((c * width) / ACROSS), to = Math.max(from + 1, Math.floor(((c + 1) * width) / ACROSS)), step = Math.max(1, Math.floor((to - from) / 16));
    for (let y = 0; y < height; y++) {
      let sum = 0, n = 0;
      for (let x = from; x < to; x += step) { const i = (y * width + x) * 4; sum += data[i]! * 0.299 + data[i + 1]! * 0.587 + data[i + 2]! * 0.114; n++; }
      out[y * ACROSS + c] = sum / n;
    }
  }
  return out;
}

/** How the page moved between two pictures: `by` rows up (0: it stood still), and the rows above and below that did not move. */
export interface Moved { by: number; above: number; below: number }

/** How far the page scrolled from `was` to `now`, or null when that cannot be said for sure. */
export function movedBetween(was: Float32Array, now: Float32Array, height: number): Moved | null {
  const same = (y: number) => { for (let c = 0; c < ACROSS; c++) if (Math.abs(was[y * ACROSS + c]! - now[y * ACROSS + c]!) > 2) return false; return true; };
  let above = 0, below = 0;
  while (above < height * MOST_ABOVE && same(above)) above++;
  while (below < height * MOST_BELOW && same(height - 1 - below)) below++;
  // The places that say something: an edge, between a row and the one above it, that was not there before.
  const places: number[] = [];
  // And in how much of the window, in bands from top to bottom.
  const written = new Set<number>(), changed = new Set<number>();
  for (let y = Math.max(1, above); y < height - below; y++) {
    const band = Math.floor((y * BANDS) / height);
    for (let c = 0; c < ACROSS; c++) {
      const i = y * ACROSS + c;
      if (Math.abs(now[i]! - now[i - ACROSS]!) <= NEAR) continue;
      written.add(band);
      if (Math.abs(now[i]! - was[i]!) > NEAR || Math.abs(now[i - ACROSS]! - was[i - ACROSS]!) > NEAR) { places.push(i); changed.add(band); }
    }
  }
  const still: Moved = { by: 0, above, below };
  if (places.length < 12) return still;
  const every = Math.max(1, Math.ceil(places.length / SAMPLES));
  const top = above, bottom = height - below;
  const share = (by: number, step: number): number => {
    let seen = 0, right = 0;
    for (let k = 0; k < places.length; k += step) {
      const i = places[k]!, y = Math.floor(i / ACROSS) + by;
      if (y <= top || y >= bottom) continue;
      seen++;
      const j = i + by * ACROSS;
      if (Math.abs(now[i]! - was[j]!) <= NEAR && Math.abs(now[i - ACROSS]! - was[j - ACROSS]!) <= NEAR) right++;
    }
    // Too little in common is no match, however well it fits.
    return seen * step < 12 || seen < (places.length / step) * 0.1 ? 0 : right / seen;
  };
  const farthest = Math.floor((bottom - top) * 0.85);
  const scores = new Float32Array(farthest * 2 + 1);
  let best = 0;
  for (let by = -farthest; by <= farthest; by++) {
    if (!by) continue;
    const s = share(by, every);
    scores[by + farthest] = s;
    if (!best || s > scores[best + farthest]!) best = by;
  }
  let next = 0;
  for (let by = -farthest; by <= farthest; by++) if (Math.abs(by - best) > 3 && scores[by + farthest]! > next) next = scores[by + farthest]!;
  const sure = best ? share(best, 1) : 0;
  if (sure >= SURE && scores[best + farthest]! - next >= CLEAR) return { by: best, above, below };
  // A film or a blinking light on a page that is otherwise still.
  return changed.size < written.size * 0.6 ? still : null;
}

const differs = (a: Uint8ClampedArray, i: number, b: Uint8ClampedArray, j: number) => Math.abs(a[i]! - b[j]!) > NEAR || Math.abs(a[i + 1]! - b[j + 1]!) > NEAR || Math.abs(a[i + 2]! - b[j + 2]!) > NEAR;

export type Added = 'added' | 'still' | 'lost' | 'full' | 'resized';

export class LongPage {
  readonly width: number;
  /** One window's height. */
  readonly screen: number;
  private readonly tallest: number;
  private readonly first: Frame;
  private was: Frame;
  private light: Float32Array;
  /** Where the last matched picture stands, and the lowest one. */
  private at = 0;
  private low = 0;
  /** The rows above and below that stand still. Plain rows of the page look so too, so the fewest above are the bar. */
  private above = Infinity;
  private below = 0;
  private leastBelow = Infinity;
  /** The columns that move with the page: from `left` up to `right`. */
  private left: number;
  private right: number;
  /** Where the scroll bar begins. */
  private bar: number;
  private readonly blocks: Uint8ClampedArray[] = [];
  private plain: Uint8ClampedArray | null = null;

  constructor(first: Frame) {
    this.width = first.width;
    this.screen = first.height;
    this.tallest = Math.max(first.height, Math.min(TALLEST, Math.floor(MOST_POINTS / first.width)));
    this.first = first;
    this.was = first;
    this.light = lightOf(first);
    this.left = first.width;
    this.right = 0;
    this.bar = first.width;
    for (let y = 0; y < first.height; y++) this.put(y, first, y, 0, first.width);
  }

  get height(): number { return this.low + this.screen; }

  /** The window as it is now. Its pixels are kept until the next one that matches. */
  add(now: Frame): Added {
    if (now.width !== this.width || now.height !== this.screen) return 'resized';
    const light = lightOf(now), moved = movedBetween(this.light, light, this.screen);
    if (!moved) return 'lost';
    const { by } = moved;
    if (by) {
      this.above = Math.min(this.above, moved.above);
      this.below = Math.max(this.below, moved.below);
      this.leastBelow = Math.min(this.leastBelow, moved.below);
      this.sides(now, by);
    }
    this.at += by;
    const newer = this.at - this.low;
    const full = this.at + this.screen > this.tallest;
    if (!full) {
      if (newer > 0 || (newer === 0 && this.low > 0)) this.draw(now, newer);
      if (newer > 0) this.low = this.at;
    }
    this.was = now;
    this.light = light;
    return full ? 'full' : newer > 0 ? 'added' : 'still';
  }

  /** The finished picture, a block of rows at a time from the top. */
  finish(): { width: number; height: number; blocks: { y: number; rows: number; data: Uint8ClampedArray }[] } {
    const { height } = this;
    if (this.low > 0 && this.bar < this.width) for (let y = this.above; y < height - this.leastBelow; y++) this.fill(y, this.bar, this.width);
    return { width: this.width, height, blocks: this.blocks.slice(0, Math.ceil(height / BLOCK)).map((data, i) => { const rows = Math.min(BLOCK, height - i * BLOCK); return { y: i * BLOCK, rows, data: data.subarray(0, rows * this.width * 4) }; }) };
  }

  /** Which columns move with the page, and which are a scroll bar. */
  private sides(now: Frame, by: number): void {
    const { width: w, was } = this, a = was.data, b = now.data, from = this.above, to = this.screen - this.below;
    const changes = (x: number) => { let n = 0; for (let y = from; y < to; y++) { const i = (y * w + x) * 4; if (differs(a, i, b, i) && ++n > 1) return true; } return false; };
    for (let x = 0; x < this.left; x++) if (changes(x)) { this.left = x; break; }
    for (let x = w - 1; x >= this.right; x--) if (changes(x)) { this.right = x + 1; break; }
    // The scroll bar moves too, but not as the page does.
    for (let x = w - 1; x >= Math.max(0, w - SCROLL_BAR); x--) {
      let changed = 0, right = 0;
      for (let y = Math.max(from, from - by); y < Math.min(to, to - by); y++) {
        const i = (y * w + x) * 4;
        if (!differs(a, i, b, i)) continue;
        changed++;
        if (!differs(a, i + by * w * 4, b, i)) right++;
      }
      if (changed <= 1) continue;
      if (right / changed >= 0.6) break;
      this.bar = Math.min(this.bar, x);
    }
  }

  /** Adds a picture whose lowest row is `newer` rows below what there is. */
  private draw(now: Frame, newer: number): void {
    const bottom = this.screen - this.below;
    // It takes over halfway down what the two have in common: clear of a header that shrinks, and over what floated
    // near the bottom of the last one.
    const join = Math.max(0, bottom - newer), from = join > this.above ? Math.floor((this.above + join) / 2) : join;
    const begun = this.screen - this.below;
    for (let y = from; y < this.screen; y++) {
      const to = this.at + y;
      if (y >= bottom) { this.put(to, now, y, 0, this.width); continue; }
      if (this.left < this.right) this.put(to, now, y, this.left, this.right);
      if (to >= begun) { this.fill(to, 0, this.left); this.fill(to, this.right, this.width); }
    }
  }

  private row(y: number): [Uint8ClampedArray, number] {
    const n = Math.floor(y / BLOCK);
    while (this.blocks.length <= n) this.blocks.push(new Uint8ClampedArray(BLOCK * this.width * 4));
    return [this.blocks[n]!, (y % BLOCK) * this.width * 4];
  }
  private put(y: number, f: Frame, row: number, from: number, to: number): void {
    if (from >= to) return;
    const [block, at] = this.row(y), i = row * this.width * 4;
    block.set(f.data.subarray(i + from * 4, i + to * 4), at + from * 4);
  }
  private fill(y: number, from: number, to: number): void {
    if (from >= to) return;
    const [block, at] = this.row(y);
    block.set((this.plain ??= this.plainRow()).subarray(from * 4, to * 4), at + from * 4);
  }
  /** Each column's commonest color in the first picture: what stands beside the page, without what is written there. */
  private plainRow(): Uint8ClampedArray {
    const { width: w, first } = this, out = new Uint8ClampedArray(w * 4), from = this.above, to = this.screen - this.below;
    const whole = new Uint32Array(first.data.buffer, first.data.byteOffset, w * this.screen), row = new Uint32Array(out.buffer);
    const count = new Map<number, number>();
    for (let x = 0; x < w; x++) {
      count.clear();
      let most = 0;
      for (let y = from; y < to; y++) { const v = whole[y * w + x]!, n = (count.get(v) ?? 0) + 1; count.set(v, n); if (n > most) { most = n; row[x] = v; } }
    }
    return out;
  }
}
