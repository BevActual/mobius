/**
 * CAD's toolpaths: what a part is cut from and with, kept in its file as `mill`; the paths the host works out from it
 * (cad_mill.rs), timed; and the block as the cutter leaves it at any moment, to look at.
 */
import type { CadMillData } from '@mobius/shared';
import type { Finish, MillSetup, Part, Vec3 } from './cad-format';

/** What it may be cut from (cad_mill.rs, STUFF), and how each looks. */
export const STUFF: readonly { name: string; colour: string; metal: number; rough: number }[] = [
  { name: 'Aluminum', colour: '#c3c8ce', metal: 0.3, rough: 0.55 }, { name: 'Brass', colour: '#d1a94f', metal: 0.35, rough: 0.5 }, { name: 'Steel', colour: '#9aa1a9', metal: 0.35, rough: 0.55 }, { name: 'Stainless steel', colour: '#b4b9be', metal: 0.35, rough: 0.5 },
  { name: 'Wood', colour: '#c89b66', metal: 0, rough: 0.8 }, { name: 'Plywood or MDF', colour: '#b8935f', metal: 0, rough: 0.9 }, { name: 'Acrylic', colour: '#9cc7e8', metal: 0, rough: 0.2 }, { name: 'Plastic', colour: '#d9dbe0', metal: 0, rough: 0.5 }, { name: 'Foam', colour: '#e9a9b8', metal: 0, rough: 0.95 },
];
export const MACHINES = [
  { value: 'grbl', label: 'Hobby machine (GRBL)', says: 'One file for each tool, in the order to run them.' },
  { value: 'linuxcnc', label: 'LinuxCNC or Mach3', says: 'One file, with tool changes.' },
  { value: 'fanuc', label: 'Fanuc or Haas', says: 'One file, with tool changes.' },
] as const;
const OF_FINISH: Record<Finish, string> = { plastic: 'Plastic', steel: 'Steel', polished: 'Stainless steel', black: 'Steel', paint: 'Steel', cast: 'Aluminum', brass: 'Brass', rubber: 'Plastic' };

/** Toolpaths not set up yet: what the part looks to be made of, and a cutter most people have. */
export function newMill(part: Part, of?: string): MillSetup {
  const c = part.components?.find((x) => x.id === of);
  return { ...(c ? { of: c.id } : {}), material: c ? OF_FINISH[c.finish ?? 'plastic'] : 'Aluminum', machine: 'grbl', cutters: [{ d: 6, flutes: 2 }], stock: { side: 10, top: 0 } };
}

export interface MillJob extends Omit<CadMillData, 'moves'> {
  /** Each move's end (x, y, z), and 0 through the air or 1 cutting. */
  moves: Float32Array;
  /** The minute each move ends at. */
  ends: Float32Array;
  minutes: number;
  colour: string; metal: number; rough: number;
}
const AIR = 4000;
export function readMill(d: CadMillData, material: string): MillJob {
  const moves = new Float32Array(Uint8Array.from(atob(d.moves), (c) => c.charCodeAt(0)).buffer), n = moves.length / 4, ends = new Float32Array(n);
  let done = 0;
  for (const op of d.ops) {
    const feed = d.tools[op.tool]!.feed;
    let sum = 0;
    for (let i = op.first; i < op.first + op.count; i++) { if (i > op.first) sum += Math.hypot(moves[i * 4]! - moves[i * 4 - 4]!, moves[i * 4 + 1]! - moves[i * 4 - 3]!, moves[i * 4 + 2]! - moves[i * 4 - 2]!) / (moves[i * 4 + 3] ? feed : AIR); ends[i] = sum; }
    // Going down is slower than along: the host's own time for the stretch holds.
    for (let i = op.first; i < op.first + op.count; i++) ends[i] = done + (sum ? (ends[i]! / sum) * op.minutes : 0);
    done += op.minutes;
  }
  const { colour, metal, rough } = STUFF.find((s) => s.name === material) ?? STUFF[0]!;
  return { ...d, moves, ends, minutes: done, colour, metal, rough };
}
/** How many whole moves are done at a minute. */
export function doneAt(job: Pick<MillJob, 'ends'>, minute: number): number {
  let lo = 0, hi = job.ends.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (job.ends[m]! <= minute + 1e-6) lo = m + 1; else hi = m; }
  return lo;
}
export const stepAt = (job: Pick<MillJob, 'ops'>, moves: number): number => Math.max(0, job.ops.findIndex((o) => moves < o.first + o.count));
/** `52 min`, `3 h 5 min`. */
export function timeWords(minutes: number): string {
  if (minutes < 1) return 'under a minute';
  const m = Math.round(minutes);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** The paths as lines to draw, cutting and through the air apart, and how many of each there are by every move. */
export function pathLines(job: Pick<MillJob, 'moves'>): { cut: Float32Array; air: Float32Array; cuts: Uint32Array } {
  const M = job.moves, n = M.length / 4, cuts = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) cuts[i + 1] = cuts[i]! + (i > 0 && M[i * 4 + 3] ? 1 : 0);
  const cut = new Float32Array(cuts[n]! * 6), air = new Float32Array(Math.max(0, n - 1 - cuts[n]!) * 6);
  let c = 0, a = 0;
  for (let i = 1; i < n; i++) {
    const to = M[i * 4 + 3] ? cut : air, at = M[i * 4 + 3] ? c : a;
    for (let k = 0; k < 3; k++) { to[at + k] = M[i * 4 - 4 + k]!; to[at + 3 + k] = M[i * 4 + k]!; }
    if (M[i * 4 + 3]) c += 6; else a += 6;
  }
  return { cut, air, cuts };
}

