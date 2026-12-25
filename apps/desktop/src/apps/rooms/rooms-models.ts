import type { Vec2 } from './rooms-format';
import { pieceFrame, type FurnitureKind, type Piece } from './rooms-furniture';

/**
 * Rooms' furniture in 3D, built from soft boxes, cushions, turned legs and leaves, at the piece's own size. A piece is
 * told in its own frame: x side to side, y towards its back, z up from the floor, all in metres. The plan keeps to the
 * plain boxes of rooms-furniture.ts.
 */

/** What a part is made of: the piece's own color, fabric, dark, white and glass as on the plan, and a few only 3D has. */
export type Stuff = 'main' | 'soft' | 'dark' | 'white' | 'glass' | 'metal' | 'leaf' | 'pot' | 'glow' | 'accent' | 'art';

type P3 = readonly [number, number, number];

/** Corners and triangles, built up part by part in a piece's frame. */
export class Model {
  readonly parts = new Map<Stuff, { positions: number[]; indices: number[] }>();
  constructor(private at: Vec2, readonly turn: number, private floor: number) {}
  private out(s: Stuff) { let m = this.parts.get(s); if (!m) this.parts.set(s, (m = { positions: [], indices: [] })); return m; }
  private put(m: { positions: number[] }, x: number, y: number, z: number) {
    const { d, n } = pieceFrame(this);
    m.positions.push(this.at[0] + d[0] * x + n[0] * y, this.at[1] + d[1] * x + n[1] * y, this.floor + z);
  }

  /** A box with rounded edges and corners of radius `r`. */
  box(s: Stuff, x: readonly [number, number], y: readonly [number, number], z: readonly [number, number], r = 0.012, steps = 3) {
    const h: P3 = [(x[1] - x[0]) / 2, (y[1] - y[0]) / 2, (z[1] - z[0]) / 2], c: P3 = [x[0] + h[0], y[0] + h[1], z[0] + h[2]];
    if (Math.min(...h) <= 0) return;
    const q = Math.max(1e-4, Math.min(r, ...h.map((v) => v * 0.999))), m = this.out(s), base = m.positions.length / 3, cols = 4 * (steps + 1), rows = 2 * (steps + 1);
    for (let i = 0; i < rows; i++) {
      const low = i <= steps, a = ((low ? i - steps : i - steps - 1) / steps) * (Math.PI / 2);
      for (let k = 0; k < 4; k++) for (let j = 0; j <= steps; j++) {
        const t = (k + j / steps) * (Math.PI / 2), sx = k === 0 || k === 3 ? 1 : -1, sy = k < 2 ? 1 : -1;
        this.put(m, c[0] + sx * (h[0] - q) + q * Math.cos(a) * Math.cos(t), c[1] + sy * (h[1] - q) + q * Math.cos(a) * Math.sin(t), c[2] + (low ? -1 : 1) * (h[2] - q) + q * Math.sin(a));
      }
    }
    for (let i = 0; i + 1 < rows; i++) for (let j = 0; j < cols; j++) {
      const a = base + i * cols + j, b = base + i * cols + ((j + 1) % cols), u = a + cols, v = b + cols;
      m.indices.push(a, b, v, a, v, u);
    }
    const lid = (row: number, up: boolean) => { const [a, b, u, v] = [0, 1, 2, 3].map((k) => base + row * cols + k * (steps + 1)) as [number, number, number, number]; m.indices.push(...(up ? [a, b, u, a, u, v] : [a, u, b, a, v, u])); };
    lid(0, false);
    lid(rows - 1, true);
  }

  /** A stuffed cushion: full in the middle, thin at its seams. `lean` tips its top back (degrees). */
  cushion(s: Stuff, c: P3, w: number, d: number, h: number, lean = 0, round = 0.32) {
    const m = this.out(s), base = m.positions.length / 3, rows = 14, cols = 36, a = (lean * Math.PI) / 180;
    const bend = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
    for (let i = 0; i <= rows; i++) for (let j = 0; j < cols; j++) {
      const p = (i / rows - 0.5) * Math.PI, t = (j / cols) * Math.PI * 2;
      const x = (w / 2) * bend(Math.cos(p), round) * bend(Math.cos(t), round), y = (d / 2) * bend(Math.cos(p), round) * bend(Math.sin(t), round), z = (h / 2) * bend(Math.sin(p), 0.8);
      this.put(m, c[0] + x, c[1] + y * Math.cos(a) + z * Math.sin(a), c[2] - y * Math.sin(a) + z * Math.cos(a));
    }
    this.skin(m, base, rows, cols);
  }

