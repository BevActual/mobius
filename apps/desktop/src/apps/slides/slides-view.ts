import { blankSlide, writeSlide, type Slide } from './slides-format';

/**
 * The Slides app's arithmetic, kept apart from the screen so it can be tested: moving a slide in the navigator, the
 * layouts a new slide starts from, the presenter's clock, typing a slide number to jump in Play, and how long a deck runs.
 */

/** The list with the item at `from` taken out and put back so it lands before what was at `to` (0 to the length). */
export function moveSlide<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return [...list];
  const at = Math.max(0, Math.min(list.length, to));
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(at > from ? at - 1 : at, 0, item!);
  return next;
}

/** Where a slide dragged to the navigator lands: before or after the thumbnail under the pointer, by its half. */
export function dropIndex(over: number, pointerY: number, top: number, height: number): number {
  return pointerY > top + height / 2 ? over + 1 : over;
}

/** Where the slide picked after a move ends up, so it stays picked. */
export const movedTo = (from: number, to: number): number => (to > from ? to - 1 : to);

export type LayoutId = 'title' | 'bullets' | 'section' | 'statement' | 'blank';
export interface Layout { id: LayoutId; name: string; /** The new slide: no words, only a style that suits the part. */ make: () => Slide; /** The layout's picture, with words in it. */ show: () => Slide }

const layout = (id: LayoutId, name: string, style: Slide['style'], words: Partial<Slide> = {}): Layout => ({
  id, name, make: () => ({ ...blankSlide(), style }), show: () => ({ ...blankSlide(), style, ...words }),
});
/** What a new slide starts as, as Keynote's master slides do. Its fields say what goes in them, so none of it can be left in and played. */
export const LAYOUTS: readonly Layout[] = [
  layout('title', 'Title', 'accent', { kicker: 'June 2027', title: 'Presentation title' }),
  layout('bullets', 'Title and bullets', 'light', { title: 'Slide title', bullets: ['First point', 'Second point', 'Third point'] }),
  layout('section', 'Section', 'dark', { kicker: 'Part 2', title: 'Section title' }),
  layout('statement', 'Statement', 'warm', { title: 'One big idea, said plainly.' }),
  layout('blank', 'Blank', 'light'),
];

/**
 * Which layout a slide reads as, for marking it in the inspector. A deck keeps no layout, so this goes by shape:
 * bullets make Title and bullets, a kicker over a title is a Section on dark and a Title otherwise, a title alone is a
 * Statement, and nothing at all is Blank, or the layout whose style it has. A slide with body text only matches none.
 */
export function layoutOf(slide: Slide): LayoutId | null {
  const has = (s: string) => s.trim().length > 0;
  const bullets = slide.bullets.some(has);
  if (bullets) return 'bullets';
  if (has(slide.text)) return null;
  if (has(slide.kicker) && has(slide.title)) return slide.style === 'dark' ? 'section' : 'title';
  if (has(slide.title)) return 'statement';
  if (!has(slide.kicker)) return slide.style === 'light' ? 'blank' : LAYOUTS.find((l) => l.make().style === slide.style)!.id;
  return null;
}

/** A slide given another layout: its style, with everything already on the slide kept. Blank takes the words off. */
export function laidOut(slide: Slide, to: Layout): Slide {
  const { style } = to.make();
  return to.id === 'blank' ? { ...slide, style, kicker: '', title: '', bullets: [], text: '' } : { ...slide, style };
}

/** Elapsed time as the presenter's clock shows it: 4:05, or 1:02:09 past an hour. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

/** The slide (from 0) that digits typed in Play name, or null when they name none. */
export function jumpTarget(digits: string, count: number): number | null {
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  return n >= 1 && n <= count ? n - 1 : null;
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

const slideSeconds = (s: Slide): number => Math.max(30, (words(s.notes) / 130) * 60);

/** How long, as it is said aloud: "a minute and a half". */
export function aboutTime(ms: number): string {
  const halves = Math.round(ms / 30_000), whole = Math.floor(halves / 2), half = halves % 2 === 1;
  if (halves < 1) return 'a few seconds';
  if (whole === 0) return 'half a minute';
  if (whole === 1) return half ? 'a minute and a half' : 'a minute';
  const said = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][whole - 2] ?? String(whole);
  return half && whole <= 10 ? `${said} and a half minutes` : `${said} minutes`;
}