/** How many places a stretch of cutting may be stamped at in all, so going to the end takes about a second at most. */
const WORK = 1.2e8;
const KEPT = 24;
/** The block on a grid seen from above: how tall it still is at each place. */
export class Block {
  readonly cell: number;
  readonly w: number;
  readonly h: number;
  private tall: Float32Array;
  private done = 0;
  /** The block as it was after so many moves, to go back from. */
  private kept: { done: number; tall: Float32Array }[] = [];
  private readonly tools: Uint8Array;

  constructor(private readonly job: Pick<MillJob, 'moves' | 'min' | 'max' | 'ops' | 'tools'>, across = 340) {
    const [x, y] = [job.max[0] - job.min[0], job.max[1] - job.min[1]], n = job.moves.length / 4;
    this.tools = new Uint8Array(n);
    let area = 0;
    for (const op of job.ops) {
      const r = job.tools[op.tool]!.d / 2;
      this.tools.fill(op.tool, op.first, op.first + op.count);
      for (let i = op.first + 1; i < op.first + op.count; i++) if (job.moves[i * 4 + 3]) area += Math.PI * r * r * Math.hypot(job.moves[i * 4]! - job.moves[i * 4 - 4]!, job.moves[i * 4 + 1]! - job.moves[i * 4 - 3]!);
    }
    // Stamping a round cutter every cell along the way costs its area for each cell: with the cell's size cubed.
    this.cell = Math.max(Math.max(x, y) / across, Math.cbrt(area / WORK));
    this.w = Math.max(1, Math.ceil(x / this.cell));
    this.h = Math.max(1, Math.ceil(y / this.cell));
    this.tall = new Float32Array(this.w * this.h).fill(job.max[2]);
    this.kept.push({ done: 0, tall: this.tall.slice() });
  }

  /** How tall it is at a place now. */
  at(x: number, y: number): number { return this.tall[Math.floor((y - this.job.min[1]) / this.cell) * this.w + Math.floor((x - this.job.min[0]) / this.cell)]!; }

