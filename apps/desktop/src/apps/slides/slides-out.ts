import { linesOf, useIn, type Parcel } from '../../common/between/handing';
import { tableOf } from '../../common/between/hand-table';
import { chartTable, type Box, type Slide } from './slides-format';
import { plainWords } from './slides-marks';

/* What a slide gives another app: a table, a chart's numbers, or its words as lines. */

/** One box, or null for one with nothing another app takes. */
export function boxParcel(box: Box, from: Parcel['from']): Parcel | null {
  const { table, chart } = box;
  if (box.kind === 'table' && table) return { from, table: async () => tableOf(table.rows.map((r) => r.map(plainWords)), table.header) };
  if (box.kind === 'chart' && chart) return { from, table: async () => tableOf(chartTable(chart).split('\n').map((r) => r.split('\t')), true) };
  const lines = box.kind === 'text' ? linesOf(plainWords(box.text ?? '')) : [];
  return lines.length ? { from, lines } : null;
}

/** A whole slide: its bullets and other words, or with none of those its first table or chart. */
export function slideParcel(slide: Slide, deck: Parcel['from']): Parcel | null {
  const from = { ...deck, title: plainWords(slide.title).trim() || deck.title };
  const lines = [...slide.bullets, slide.text, ...slide.boxes.filter((b) => b.kind === 'text').map((b) => b.text ?? '')].flatMap((t) => linesOf(plainWords(t)));
  if (lines.length) return { from, lines };
  const box = slide.boxes.find((b) => b.kind === 'table' || b.kind === 'chart');
  return box ? boxParcel(box, from) : null;
}

/** The row in a menu. */
export const outEntry = (parcel: Parcel | null) => ({ label: 'Use in…', separated: true, disabled: !parcel, run: () => { if (parcel) useIn([parcel]); } });
