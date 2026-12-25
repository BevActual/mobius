/**
 * The making of: each kind of file as something that grows. A page is typed, with what was taken out struck; a sheet's
 * rows come in and its numbers count; slides are laid down one by one; a design, board, part or scene is drawn at each
 * point. What is shown at a point is what the file held then: only the typing between two points is made up.
 */
import type { AppId } from '../../apps';
import { CARD_INK, CARD_SOFT, clamp, clipped, easeOut, font, mix, part, type Piece } from './making-film';
import { parseCsv } from '../../apps/sheets/sheets-view';
import { parseDeck, parseTheme, type Slide } from '../../apps/slides/slides-format';
import { pptxDeck } from '../../apps/slides/slides-pptx';

/** A file at one point. */
export interface Step { whenMs: number; content: string }
interface About { app: AppId; name: string }
type G = CanvasRenderingContext2D;

/** Money with its amount taken out: "$48,000" is "$•••". */
export const withoutAmounts = (text: string): string => text.replace(/([$€£¥]\s?)\d(?:[\d,.]*\d)?(\s?(?:k|m|bn|million|billion)\b)?/gi, '$1•••').replace(/\b\d(?:[\d,.]*\d)?(\s?(?:dollars|euros|pounds|USD|EUR|GBP)\b)/gi, '•••$1');

/** How much of the growing each point takes: a big change longer than a small one, but not by as much as it is bigger. */
function shared(work: readonly number[]): number[] {
  const each = work.map((n) => 3 + Math.sqrt(n)), sum = each.reduce((a, b) => a + b, 0);
  return each.map((n) => n / sum);
}
/** Which point `u` is in, and how far through it. */
function pointAt(shares: readonly number[], u: number): [number, number] {
  let gone = 0;
  for (let i = 0; i < shares.length; i++) {
    if (u < gone + shares[i]!) return [i, (u - gone) / shares[i]!];
    gone += shares[i]!;
  }
  return [shares.length - 1, 1];
}

/** What stays, goes and comes between two lists, in order: for each run, what goes before what comes in its place. */
export function changesOf<T>(before: readonly T[], after: readonly T[], same: (a: T, b: T) => boolean): { item: T; is: 'same' | 'cut' | 'new' }[] {
  const n = before.length, m = after.length, long = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) long[i]![j] = same(before[i]!, after[j]!) ? long[i + 1]![j + 1]! + 1 : Math.max(long[i + 1]![j]!, long[i]![j + 1]!);
  const out: { item: T; is: 'same' | 'cut' | 'new' }[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && same(before[i]!, after[j]!)) { out.push({ item: after[j]!, is: 'same' }); i++; j++; }
    else if (i < n && (j >= m || long[i + 1]![j]! >= long[i]![j + 1]!)) out.push({ item: before[i++]!, is: 'cut' });
    else out.push({ item: after[j++]!, is: 'new' });
  }
  return out;
}

// --- Pages -----------------------------------------------------------------------------------------------------------

type Kind = 'h1' | 'h2' | 'h3' | 'li' | 'p';
export interface Line { kind: Kind; text: string }
const LOOKS: Record<Kind, { px: number; weight: number; line: number; above: number; inset: number }> = {
  h1: { px: 38, weight: 700, line: 46, above: 0, inset: 0 }, h2: { px: 25, weight: 650, line: 32, above: 24, inset: 0 }, h3: { px: 21, weight: 650, line: 28, above: 18, inset: 0 },
  li: { px: 20, weight: 400, line: 30, above: 6, inset: 24 }, p: { px: 20, weight: 400, line: 30, above: 12, inset: 0 },
};
const PAGE: readonly [number, number] = [700, 760], PAD = 50, MOST_LINES = 400;

const plain = (s: string) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1').replace(/<[^>]+>/g, '').replace(/(\*\*|__|~~|==|`)/g, '').replace(/(^|\s)[*_](\S[^*_]*)[*_](?=\W|$)/g, '$1$2').trim();