  /** The block after that many moves. */
  to(moves: number): void {
    const n = this.job.moves.length / 4, want = Math.max(0, Math.min(n, moves));
    const from = this.kept.filter((k) => k.done <= want).at(-1)!;
    if (want < this.done || from.done > this.done) { this.tall = from.tall.slice(); this.done = from.done; }
    const every = Math.ceil(n / KEPT);
    while (this.done < want) {
      this.move(this.done++);
      if (this.done % every === 0 && this.done > this.kept.at(-1)!.done) this.kept.push({ done: this.done, tall: this.tall.slice() });
    }
  }
  private move(i: number): void {
    const M = this.job.moves;
    if (!M[i * 4 + 3]) return;
    const r = this.job.tools[this.tools[i]!]!.d / 2, { cell, w, h, tall } = this, [ox, oy, low] = this.job.min;
    const first = i === 0 || this.tools[i - 1] !== this.tools[i], x0 = M[i * 4 - (first ? 0 : 4)]!, y0 = M[i * 4 + 1 - (first ? 0 : 4)]!, z0 = M[i * 4 + 2 - (first ? 0 : 4)]!, x1 = M[i * 4]!, y1 = M[i * 4 + 1]!, z1 = M[i * 4 + 2]!;
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / cell)), r2 = r * r;
    for (let s = 1; s <= n; s++) {
      const t = s / n, x = x0 + (x1 - x0) * t - ox, y = y0 + (y1 - y0) * t - oy, z = Math.max(low, z0 + (z1 - z0) * t);
      const a = Math.max(0, Math.ceil((y - r) / cell - 0.5)), b = Math.min(h - 1, Math.floor((y + r) / cell - 0.5));
      for (let row = a; row <= b; row++) {
        const dy = (row + 0.5) * cell - y, half = Math.sqrt(Math.max(0, r2 - dy * dy)), c = Math.max(0, Math.ceil((x - half) / cell - 0.5)), d = Math.min(w - 1, Math.floor((x + half) / cell - 0.5));
        for (let q = row * w + c, end = row * w + d; q <= end; q++) if (tall[q]! > z) tall[q] = z;
      }
    }
  }

  /** Its surface as triangles with the way each corner looks: flat tops joined along rows, and the walls between them. */
  surface(): Float32Array {
    const { tall, w, h, cell } = this, [ox, oy, low] = this.job.min, floor = low + 0.001;
    let out = new Float32Array(1 << 18), n = 0;
    const four = (p: readonly number[], nx: number, ny: number, nz: number) => {
      if (n + 36 > out.length) { const more = new Float32Array(out.length * 2); more.set(out); out = more; }
      for (const k of [0, 1, 2, 0, 2, 3]) { out[n++] = p[k * 3]!; out[n++] = p[k * 3 + 1]!; out[n++] = p[k * 3 + 2]!; out[n++] = nx; out[n++] = ny; out[n++] = nz; }
    };
    const z = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? low : tall[y * w + x]!);
    // Which way a wall looks: down the slope of the heights round it, so a curve on the grid is shaded as a curve.
    const down = (x: number, y: number, across: boolean, sign: number): [number, number] => {
      let gx = 0, gy = 0;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const v = z(x + i, y + j); gx -= i * v; gy -= j * v; }
      const l = Math.hypot(gx, gy);
      if (l < 1e-6 || (across ? gx : gy) * sign < l * 0.2) return across ? [sign, 0] : [0, sign];
      return [gx / l, gy / l];
    };
    for (let y = 0; y < h; y++) {
      const y0 = oy + y * cell, y1 = y0 + cell;
      for (let x = 0; x < w;) {
        const t = z(x, y);
        let e = x + 1;
        while (e < w && Math.abs(tall[y * w + e]! - t) < 0.0005) e++;
        if (t > floor) {
          // A hair wider than it is: rows whose ends don't meet would let the light through between them.
          const over = cell * 0.04, a = ox + x * cell - over, b = ox + e * cell + over, c = y0 - over, d = y1 + over;
          four([a, c, t, b, c, t, b, d, t, a, d, t], 0, 0, 1);
          four([a, c, low, a, d, low, b, d, low, b, c, low], 0, 0, -1);
        }
        x = e;
      }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x <= w; x++) {
      const a = z(x - 1, y), b = z(x, y);
      if (Math.abs(a - b) < 0.0005) continue;
      const px = ox + x * cell, y0 = oy + y * cell, y1 = y0 + cell, hi = Math.max(a, b), lo = Math.min(a, b), right = a > b, [nx, ny] = down(right ? x - 1 : x, y, true, right ? 1 : -1);
      if (right) four([px, y0, lo, px, y1, lo, px, y1, hi, px, y0, hi], nx, ny, 0); else four([px, y1, lo, px, y0, lo, px, y0, hi, px, y1, hi], nx, ny, 0);
    }
    for (let x = 0; x < w; x++) for (let y = 0; y <= h; y++) {
      const a = z(x, y - 1), b = z(x, y);
      if (Math.abs(a - b) < 0.0005) continue;
      const py = oy + y * cell, x0 = ox + x * cell, x1 = x0 + cell, hi = Math.max(a, b), lo = Math.min(a, b), back = a > b, [nx, ny] = down(x, back ? y - 1 : y, false, back ? 1 : -1);
      if (back) four([x1, py, lo, x0, py, lo, x0, py, hi, x1, py, hi], nx, ny, 0); else four([x0, py, lo, x1, py, lo, x1, py, hi, x0, py, hi], nx, ny, 0);
    }
    return out.slice(0, n);
  }
}

/** The tool standing with its tip at a place, as triangles. */
export function toolAt(tool: { d: number; drill: boolean }, at: Vec3, long: number): Float32Array {
  const out: number[] = [], r = tool.d / 2, sides = 28, foot = at[2] + (tool.drill ? r * 0.6 : 0), top = at[2] + long;
  for (let i = 0; i < sides; i++) {
    const [a, b] = [i, i + 1].map((k) => { const t = (k / sides) * 2 * Math.PI; return [Math.cos(t), Math.sin(t)] as const; }) as [readonly [number, number], readonly [number, number]];
    const p = (v: readonly [number, number], z: number) => [at[0] + v[0] * r, at[1] + v[1] * r, z];
    const put = (q: number[], nx: number, ny: number, nz: number) => out.push(...q, nx, ny, nz);
    put(p(a, foot), a[0], a[1], 0); put(p(b, foot), b[0], b[1], 0); put(p(b, top), b[0], b[1], 0);
    put(p(a, foot), a[0], a[1], 0); put(p(b, top), b[0], b[1], 0); put(p(a, top), a[0], a[1], 0);
    put([at[0], at[1], top], 0, 0, 1); put(p(a, top), 0, 0, 1); put(p(b, top), 0, 0, 1);
    put([...at], 0, 0, -1); put(p(b, foot), 0, 0, -1); put(p(a, foot), 0, 0, -1);
  }
  return new Float32Array(out);
}