/**
 * Where the talk stands against the time set for it. Each slide gets its share of the `minutes` by how long its notes
 * take to say (as talkMinutes counts), and a talk begun part way through has the share of the slides from there on.
 * Half a minute either way is on time.
 */
export function pace({ slides, shown, from, at, minutes, spent }: { slides: readonly Slide[]; /** The slides that play, by number. */ shown: readonly number[]; from: number; at: number; minutes: number; /** In milliseconds. */ spent: number }): { total: number; words: string } {
  const long = shown.map((i) => slideSeconds(slides[i]!));
  const sum = (n: number) => long.slice(0, n).reduce((a, b) => a + b, 0);
  const each = (minutes * 60_000) / sum(long.length);
  const begun = sum(Math.max(0, shown.indexOf(from))), pos = Math.max(0, shown.indexOf(at));
  const starts = (sum(pos) - begun) * each, ends = (sum(pos + 1) - begun) * each, total = (sum(long.length) - begun) * each;
  const slack = 30_000;
  const say = spent > total + slack ? `You are about ${aboutTime(spent - total)} over.`
    : spent > ends + slack ? `You are about ${aboutTime(spent - ends)} behind.`
      : spent < starts - slack ? `You are about ${aboutTime(starts - spent)} ahead.`
        : spent >= ends - 5000 ? `On time. ${pos === shown.length - 1 ? 'Time to finish.' : 'Time for the next slide.'}`
          : `On time. You have about ${aboutTime(ends - spent)} left on this slide.`;
  return { total, words: say };
}

/** How long a deck runs, in whole minutes: its presenter notes read at 130 words a minute, and at least 30 s a slide. */
export function talkMinutes(slides: readonly Slide[]): number {
  const seconds = slides.reduce((sum, s) => sum + slideSeconds(s), 0);
  return Math.max(1, Math.round(seconds / 60));
}

/** The slides Play shows, by their number in the deck: every one not marked to skip. */
export const playOrder = (slides: readonly Slide[]): number[] => slides.flatMap((s, i) => (s.skip ? [] : [i]));

/** The first slide whose text has `words` (any case), or null. */
export function slideWith(slides: readonly Slide[], words: string): number | null {
  const want = words.trim().toLowerCase();
  if (!want) return null;
  const i = slides.findIndex((s) => writeSlide(s).toLowerCase().includes(want));
  return i < 0 ? null : i;
}

/** A deck about to open from Ctrl+K on words inside it: the editor shows the slide with them (see takeWantedSlide). */
let wanted: { path: string; words: string } | null = null;
const asked = new Set<() => void>();
export function showSlideWith(path: string, words: string): void { wanted = { path, words }; for (const tell of asked) tell(); }
/** Tells `tell` whenever a slide is asked for (a deck already open still moves to it). Returns the way to stop. */
export function onSlideWanted(tell: () => void): () => void { asked.add(tell); return () => { asked.delete(tell); }; }
/** The slide asked for on this deck, once: null when none was, or the deck has no slide with the words yet. */
export function takeWantedSlide(path: string, slides: readonly Slide[]): number | null {
  if (!wanted || wanted.path !== path) return null;
  const i = slideWith(slides, wanted.words);
  if (i !== null) wanted = null;
  return i;
}

/** Where a box being moved or sized lines up: the edges and middles of the slide and of the other boxes. */
export interface Snapped { x: number; y: number; w: number; h: number; guides: { x: number[]; y: number[] } }
/**
 * A box being moved (or, `sizing`, its far corner dragged) pulled onto the nearest line within reach: the slide's edges
 * and middle, and the other boxes' edges and middles, as Keynote and PowerPoint do. `reach` is in percent of the
 * slide's width; heights reach as far on screen (16:9). The lines it sits on come back as guides to draw.
 */