  /** Something turned on a lathe: rings of (radius, height) from the bottom up, round (x, y). */
  turned(s: Stuff, x: number, y: number, rings: readonly (readonly [number, number])[], cols = 32) {
    const m = this.out(s), base = m.positions.length / 3;
    for (const [r, z] of rings) for (let j = 0; j < cols; j++) { const t = (j / cols) * Math.PI * 2; this.put(m, x + r * Math.cos(t), y + r * Math.sin(t), z); }
    this.skin(m, base, rings.length - 1, cols);
    this.lid(m, base, cols, false);
    this.lid(m, base + (rings.length - 1) * cols, cols, true);
  }

  /** A round bar from one point to another, `r0` thick at the first and `r1` at the second. */
  bar(s: Stuff, a: P3, b: P3, r0: number, r1 = r0, cols = 12) {
    const m = this.out(s), base = m.positions.length / 3, l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    const w: P3 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l], k: P3 = Math.abs(w[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const u0: P3 = [k[1] * w[2] - k[2] * w[1], k[2] * w[0] - k[0] * w[2], k[0] * w[1] - k[1] * w[0]], ul = Math.hypot(...u0), u = u0.map((v) => v / ul) as unknown as P3;
    const v: P3 = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    for (const [p, r] of [[a, r0], [b, r1]] as const) for (let j = 0; j < cols; j++) {
      const c = Math.cos((j / cols) * Math.PI * 2) * r, d = Math.sin((j / cols) * Math.PI * 2) * r;
      this.put(m, p[0] + u[0] * c + v[0] * d, p[1] + u[1] * c + v[1] * d, p[2] + u[2] * c + v[2] * d);
    }
    this.skin(m, base, 1, cols);
    this.lid(m, base, cols, false);
    this.lid(m, base + cols, cols, true);
  }

  /** A skin over rounded rectangles one above another (as a bath's, out and back in), its last one closed; `ends` closes the first. */
  loops(s: Stuff, rings: readonly { rx: number; ry: number; z: number; e: number }[], y = 0, ends = false, cols = 64) {
    const m = this.out(s), base = m.positions.length / 3, bend = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
    for (const r of rings) for (let j = 0; j < cols; j++) { const t = (j / cols) * Math.PI * 2; this.put(m, r.rx * bend(Math.cos(t), r.e), y + r.ry * bend(Math.sin(t), r.e), r.z); }
    this.skin(m, base, rings.length - 1, cols);
    if (ends) this.lid(m, base, cols, false);
    this.lid(m, base + (rings.length - 1) * cols, cols, true);
  }

  /** Four legs under a top `w` by `d`, `z` high, tapering down and splayed out by `splay`. */
  legs(s: Stuff, w: number, d: number, z: number, r = 0.02, inset = 0.06, splay = 0) {
    for (const x of [-1, 1]) for (const y of [-1, 1]) this.bar(s, [x * (w / 2 - inset + splay), y * (d / 2 - inset + splay), 0], [x * (w / 2 - inset), y * (d / 2 - inset), z], r * 0.6, r, 14);
  }

  /** A leaf from its stem's end, along a way (degrees round, degrees up), arching down to its tip. */
  leaf(from: P3, round: number, up: number, length: number, width: number, droop = 0.9) {
    const m = this.out('leaf'), base = m.positions.length / 3, n = 8, t = (round * Math.PI) / 180, side: Vec2 = [-Math.sin(t), Math.cos(t)];
    let x = from[0], y = from[1], z = from[2], a = (up * Math.PI) / 180;
    for (let i = 0; i <= n; i++) {
      const u = i / n, w = (width / 2) * Math.sin(Math.PI * Math.min(1, u * 0.94 + 0.05)) ** 0.75, fold = w * 0.28;
      for (const k of [-1, 0, 1]) this.put(m, x + side[0] * w * k, y + side[1] * w * k, z + (k ? fold : 0));
      a -= (droop * 1.6) / n;
      x += (Math.cos(t) * Math.cos(a) * length) / n; y += (Math.sin(t) * Math.cos(a) * length) / n; z += (Math.sin(a) * length) / n;
    }
    for (let i = 0; i < n; i++) for (const k of [0, 1]) { const p = base + i * 3 + k, q = p + 3; m.indices.push(p, q, q + 1, p, q + 1, p + 1); }
  }

  private skin(m: { indices: number[] }, base: number, rows: number, cols: number) {
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = base + i * cols + j, b = base + i * cols + ((j + 1) % cols); m.indices.push(a, b, b + cols, a, b + cols, a + cols); }
  }
  /** A flat end over a ring, with corners of its own so its edge stays crisp. */
  private lid(m: { positions: number[]; indices: number[] }, from: number, cols: number, up: boolean) {
    const base = m.positions.length / 3;
    for (let j = 0; j < cols * 3; j++) m.positions.push(m.positions[from * 3 + j]!);
    for (let j = 1; j + 1 < cols; j++) m.indices.push(...(up ? [base, base + j, base + j + 1] : [base, base + j + 1, base + j]));
  }
}