/** A page's lines as they read: no marks, comments or pictures. */
export function linesOf(markdown: string): Line[] {
  const out: Line[] = [];
  for (const raw of markdown.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const m = /^\s*(#{1,6})\s+(.*)$/.exec(raw), li = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(raw);
    if (/^\s*(?:```.*|[-*_]{3,}|\|?[\s:|-]+\|)\s*$/.test(raw)) continue;
    const text = plain(m ? m[2]! : li ? li[1]! : raw.replace(/^\s*>\s?/, '').replace(/^\s*\|(.*)\|\s*$/, (_, row: string) => row.split('|').map((c) => c.trim()).join('   ')));
    if (text) out.push({ kind: m ? (m[1]!.length === 1 ? 'h1' : m[1]!.length === 2 ? 'h2' : 'h3') : li ? 'li' : 'p', text });
    if (out.length === MOST_LINES) break;
  }
  return out;
}

const wraps = new Map<string, string[]>();
function wrapped(g: G, text: string, room: number): string[] {
  const key = `${g.font}|${room}|${text}`, had = wraps.get(key);
  if (had) return had;
  const out: string[] = [];
  let row = '';
  for (const word of text.split(/\s+/)) {
    const more = row ? `${row} ${word}` : word;
    if (row && g.measureText(more).width > room) { out.push(row); row = word; } else row = more;
  }
  out.push(row);
  if (wraps.size > 5000) wraps.clear();
  wraps.set(key, out);
  return out;
}

/** What of two sayings of a line is the same at its start and its end, in whole words; null when they are two different lines. */
export function reworded(before: string, after: string): { start: number; end: number } | null {
  const parts = (x: string) => x.match(/[\p{L}\p{N}'’]+|[^\p{L}\p{N}'’]/gu) ?? [], a = parts(before), b = parts(after), least = Math.min(a.length, b.length);
  let from = 0, to = 0;
  while (from < least && a[from] === b[from]) from++;
  while (to < least - from && a[a.length - 1 - to] === b[b.length - 1 - to]) to++;
  const start = b.slice(0, from).join('').length, end = b.slice(b.length - to).join('').length;
  return start + end < Math.max(before.length, after.length) * 0.35 ? null : { start, end };
}

type Change = { item: Line; is: 'same' | 'cut' | 'new' } | { item: Line; is: 'edit'; was: string; start: number; end: number };
/** A page's changes, where a line said another way is one line edited rather than one struck and one written. */
function pageChanges(before: readonly Line[], after: readonly Line[]): Change[] {
  const out: Change[] = [], all = changesOf(before, after, (a, b) => a.kind === b.kind && a.text === b.text);
  let cuts: Line[] = [];
  const drop = (n: number) => { for (const item of cuts.splice(0, n)) out.push({ item, is: 'cut' }); };
  for (const c of all) {
    if (c.is === 'cut') { cuts.push(c.item); continue; }
    const at = c.is === 'new' ? cuts.findIndex((x) => x.kind === c.item.kind && reworded(x.text, c.item.text)) : -1;
    if (at < 0) { if (c.is === 'same') drop(cuts.length); out.push(c); continue; }
    drop(at);
    const was = cuts.shift()!.text;
    out.push({ item: c.item, is: 'edit', was, ...reworded(was, c.item.text)! });
  }
  drop(cuts.length);
  return out;
}

export function pagePiece({ app, name }: About, steps: readonly Step[]): Piece | null {
  const pages = steps.map((s) => ({ when: s.whenMs, lines: linesOf(s.content) })).filter((p, i, all) => p.lines.length > 0 && (i === 0 || JSON.stringify(p.lines) !== JSON.stringify(all[i - 1]!.lines)));
  if (pages.length === 0) return null;
  const changes = pages.map((p, i) => {
    const all = pageChanges(i === 0 ? [] : pages[i - 1]!.lines, p.lines);
    const work = all.map((c) => (c.is === 'new' ? c.item.text.length + 8 : c.is === 'edit' ? c.item.text.length - c.start - c.end + 8 : 0)), sum = work.reduce((a, b) => a + b, 0) || 1;
    let gone = 0;
    // When each new line is typed, as parts of this point's time.
    const typed = work.map((n) => { const from = gone / sum; gone += n; return [from, gone / sum] as const; });
    return { all, typed, work: sum, cuts: all.some((c) => c.is === 'cut' || (c.is === 'edit' && c.was.length > c.start + c.end)) };
  });
  const shares = shared(changes.map((c) => c.work));
  const room = PAGE[0] - PAD * 2;
  // As tall as its longest needs (going by the letters), so that a short page is near enough to read.
  const tall = Math.max(...pages.map((p) => p.lines.reduce((sum, l, n) => { const look = LOOKS[l.kind]; return sum + (n > 0 ? look.above : 0) + Math.ceil((l.text.length * look.px * 0.5) / (room - look.inset)) * look.line; }, PAD * 2)));
  const size = [PAGE[0], Math.round(clamp(tall, 400, PAGE[1]))] as const;

  /** Draws (or only measures) the page at a point; how far down the hand is, and how long the page is. */
  const lay = (g: G, i: number, f: number, up: number, show: boolean) => {
    const { all, typed, cuts } = changes[i]!;
    const cut = cuts ? part(f, 0, 0.3) : 1, add = cuts ? part(f, 0.3, 1) : f;
    let y = PAD, hand = 0;
    all.forEach((c, n) => {
      const { item, is } = c, look = LOOKS[item.kind], write = is === 'new' || is === 'edit' ? part(add, ...typed[n]!) : 1;
      if ((is === 'new' && write === 0) || (is === 'cut' && cut === 1)) return;
      // The line as it stands now, and the part of it that is going (struck) or has just come (marked).
      let text = item.text, from = 0, to = 0;
      if (is === 'new') { text = text.slice(0, Math.ceil(write * text.length)); if (cuts) to = text.length; }
      if (is === 'cut') to = text.length;
      if (is === 'edit') {
        from = c.start;
        if (cut < 1) { text = c.was; to = text.length - c.end; }
        else { to = from + Math.ceil(write * (text.length - c.start - c.end)); text = text.slice(0, to) + text.slice(text.length - c.end); }
      }
      const going = is === 'cut' || (is === 'edit' && cut < 1);
      g.font = font(look.px, look.weight);
      // A line being written wraps where it will when whole, so its words don't jump from row to row.
      const rows = is === 'new' ? cutTo(wrapped(g, item.text, room - look.inset), text.length) : wrapped(g, text, room - look.inset), open = is === 'cut' ? 1 - easeOut(part(cut, 0.6, 1)) : is === 'new' ? easeOut(write * 5) : 1;
      const above = y === PAD ? 0 : look.above, high = (above + rows.length * look.line) * open, at = y + above * open - up;
      if (show && at < size[1] && at + high > 0) {
        const alpha = g.globalAlpha;
        g.globalAlpha = alpha * (is === 'cut' ? open : 1);
        const ink = is === 'cut' ? CARD_SOFT : item.kind === 'p' || item.kind === 'li' ? '#3a3a37' : CARD_INK;
        g.fillStyle = ink;
        if (item.kind === 'li') { g.beginPath(); g.arc(PAD + 6, at + look.line * 0.5, 3, 0, 7); g.fill(); }
        let gone = 0;
        rows.forEach((row, r) => {
          const x = PAD + look.inset, base = at + look.line * (r + 0.72);
          const a = clamp(from - gone, 0, row.length), b = clamp(to - gone, 0, row.length), left = x + g.measureText(row.slice(0, a)).width, wide = b > a ? g.measureText(row.slice(a, b).trimEnd()).width : 0;
          if (wide > 0 && !going) { g.fillStyle = `rgba(120, 140, 255, ${0.26 * (1 - part(f, 0.85, 1))})`; g.fillRect(left - 3, base - look.px, wide + 6, look.px * 1.35); g.fillStyle = ink; }
          g.fillText(row, x, base);
          if (wide > 0 && going) g.fillRect(left, base - look.px * 0.3, wide * easeOut(part(cut, 0, 0.4)), 1.5);
          const hands = is === 'new' ? text.length : to;
          if ((is === 'new' || is === 'edit') && !going && write > 0 && write < 1 && hands > gone && hands <= gone + row.length + 1) { g.fillStyle = CARD_INK; g.fillRect(x + g.measureText(row.slice(0, hands - gone)).width + 2, base - look.px * 0.85, 2, look.px * 1.1); g.fillStyle = ink; }
          gone += row.length + 1;
        });
        g.globalAlpha = alpha;
      }
      y += high;
      if (is === 'new' || is === 'edit' ? (going ? !hand : write > 0) : is === 'cut') hand = y;
    });
    return { hand: hand || y, long: y };
  };
  /** How far the page is scrolled for the hand to be in sight. */
  const scrolled = (g: G, i: number, f: number) => { const { hand, long } = lay(g, i, f, 0, false); return clamp(hand - size[1] * 0.72, 0, Math.max(0, long + PAD - size[1])); };
  return {
    app, name, size, whens: pages.map((p) => p.when), shares,
    draw: (g, u, rest) => {
      const [i, f] = pointAt(shares, u);
      if (app === 'notes') { g.fillStyle = '#fffaf0'; g.fillRect(0, 0, ...size); }
      const here = scrolled(g, i, f), up = i === 0 || f >= 0.25 ? here : mix(scrolled(g, i - 1, 1), here, easeOut(f / 0.25));
      lay(g, i, f, up * (1 - rest), true);
    },
  };
}
/** The first `n` letters of rows, counting the space between two rows. */
function cutTo(rows: readonly string[], n: number): string[] {
  const out: string[] = [];
  for (const row of rows) { if (n <= 0) break; out.push(row.slice(0, n)); n -= row.length + 1; }
  return out;
}

// --- Sheets ----------------------------------------------------------------------------------------------------------

const ROW = 46, MOST_ROWS = 14, MOST_COLUMNS = 6;
const amount = (c: string): number | null => { const n = Number(c.replace(/[,\s$€£¥%]/g, '')); return c.trim() !== '' && Number.isFinite(n) ? n : null; };
/** A number on its way to `to`, written as `to` is. */
const counted = (to: string, from: string, x: number): string => {
  const end = amount(to), start = amount(from) ?? 0;
  if (end === null || x >= 1) return to;
  const places = /\.(\d+)/.exec(to)?.[1]?.length ?? 0, n = mix(start, end, x);
  const body = to.includes(',') ? n.toLocaleString('en-US', { minimumFractionDigits: places, maximumFractionDigits: places }) : n.toFixed(places);
  return `${/^[^\d-]*/.exec(to)![0]}${body}${/[^\d]*$/.exec(to)![0].replace(/^[.,]/, '')}`;
};

/** `values` are the sheet's cells as it shows them now, for the cells that are worked out. */
export function sheetPiece({ app, name }: About, steps: readonly Step[], values: readonly (readonly string[])[], hide: boolean): Piece | null {
  const now = parseCsv(steps.at(-1)?.content ?? '');
  const sheets = steps.map((s) => ({
    when: s.whenMs,
    cells: parseCsv(s.content).slice(0, MOST_ROWS).map((row, r) => row.slice(0, MOST_COLUMNS).map((c, k) => {
      // A formula of the same words is worth what it is worth now; one that has changed since is not known.
      const text = c.startsWith('=') ? (now[r]?.[k] === c ? String(values[r]?.[k] ?? '') : '') : c;
      return hide && amount(text) !== null ? '•••' : hide ? withoutAmounts(text) : text;
    })),
  })).filter((s) => s.cells.some((r) => r.some((c) => c.trim())));
  if (sheets.length === 0) return null;
  const columns = Math.max(...sheets.flatMap((s) => s.cells.map((r) => r.findLastIndex((c) => c.trim()) + 1)), 1);
  const rows = Math.max(...sheets.map((s) => s.cells.findLastIndex((r) => r.some((c) => c.trim())) + 1), 1);
  const all = sheets.flatMap((s) => s.cells);
  const wide = Array.from({ length: columns }, (_, k) => clamp(Math.max(...all.map((r) => (r[k] ?? '').length)) * 11 + 44, 100, 330));
  const right = wide.map((_, k) => { const body = all.slice(1).map((r) => r[k] ?? '').filter(Boolean); return body.filter((c) => amount(c) !== null || c === '•••').length > body.length / 2; });
  const size = [Math.max(560, wide.reduce((a, b) => a + b, 0)), rows * ROW] as const;
  wide[0]! += size[0] - wide.reduce((a, b) => a + b, 0);
  const fresh = sheets.map((s, i) => s.cells.flatMap((r, y) => r.flatMap((c, x) => (c.trim() && c !== (sheets[i - 1]?.cells[y]?.[x] ?? '') ? [y * 100 + x] : []))));
  const shares = shared(fresh.map((f) => f.length * 9));
  return {
    app, name, size, whens: sheets.map((s) => s.when), shares,
    draw: (g, u) => {
      const [i, f] = pointAt(shares, u), cells = sheets[i]!.cells, was = sheets[i - 1]?.cells ?? [], order = fresh[i]!;
      for (let y = 0; y < rows; y++) {
        if (y === 0) { g.fillStyle = '#e8f3ec'; g.fillRect(0, 0, size[0], ROW); }
        let x = 0;
        for (let k = 0; k < columns; k++) {
          const at = order.indexOf(y * 100 + k), come = at < 0 ? 1 : easeOut(part(f, (at / order.length) * 0.75, (at / order.length) * 0.75 + 0.25));
          const to = cells[y]?.[k] ?? '', from = was[y]?.[k] ?? '', num = amount(to) !== null;
          const text = at < 0 ? to : come === 0 ? from : num ? counted(to, from, come) : to.slice(0, Math.ceil(to.length * come));
          if (at >= 0 && come > 0 && i > 0) { g.fillStyle = `rgba(52, 168, 100, ${0.2 * (1 - part(f, 0.8, 1))})`; g.fillRect(x, y * ROW, wide[k]!, ROW); }
          g.font = font(19, y === 0 ? 650 : 400);
          g.fillStyle = CARD_INK;
          g.textAlign = right[k] ? 'right' : 'left';
          if (text) g.fillText(clipped(g, text, wide[k]! - 32), right[k] ? x + wide[k]! - 18 : x + 18, y * ROW + 30);
          x += wide[k]!;
        }
        g.fillStyle = '#eeece6';
        g.fillRect(0, (y + 1) * ROW - 1, size[0], 1);
      }
      g.textAlign = 'left';
    },
  };
}

// --- Slides ----------------------------------------------------------------------------------------------------------

const TILE: readonly [number, number] = [430, 242], SLIDE_GAP = 22, MOST_SLIDES = 8;

export function slidesPiece({ app, name }: About, steps: readonly Step[]): Piece | null {
  const decks = steps.map((s) => ({ when: s.whenMs, slides: parseDeck(s.content).filter((x) => !x.skip).slice(0, MOST_SLIDES), looks: pptxDeck(parseDeck(s.content).filter((x) => !x.skip).slice(0, MOST_SLIDES), parseTheme(s.content), name).slides }))
    .filter((d) => d.slides.some(said));
  if (decks.length === 0) return null;
  const most = Math.max(...decks.map((d) => d.slides.length)), across = most > 1 ? 2 : 1, down = Math.ceil(most / across);
  const size = [across * TILE[0] + (across + 1) * SLIDE_GAP, down * TILE[1] + (down + 1) * SLIDE_GAP] as const;
  const fresh = decks.map((d, i) => d.slides.flatMap((s, n) => (JSON.stringify(s) === JSON.stringify(decks[i - 1]?.slides[n]) ? [] : [n])));
  const shares = shared(fresh.map((f) => f.length * 60));
  const one = (g: G, slide: Slide, look: (typeof decks)[number]['looks'][number]) => {
    const [w, h] = TILE;
    const bg = g.createLinearGradient(0, 0, w * 0.4, h);
    bg.addColorStop(0, look.bg.from);
    bg.addColorStop(1, look.bg.to ?? look.bg.from);
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(0, 0, w, h, 10);
    g.fill();
    g.clip();
    g.fillStyle = look.ink;
    const strong = g.globalAlpha, body = [...slide.bullets.filter((b) => b.trim()).map((b) => `•  ${plain(b)}`), ...slide.text.split('\n').map(plain).filter(Boolean)].slice(0, 4);
    g.font = font(27, 700);
    const title = wrapped(g, plain(slide.title), w - 64).slice(0, 3), tall = title.length * 32 + (body.length > 0 ? body.length * 23 + 12 : 0) + (slide.kicker ? 22 : 0);
    let y = (h - tall) / 2;
    if (slide.kicker) { g.font = font(13, 600); g.globalAlpha = strong * 0.7; g.fillText(clipped(g, plain(slide.kicker), w - 64), 32, y + 12); g.globalAlpha = strong; y += 22; }
    g.font = font(27, 700);
    for (const row of title) { g.fillText(row, 32, y + 25); y += 32; }
    y += 12;
    g.font = font(15);
    g.globalAlpha = strong * 0.85;
    for (const row of body) { g.fillText(clipped(g, row, w - 64), 32, y + 13); y += 23; }
    // Shapes and charts of the slide's own, as plain blocks of their color.
    for (const b of slide.boxes) {
      if (b.kind === 'text' && b.text) { g.globalAlpha = strong; g.fillStyle = b.color ?? look.ink; g.font = font(13 * (b.size ?? 1), 500); g.fillText(clipped(g, plain(b.text), (b.w / 100) * w), (b.x / 100) * w, (b.y / 100) * h + 14); }
      if (b.kind === 'rect' && b.fill) { g.globalAlpha = strong; g.fillStyle = b.fill; g.fillRect((b.x / 100) * w, (b.y / 100) * h, (b.w / 100) * w, (b.h / 100) * h); }
    }
  };
  return {
    app, name, size, whens: decks.map((d) => d.when), shares,
    draw: (g, u) => {
      const [i, f] = pointAt(shares, u), { slides, looks } = decks[i]!, order = fresh[i]!;
      g.fillStyle = '#f1eee8';
      g.fillRect(0, 0, ...size);
      slides.forEach((slide, n) => {
        const at = order.indexOf(n), span = 1 / Math.max(1, order.length), come = at < 0 ? 1 : easeOut(part(f, at * span, (at + 0.8) * span)), had = decks[i - 1]?.slides[n];
        const place = (y: number, alpha: number, s: Slide, look: (typeof looks)[number]) => { g.save(); g.globalAlpha *= alpha; g.translate(SLIDE_GAP + (n % across) * (TILE[0] + SLIDE_GAP), SLIDE_GAP + Math.floor(n / across) * (TILE[1] + SLIDE_GAP) + y); one(g, s, look); g.restore(); };
        if (come < 1 && had) place(0, 1, had, decks[i - 1]!.looks[n]!);
        if (come > 0) place((1 - come) * 60, come, slide, looks[n]!);
      });
    },
  };
}
const said = (s: Slide) => Boolean(s.title.trim() || s.text.trim() || s.bullets.length || s.boxes.length);

// --- Pictures --------------------------------------------------------------------------------------------------------

/** A file drawn at each point: `pictures` in order, each with when it stood so. */
export function picturePiece({ app, name }: About, pictures: readonly { when: number; image: CanvasImageSource & { width: number; height: number } }[]): Piece | null {
  const last = pictures.at(-1)?.image;
  if (!last || last.width === 0 || last.height === 0) return null;
  const k = Math.min(900 / last.width, 640 / last.height), size = [Math.round(last.width * k), Math.round(last.height * k)] as const;
  const shares = pictures.map(() => 1 / pictures.length);
  return {
    app, name, size, whens: pictures.map((p) => p.when), shares,
    draw: (g, u) => {
      const [i, f] = pointAt(shares, u), alpha = g.globalAlpha;
      const put = (image: (typeof pictures)[number]['image']) => { const { width, height } = image; const z = Math.min(size[0] / width, size[1] / height); g.drawImage(image, (size[0] - width * z) / 2, (size[1] - height * z) / 2, width * z, height * z); };
      if (i > 0 && f < 0.6) put(pictures[i - 1]!.image);
      g.globalAlpha = alpha * easeOut(f / 0.6);
      put(pictures[i]!.image);
      g.globalAlpha = alpha;
    },
  };
}