export function snapBox(box: { x: number; y: number; w: number; h: number }, others: readonly { x: number; y: number; w: number; h: number }[], sizing: boolean, reach = 1): Snapped {
  const lines = (along: 'x' | 'y') => {
    const out = [0, 50, 100];
    for (const o of others) { const at = along === 'x' ? o.x : o.y, len = along === 'x' ? o.w : o.h; out.push(at, at + len / 2, at + len); }
    return out;
  };
  const pick = (edges: number[], targets: number[], within: number) => {
    let best: { by: number; line: number } | null = null;
    for (const e of edges) for (const t of targets) { const by = t - e; if (Math.abs(by) <= within && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, line: t }; }
    return best;
  };
  const r = (n: number) => Math.round(n * 10) / 10;
  const out: Snapped = { ...box, guides: { x: [], y: [] } };
  const reachY = (reach * 16) / 9;
  if (sizing) {
    const sx = pick([box.x + box.w], lines('x'), reach), sy = pick([box.y + box.h], lines('y'), reachY);
    if (sx) { out.w = r(Math.max(0, box.w + sx.by)); out.guides.x.push(sx.line); }
    if (sy) { out.h = r(Math.max(0, box.h + sy.by)); out.guides.y.push(sy.line); }
    return out;
  }
  const sx = pick([box.x, box.x + box.w / 2, box.x + box.w], lines('x'), reach);
  const sy = pick([box.y, box.y + box.h / 2, box.y + box.h], lines('y'), reachY);
  if (sx) { out.x = r(box.x + sx.by); out.guides.x.push(sx.line); }
  if (sy) { out.y = r(box.y + sy.by); out.guides.y.push(sy.line); }
  return out;
}

type Place = { x: number; y: number; w: number; h: number };
export type AlignHow = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';
export const ALIGNS: readonly { id: AlignHow; name: string }[] = [
  { id: 'left', name: 'Align left' }, { id: 'centre', name: 'Align center' }, { id: 'right', name: 'Align right' },
  { id: 'top', name: 'Align top' }, { id: 'middle', name: 'Align middle' }, { id: 'bottom', name: 'Align bottom' },
];
const tidy = (n: number) => Math.round(n * 10) / 10;

/**
 * The boxes at `which` lined up, as Keynote and PowerPoint do: with two or more, on the edge or middle of the block
 * they make together; one box alone lines up on the slide. The other boxes stay as they are.
 */
export function alignBoxes<T extends Place>(boxes: readonly T[], which: readonly number[], how: AlignHow): T[] {
  const picked = which.filter((i) => i >= 0 && i < boxes.length);
  if (!picked.length) return [...boxes];
  const of = picked.map((i) => boxes[i]!);
  const [x0, y0, x1, y1] = picked.length === 1 ? [0, 0, 100, 100] : [Math.min(...of.map((b) => b.x)), Math.min(...of.map((b) => b.y)), Math.max(...of.map((b) => b.x + b.w)), Math.max(...of.map((b) => b.y + b.h))];
  return boxes.map((b, i) => {
    if (!picked.includes(i)) return b;
    switch (how) {
      case 'left': return { ...b, x: tidy(x0) };
      case 'centre': return { ...b, x: tidy((x0 + x1) / 2 - b.w / 2) };
      case 'right': return { ...b, x: tidy(x1 - b.w) };
      case 'top': return { ...b, y: tidy(y0) };
      case 'middle': return { ...b, y: tidy((y0 + y1) / 2 - b.h / 2) };
      default: return { ...b, y: tidy(y1 - b.h) };
    }
  });
}

/**
 * Three or more boxes spaced evenly across (or down): the first and last stay, the ones between move so the gaps
 * between them are the same, in the order they sit on the slide.
 */
export function distributeBoxes<T extends Place>(boxes: readonly T[], which: readonly number[], across: boolean): T[] {
  const picked = which.filter((i) => i >= 0 && i < boxes.length);
  if (picked.length < 3) return [...boxes];
  const at = (b: Place) => (across ? b.x : b.y), len = (b: Place) => (across ? b.w : b.h);
  const order = [...picked].sort((a, b) => at(boxes[a]!) - at(boxes[b]!));
  const first = boxes[order[0]!]!, last = boxes[order[order.length - 1]!]!;
  const used = order.reduce((n, i) => n + len(boxes[i]!), 0);
  const gap = (at(last) + len(last) - at(first) - used) / (order.length - 1);
  const out = [...boxes];
  let next = at(first) + len(first) + gap;
  for (const i of order.slice(1, -1)) {
    const b = boxes[i]!;
    out[i] = across ? { ...b, x: tidy(next) } : { ...b, y: tidy(next) };
    next += len(b) + gap;
  }
  return out;
}