/** The same roll of the dice for the same piece each time. */
const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

type Build = (m: Model, w: number, d: number, h: number) => void;

const seat = (places: number): Build => (m, w, d, h) => {
  const arm = Math.min(0.2, w * 0.12), feet = 0.12, back = d * 0.24, base = h * 0.36;
  m.legs('dark', w, d, feet, 0.02, 0.1, 0.02);
  m.box('main', [-w / 2, w / 2], [-d / 2 + 0.02, d / 2], [feet, base], 0.03);
  m.box('main', [-w / 2, w / 2], [d / 2 - back, d / 2], [feet, h * 0.9], 0.07, 5);
  for (const s of [-1, 1]) m.box('main', s < 0 ? [-w / 2, -w / 2 + arm] : [w / 2 - arm, w / 2], [-d / 2, d / 2 - 0.02], [feet, h * 0.68], 0.06, 5);
  const each = (w - 2 * arm) / places, deep = d - back;
  for (let i = 0; i < places; i++) {
    const x = -w / 2 + arm + each * (i + 0.5);
    m.cushion('main', [x, -d / 2 + deep / 2 + 0.005, base + 0.075], each - 0.006, deep, 0.2, 0, 0.24);
    m.cushion('main', [x, d / 2 - back - 0.07, h * 0.76], each - 0.015, 0.2, h * 0.5, 12, 0.3);
  }
  if (places > 1) { m.cushion('accent', [-w / 2 + arm + 0.24, d / 2 - back - 0.22, h * 0.68], 0.44, 0.15, 0.42, 20, 0.42); m.cushion('soft', [w / 2 - arm - 0.23, d / 2 - back - 0.22, h * 0.66], 0.42, 0.14, 0.4, 22, 0.42); }
};

const bed = (pillows: number): Build => (m, w, d, h) => {
  const top = 0.3;
  m.legs('dark', w, d, 0.14, 0.022, 0.08);
  m.box('main', [-w / 2, w / 2], [-d / 2, d / 2], [0.14, top], 0.02);
  m.box('main', [-w / 2 - 0.02, w / 2 + 0.02], [d / 2 - 0.07, d / 2], [0.12, Math.max(h, top + 0.4)], 0.03, 4);
  m.box('white', [-w / 2 + 0.02, w / 2 - 0.02], [-d / 2 + 0.02, d / 2 - 0.08], [top - 0.02, top + 0.22], 0.06, 5);
  // The duvet, over the mattress and down its sides, turned back below the pillows.
  m.box('soft', [-w / 2 - 0.035, w / 2 + 0.035], [-d / 2 - 0.03, d / 2 - 0.62], [top - 0.05, top + 0.275], 0.075, 6);
  m.box('white', [-w / 2 - 0.03, w / 2 + 0.03], [d / 2 - 0.74, d / 2 - 0.5], [top - 0.02, top + 0.3], 0.07, 6);
  m.box('accent', [-w / 2 - 0.045, w / 2 + 0.045], [-d / 2 + 0.14, -d / 2 + 0.68], [top - 0.08, top + 0.29], 0.07, 6);
  const each = (w - 0.1) / pillows;
  for (let i = 0; i < pillows; i++) {
    const x = -w / 2 + 0.05 + each * (i + 0.5);
    m.cushion('white', [x, d / 2 - 0.2, top + 0.35], each - 0.05, 0.4, 0.2, 42, 0.42);
    m.cushion('soft', [x, d / 2 - 0.36, top + 0.32], each - 0.14, 0.36, 0.17, 30, 0.42);
  }
};

const fronts = (m: Model, s: Stuff, w: number, y: number, z: readonly [number, number], n: number, handle: 'metal' | 'dark' | null = 'metal') => {
  const each = w / n;
  for (let i = 0; i < n; i++) {
    const x0 = -w / 2 + each * i, mid = x0 + each / 2;
    m.box(s, [x0 + 0.003, x0 + each - 0.003], [y - 0.02, y], [z[0], z[1]], 0.003, 2);
    if (handle) m.bar(handle, [mid - Math.min(0.09, each / 4), y - 0.04, z[1] - 0.05], [mid + Math.min(0.09, each / 4), y - 0.04, z[1] - 0.05], 0.006, 0.006, 8);
  }
};

