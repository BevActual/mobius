import type { Box, Slide } from './slides-format';
import { matchesIn, replaceIn } from '../../common/pages/text-find';

/** Each piece of a slide's words, passed through `each`; the slide itself when nothing changed. */
function mapWords(slide: Slide, each: (text: string) => string): Slide {
  let changed = false;
  const word = (text: string) => { const next = each(text); if (next !== text) changed = true; return next; };
  const box = (b: Box): Box => ({
    ...b,
    ...(b.text !== undefined ? { text: word(b.text) } : {}),
    ...(b.table ? { table: { ...b.table, rows: b.table.rows.map((row) => row.map(word)) } } : {}),
    ...(b.chart ? { chart: { ...b.chart, labels: b.chart.labels.map(word), series: b.chart.series.map((s) => ({ ...s, name: word(s.name) })) } } : {}),
  });
  const next: Slide = {
    ...slide, kicker: word(slide.kicker), title: word(slide.title), bullets: slide.bullets.map(word), text: word(slide.text), notes: word(slide.notes), boxes: slide.boxes.map(box),
  };
  return changed ? next : slide;
}

/** How many times `find` is on a slide: its words, its presenter notes, and its boxes, tables and charts. */
export function countOnSlide(slide: Slide, find: string, matchCase: boolean): number {
  let count = 0;
  if (find) mapWords(slide, (text) => { count += matchesIn(text, find, matchCase).length; return text; });
  return count;
}

/** The deck with `find` replaced everywhere; slides without it are the same objects as before. */
export function replaceInSlides(slides: readonly Slide[], find: string, replace: string, matchCase: boolean): Slide[] {
  return slides.map((s) => (find ? mapWords(s, (text) => replaceIn(text, find, replace, matchCase).text) : s));
}