const BUILD: Record<FurnitureKind, Build> = {
  sofa: (m, w, d, h) => seat(w > 2.4 ? 3 : 2)(m, w, d, h),
  armchair: seat(1),
  table: (m, w, d, h) => { m.box('main', [-w / 2, w / 2], [-d / 2, d / 2], [h - 0.035, h], 0.014, 4); m.legs('main', w, d, h - 0.03, 0.032, 0.1, 0.05); },
  'round-table': (m, w, _d, h) => {
    m.turned('main', 0, 0, [[w / 2 - 0.03, h - 0.035], [w / 2 - 0.006, h - 0.02], [w / 2, h - 0.01], [w / 2 - 0.004, h - 0.002], [w / 2 - 0.012, h]], 64);
    m.turned('main', 0, 0, [[w * 0.27, 0], [w * 0.27, 0.02], [w * 0.12, 0.05], [w * 0.055, 0.18], [w * 0.05, h * 0.6], [w * 0.1, h - 0.05], [w * 0.16, h - 0.035]], 40);
  },
  'coffee-table': (m, w, d, h) => {
    m.box('main', [-w / 2, w / 2], [-d / 2, d / 2], [h - 0.04, h], 0.018, 4);
    m.legs('main', w, d, h - 0.03, 0.024, 0.09, 0.03);
    m.box('main', [-w / 2 + 0.12, w / 2 - 0.12], [-d / 2 + 0.1, d / 2 - 0.1], [h * 0.38, h * 0.38 + 0.018], 0.006);
    m.box('accent', [-0.3, -0.04], [-0.13, 0.08], [h, h + 0.022], 0.003); m.box('white', [-0.28, -0.05], [-0.11, 0.06], [h + 0.022, h + 0.045], 0.003);
    m.turned('pot', w * 0.22, 0.02, [[0.035, h], [0.075, h + 0.02], [0.095, h + 0.055], [0.088, h + 0.055], [0.065, h + 0.025], [0.01, h + 0.018]], 32);
  },
  chair: (m, w, d, h) => {
    const s = 0.45;
    m.box('main', [-w / 2, w / 2], [-d / 2, d / 2 - 0.02], [s, s + 0.03], 0.014, 4);
    m.legs('main', w, d, s, 0.017, 0.05, 0.03);
    for (const x of [-1, 1]) m.bar('main', [x * (w / 2 - 0.04), d / 2 - 0.05, s], [x * (w / 2 - 0.03), d / 2 + 0.02, h - 0.04], 0.013, 0.011, 12);
    m.box('main', [-w / 2 + 0.01, w / 2 - 0.01], [d / 2 - 0.005, d / 2 + 0.025], [h - 0.2, h], 0.013, 4);
    m.cushion('soft', [0, -0.015, s + 0.045], w - 0.05, d - 0.08, 0.05, 0, 0.3);
  },
  stool: (m, w, _d, h) => {
    m.turned('main', 0, 0, [[w * 0.42, h - 0.04], [w / 2, h - 0.03], [w / 2, h - 0.012], [w * 0.46, h]], 36);
    for (let i = 0; i < 4; i++) { const t = Math.PI / 4 + (i * Math.PI) / 2, r = w * 0.5; m.bar('dark', [Math.cos(t) * r, Math.sin(t) * r, 0], [Math.cos(t) * w * 0.3, Math.sin(t) * w * 0.3, h - 0.03], 0.009, 0.011, 10); }
    for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2, b = ((i + 1) / 24) * Math.PI * 2, r = w * 0.435; m.bar('dark', [Math.cos(a) * r, Math.sin(a) * r, h * 0.34], [Math.cos(b) * r, Math.sin(b) * r, h * 0.34], 0.007, 0.007, 6); }
  },
  'tv-unit': (m, w, d, h) => {
    m.legs('dark', w, d, 0.13, 0.014, 0.08);
    m.box('main', [-w / 2, w / 2], [-d / 2 + 0.02, d / 2], [0.13, h], 0.008);
    fronts(m, 'main', w - 0.02, -d / 2 + 0.022, [0.145, h - 0.015], 3, null);
    const tw = Math.min(1.35, w * 0.8), th = tw * 0.565;
    m.box('dark', [-tw / 2, tw / 2], [0.02, 0.05], [h + 0.06, h + 0.06 + th], 0.008);
    m.box('dark', [-0.2, 0.2], [-0.06, 0.12], [h, h + 0.012], 0.005); m.box('dark', [-0.03, 0.03], [0.03, 0.05], [h, h + 0.1], 0.004);
  },
  shelves: (m, w, d, h) => {
    const r = dice(Math.round(w * 1000 + h * 100)), t = 0.022, rows = Math.max(2, Math.round(h / 0.36));
    for (const s of [-1, 1]) m.box('main', s < 0 ? [-w / 2, -w / 2 + t] : [w / 2 - t, w / 2], [-d / 2, d / 2], [0, h], 0.003, 2);
    m.box('main', [-w / 2 + t, w / 2 - t], [d / 2 - 0.012, d / 2], [0, h], 0.002, 1);
    for (let i = 0; i <= rows; i++) {
      const z = 0.06 + ((h - 0.06 - t) * i) / rows;
      m.box('main', [-w / 2 + t, w / 2 - t], [-d / 2, d / 2 - 0.012], [z, z + t], 0.003, 2);
      if (i === rows) break;
      const room = (h - 0.06 - t) / rows - t;
      // Books in a run, then something standing.
      let x = -w / 2 + t + 0.015;
      const end = w / 2 - t - 0.02 - (r() < 0.6 ? 0.2 : 0.02);
      while (x < end) {
        const bw = 0.018 + r() * 0.03, bh = room * (0.55 + r() * 0.33), stuff = (['accent', 'white', 'soft', 'dark', 'pot'] as const)[Math.floor(r() * 5)]!;
        if (r() < 0.06) { x += 0.05; continue; }
        m.box(stuff, [x, x + bw], [-d / 2 + 0.05 + r() * 0.02, d / 2 - 0.05], [z + t, z + t + bh], 0.003, 1);
        x += bw + 0.0015;
      }
      if (end < w / 2 - t - 0.1) m.turned('pot', w / 2 - t - 0.11, 0, [[0.03, z + t], [0.055, z + t + 0.05], [0.05, z + t + 0.12], [0.022, z + t + 0.16], [0.028, z + t + 0.18]], 24);
    }
  },
  rug: (m, w, d) => { m.box('main', [-w / 2, w / 2], [-d / 2, d / 2], [0, 0.014], 0.006); for (const s of [-1, 1]) for (const [at, thick] of [[0.12, 0.03], [0.18, 0.012]] as const) { const x = s * (w / 2 - at); m.box('soft', [x - thick / 2, x + thick / 2], [-d / 2 + 0.02, d / 2 - 0.02], [0.004, 0.0155], 0.001, 1); } },
  bed: bed(1),
  'double-bed': bed(2),
  nightstand: (m, w, d, h) => {
    m.legs('dark', w, d, 0.13, 0.012, 0.05);
    m.box('main', [-w / 2, w / 2], [-d / 2 + 0.02, d / 2], [0.13, h], 0.008);
    fronts(m, 'main', w - 0.02, -d / 2 + 0.022, [h * 0.6, h - 0.02], 1);
    fronts(m, 'main', w - 0.02, -d / 2 + 0.022, [0.145, h * 0.6 - 0.006], 1);
    m.turned('pot', 0, 0.03, [[0.055, h], [0.06, h + 0.02], [0.028, h + 0.09], [0.012, h + 0.15], [0.01, h + 0.2]], 28);
    m.turned('glow', 0, 0.03, [[0.115, h + 0.19], [0.085, h + 0.36]], 36);
  },
  wardrobe: (m, w, d, h) => {
    m.box('main', [-w / 2, w / 2], [-d / 2 + 0.03, d / 2], [0, h], 0.006);
    const n = Math.max(1, Math.round(w / 0.5)), each = w / n;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + each * i;
      m.box('main', [x + 0.004, x + each - 0.004], [-d / 2 + 0.008, -d / 2 + 0.03], [0.07, h - 0.02], 0.004, 2);
      const hx = i % 2 ? x + 0.045 : x + each - 0.045;
      m.bar('metal', [hx, -d / 2 - 0.012, h * 0.42], [hx, -d / 2 - 0.012, h * 0.58], 0.007, 0.007, 10);
    }
  },
  desk: (m, w, d, h) => {
    m.box('main', [-w / 2, w / 2], [-d / 2, d / 2], [h - 0.03, h], 0.01);
    m.legs('dark', w, d, h - 0.03, 0.016, 0.05, 0.02);
    m.box('main', [w / 2 - 0.48, w / 2 - 0.08], [-d / 2 + 0.05, d / 2 - 0.05], [h - 0.16, h - 0.03], 0.006);
    m.box('dark', [-0.33, 0.27], [d / 2 - 0.2, d / 2 - 0.185], [h + 0.09, h + 0.45], 0.006); m.box('metal', [-0.06, 0.0], [d / 2 - 0.19, d / 2 - 0.17], [h, h + 0.2], 0.004); m.box('metal', [-0.14, 0.08], [d / 2 - 0.26, d / 2 - 0.1], [h, h + 0.008], 0.003);
    m.box('white', [-0.24, 0.16], [-0.12, 0.0], [h, h + 0.012], 0.005);
    m.turned('pot', w / 2 - 0.16, 0.1, [[0.035, h], [0.04, h + 0.01], [0.04, h + 0.095], [0.035, h + 0.095], [0.034, h + 0.02]], 24);
  },
  counter: (m, w, d, h) => {
    m.box('dark', [-w / 2, w / 2], [-d / 2 + 0.06, d / 2], [0, 0.1], 0.002, 1);
    m.box('main', [-w / 2, w / 2], [-d / 2 + 0.03, d / 2], [0.1, h - 0.03], 0.003, 1);
    fronts(m, 'main', w, -d / 2 + 0.032, [0.105, h - 0.045], Math.max(1, Math.round(w / 0.6)));
    m.box('white', [-w / 2, w / 2], [-d / 2, d / 2], [h - 0.03, h], 0.004);
    const x = w * 0.22, sw = Math.min(0.5, w * 0.3);
    m.box('metal', [x - sw / 2, x + sw / 2], [-d * 0.28, d * 0.26], [h - 0.005, h + 0.003], 0.003); m.box('dark', [x - sw / 2 + 0.025, x + sw / 2 - 0.025], [-d * 0.28 + 0.025, d * 0.26 - 0.025], [h - 0.004, h + 0.0045], 0.001, 1);
    m.bar('metal', [x, d * 0.34, h], [x, d * 0.34, h + 0.26], 0.011); m.bar('metal', [x, d * 0.34, h + 0.255], [x, d * 0.06, h + 0.235], 0.01); m.bar('metal', [x, d * 0.065, h + 0.24], [x, d * 0.06, h + 0.2], 0.01);
  },
  island: (m, w, d, h) => {
    m.box('main', [-w / 2 + 0.03, w / 2 - 0.03], [-d / 2 + 0.03, d / 2 - 0.24], [0.08, h - 0.04], 0.004, 2);
    m.box('dark', [-w / 2 + 0.07, w / 2 - 0.07], [-d / 2 + 0.07, d / 2 - 0.28], [0, 0.08], 0.002, 1);
    fronts(m, 'main', w - 0.08, -d / 2 + 0.032, [0.09, h - 0.055], Math.max(2, Math.round(w / 0.6)));
    m.box('white', [-w / 2, w / 2], [-d / 2, d / 2], [h - 0.04, h], 0.006);
    m.turned('pot', -w * 0.26, 0, [[0.07, h], [0.14, h + 0.035], [0.175, h + 0.085], [0.165, h + 0.085], [0.12, h + 0.04], [0.01, h + 0.025]], 40);
    for (const [x, y, z] of [[-0.05, 0.02, 0.07], [0.045, 0.045, 0.07], [0.01, -0.06, 0.07], [0.005, 0.0, 0.12]] as const) m.cushion('accent', [-w * 0.26 + x, y, h + z], 0.085, 0.085, 0.08, 0, 1);
  },
  fridge: (m, w, d, h) => {
    m.box('main', [-w / 2, w / 2], [-d / 2 + 0.05, d / 2], [0.03, h], 0.012);
    m.box('main', [-w / 2, w / 2], [-d / 2, -d / 2 + 0.045], [h * 0.36, h], 0.014, 4); m.box('main', [-w / 2, w / 2], [-d / 2, -d / 2 + 0.045], [0.04, h * 0.36 - 0.006], 0.014, 4);
    m.bar('metal', [-w / 2 + 0.05, -d / 2 - 0.025, h * 0.42], [-w / 2 + 0.05, -d / 2 - 0.025, h * 0.7], 0.009); m.bar('metal', [-w / 2 + 0.05, -d / 2 - 0.025, h * 0.14], [-w / 2 + 0.05, -d / 2 - 0.025, h * 0.31], 0.009);
  },
  cooker: (m, w, d, h) => {
    m.box('main', [-w / 2, w / 2], [-d / 2 + 0.03, d / 2], [0, h - 0.012], 0.005);
    m.box('dark', [-w / 2 + 0.03, w / 2 - 0.03], [-d / 2 + 0.012, -d / 2 + 0.03], [0.14, h * 0.74], 0.008); m.bar('metal', [-w / 2 + 0.06, -d / 2 - 0.02, h * 0.79], [w / 2 - 0.06, -d / 2 - 0.02, h * 0.79], 0.009);
    m.box('dark', [-w / 2, w / 2], [-d / 2 + 0.02, d / 2], [h - 0.012, h], 0.004);
    for (const x of [-1, 1]) for (const y of [-1, 1]) m.turned('metal', x * w * 0.23, y * d * 0.2 + 0.02, [[0.085, h], [0.085, h + 0.002], [0.078, h + 0.002], [0.078, h + 0.0005]], 36);
    for (let i = 0; i < 4; i++) { const x = -w * 0.33 + i * w * 0.22; m.bar('metal', [x, -d / 2 + 0.03, h * 0.9], [x, -d / 2 - 0.005, h * 0.9], 0.02, 0.018, 20); }
  },
  bath: (m, w, d, h) => {
    // One skin, out over the rim and down inside, as cast enamel is.
    const loop = (rx: number, ry: number, z: number, e: number) => ({ rx, ry, z, e });
    const rings = [loop(w / 2 - 0.12, d / 2 - 0.1, 0, 0.45), loop(w / 2 - 0.05, d / 2 - 0.045, h * 0.3, 0.42), loop(w / 2 - 0.02, d / 2 - 0.02, h - 0.03, 0.4), loop(w / 2, d / 2, h - 0.015, 0.4), loop(w / 2 - 0.004, d / 2 - 0.004, h, 0.4), loop(w / 2 - 0.045, d / 2 - 0.045, h, 0.42), loop(w / 2 - 0.06, d / 2 - 0.06, h - 0.02, 0.45), loop(w / 2 - 0.12, d / 2 - 0.1, h * 0.45, 0.5), loop(w / 2 - 0.22, d / 2 - 0.16, h * 0.22, 0.6)];
    m.loops('main', rings);
    m.bar('metal', [w / 2 - 0.03, 0.12, h], [w / 2 - 0.03, 0.12, h + 0.16], 0.012); m.bar('metal', [w / 2 - 0.03, 0.12, h + 0.155], [w / 2 - 0.2, 0.12, h + 0.13], 0.011);
  },
  shower: (m, w, d, h) => {
    m.box('main', [-w / 2, w / 2], [-d / 2, d / 2], [0, 0.05], 0.01); m.turned('metal', 0, 0, [[0.05, 0.05], [0.05, 0.053]], 28);
    m.box('glass', [-w / 2, w / 2], [-d / 2, -d / 2 + 0.008], [0.05, h], 0.001, 1);
    m.box('glass', [w / 2 - 0.008, w / 2], [-d / 2, d / 2], [0.05, h], 0.001, 1);
    m.bar('metal', [-w * 0.2, d / 2 - 0.03, 0.9], [-w * 0.2, d / 2 - 0.03, h + 0.1], 0.011); m.bar('metal', [-w * 0.2, d / 2 - 0.03, h + 0.1], [-w * 0.2, d * 0.1, h + 0.1], 0.011); m.turned('metal', -w * 0.2, d * 0.1, [[0.11, h + 0.07], [0.11, h + 0.08], [0.02, h + 0.1]], 32);
  },
  toilet: (m, w, d, h) => {
    m.box('main', [-w / 2 + 0.01, w / 2 - 0.01], [d / 2 - 0.17, d / 2], [h * 0.42, h], 0.03, 4); m.turned('metal', 0, d / 2 - 0.085, [[0.025, h], [0.025, h + 0.006]], 20);
    const l = d - 0.14, c = -d / 2 + l / 2;
    m.loops('main', [[0.6, 0, 0.8], [0.62, 0.12, 0.8], [0.9, h * 0.4, 0.9], [1, h * 0.5, 0.9]].map(([k, z, e]) => ({ rx: (w / 2 - 0.005) * k!, ry: (l / 2) * (0.35 + 0.65 * k!), z: z!, e: e! })), c, true);
    m.loops('white', [[0.98, h * 0.505, 0.9], [1, h * 0.52, 0.9], [0.97, h * 0.55, 0.9]].map(([k, z, e]) => ({ rx: (w / 2) * k!, ry: (l / 2) * k!, z: z!, e: e! })), c, true);
  },
  basin: (m, w, d, h) => {
    m.box('main', [-w / 2 + 0.02, w / 2 - 0.02], [-d / 2 + 0.03, d / 2], [h * 0.42, h - 0.13], 0.006); fronts(m, 'main', w - 0.05, -d / 2 + 0.032, [h * 0.43, h - 0.14], 2);
    m.loops('white', [{ rx: w / 2 - 0.02, ry: d / 2 - 0.02, z: h - 0.13, e: 0.3 }, { rx: w / 2, ry: d / 2, z: h - 0.115, e: 0.28 }, { rx: w / 2, ry: d / 2, z: h - 0.008, e: 0.28 }, { rx: w / 2 - 0.008, ry: d / 2 - 0.008, z: h, e: 0.28 }, { rx: w / 2 - 0.05, ry: d / 2 - 0.05, z: h, e: 0.4 }, { rx: w / 2 - 0.075, ry: d / 2 - 0.075, z: h - 0.07, e: 0.6 }, { rx: w * 0.14, ry: d * 0.12, z: h - 0.09, e: 1 }]);
    m.bar('metal', [0, d / 2 - 0.03, h], [0, d / 2 - 0.03, h + 0.14], 0.011); m.bar('metal', [0, d / 2 - 0.03, h + 0.135], [0, d / 2 - 0.16, h + 0.115], 0.01);
  },
  plant: (m, w, _d, h) => {
    const r = dice(Math.round(h * 1000) + 7), pot = Math.min(w * 0.3, 0.2), ph = pot * 1.7;
    m.turned('pot', 0, 0, [[pot * 0.72, 0], [pot * 0.8, 0.01], [pot, ph - 0.01], [pot, ph], [pot - 0.018, ph], [pot - 0.03, ph - 0.05]], 40);
    m.turned('dark', 0, 0, [[pot - 0.03, ph - 0.052], [pot - 0.05, ph - 0.04]], 24);
    // Stems leaning out from the pot, each with leaves up its length.
    const stems = 7;
    for (let i = 0; i < stems; i++) {
      const t = (i / stems) * 360 + r() * 40, a = (t * Math.PI) / 180, top = (h - ph) * (0.45 + 0.5 * r()), out = (w / 2) * (0.25 + 0.4 * r());
      const at = (u: number): P3 => [Math.cos(a) * out * u * u, Math.sin(a) * out * u * u, ph - 0.05 + top * u];
      for (let k = 0; k < 5; k++) m.bar('leaf', at(k / 5), at((k + 1) / 5), 0.009 - k * 0.0012, 0.009 - (k + 1) * 0.0012, 7);
      for (let k = 0; k < 6; k++) { const u = 0.35 + (0.65 * (k + 1)) / 6; m.leaf(at(u), t + k * 137.5 + r() * 30, 20 + r() * 45, w * (0.3 + 0.17 * r()), w * (0.16 + 0.07 * r())); }
    }
  },
  'floor-lamp': (m, w, _d, h) => {
    m.turned('dark', 0, 0, [[w * 0.36, 0], [w * 0.36, 0.015], [w * 0.33, 0.022]], 40);
    m.bar('metal', [0, 0, 0.02], [0, 0, h - 0.06], 0.009, 0.009, 14);
    m.turned('glow', 0, 0, [[w / 2, h - 0.3], [w * 0.38, h]], 48);
  },
  pendant: (m, w, _d, h) => {
    // Hung from the ceiling: its height is how far the shade's foot is above the floor.
    m.bar('dark', [0, 0, h + 0.2], [0, 0, h + 0.75], 0.004, 0.004, 8);
    m.turned('main', 0, 0, [[w / 2, h], [w * 0.49, h + 0.03], [w * 0.4, h + 0.11], [w * 0.22, h + 0.18], [w * 0.06, h + 0.21], [w * 0.03, h + 0.24]], 48);
    m.turned('glow', 0, 0, [[0.02, h + 0.02], [0.05, h + 0.035], [0.055, h + 0.07], [0.03, h + 0.11]], 24);
  },
  picture: (m, w, d, h) => {
    // On the wall, its middle at eye height.
    const z = 1.5 - h / 2, t = 0.022;
    m.box('white', [-w / 2 + t, w / 2 - t], [d / 2 - 0.018, d / 2], [z + t, z + h - t], 0.001, 1);
    m.box('art', [-w / 2 + t + w * 0.1, w / 2 - t - w * 0.1], [d / 2 - 0.02, d / 2 - 0.016], [z + t + h * 0.09, z + h - t - h * 0.09], 0.0005, 1);
    for (const s of [-1, 1]) { m.box('main', s < 0 ? [-w / 2, -w / 2 + t] : [w / 2 - t, w / 2], [d / 2 - 0.032, d / 2], [z, z + h], 0.003, 2); m.box('main', [-w / 2, w / 2], [d / 2 - 0.032, d / 2], s < 0 ? [z, z + t] : [z + h - t, z + h], 0.003, 2); }
  },
};

/** A piece in 3D, standing on a floor `floor` metres up. */
export function modelOf(p: Pick<Piece, 'kind' | 'at' | 'w' | 'd' | 'h' | 'turn'>, floor = 0): Model {
  const m = new Model(p.at, p.turn, floor);
  BUILD[p.kind](m, p.w, p.d, p.h);
  return m;
}
