import { isNotesFailure, type SheetChart, type SheetData } from '@mobius/shared';
import { chartSays } from '../library/chart-says';
import { chartData, parseRange } from '../library/sheet-cells';
import { cellShown, groupsThousands, type NumberFormat } from '../library/sheet-shown';
import { chartDrawing } from '../pages/chart-svg';
import { fileNamed, pictureFile, type HandChart, type Parcel } from './handing';
import { figureText, printOf, type FigureFrom } from './notebook-figure';

/**
 * A chart of a workbook on its way into a document: drawn as its card in Sheets has it, with where it is from, so the document can
 * offer the new drawing once its numbers say something else (DocFrom.tsx). Sheets gives one with `chartParcel` and
 * `copyChart`; a document that asks for one itself finds them with `chartsOf`.
 */
type Sheet = Pick<SheetData, 'workbook' | 'sheet' | 'cells' | 'values' | 'view'> & { charts?: SheetChart[] | undefined };
interface Drawn { name: string; print: string; svg: ReturnType<typeof chartDrawing>; numbers: HandChart }

/** A chart as its card in Sheets has it, and the print of what it shows; null when its range has no numbers. */
function drawnOf(sheet: Sheet, chart: SheetChart): Drawn | null {
  const { cells, values } = sheet, data = chartData(chart.range, values), formats: Readonly<Record<number, NumberFormat>> = sheet.view?.formats ?? {};
  const groups = new Map<number, boolean>();
  const grouped = (c: number) => { if (!groups.has(c)) groups.set(c, !formats[c] && groupsThousands(values, c)); return groups.get(c)!; };
  const words = data && chartSays(chart, cells, values, (r, c) => cellShown(cells[r]?.[c] ?? '', values[r]?.[c] ?? '', formats[c], grouped(c)), formats);
  // The print is of the cells as they stand, so a computer that writes numbers another way finds nothing changed.
  const plain = data && chartSays(chart, cells, values, (r, c) => values[r]?.[c] ?? '', {});
  if (!data || !words || !plain) return null;
  const g = parseRange(chart.range)!;
  const print = printOf(JSON.stringify([chart.kind, words.about, data, plain.says, plain.bars?.map((b) => [b.name, b.text]), data.series.map((_, i) => formats[g.c0 + 1 + i] ?? '')]));
  const numbers: HandChart = { type: chart.kind === 'line' || chart.kind === 'area' ? 'line' : 'column', title: words.says ?? words.about, labels: data.categories, series: data.series };
  return { name: words.about, print, svg: chartDrawing(words, data.categories, data.series, chart.kind), numbers };
}

/* A chart has no id, and its place and range move along as rows are put in, so all that tells it apart is kept. */
const idOf = (c: SheetChart): string => [c.at, c.kind, c.range, c.title ?? ''].join('|');
/** The chart a document's picture is of, in its sheet as it is now: where it was, or wherever it has moved to. */
export function chartStill(id: string, charts: readonly SheetChart[]): SheetChart | null {
  const [at, kind, range, ...rest] = id.split('|'), title = rest.join('|');
  const named = charts.filter((c) => (c.title ?? '') === title);
  const only = (these: readonly SheetChart[]) => (these.length === 1 ? these[0]! : null);
  return named.find((c) => c.at === at && c.range === range) ?? charts.find((c) => c.at === at && c.range === range)
    ?? (title ? only(named) : null) ?? only(named.filter((c) => c.at === at)) ?? only(named.filter((c) => c.range === range)) ?? only(named.filter((c) => c.kind === kind)) ?? only(charts.filter((c) => c.at === at));
}

async function pngOf({ svg, width, height }: Drawn['svg']): Promise<string> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width * 2; canvas.height = height * 2;
  const to = canvas.getContext('2d');
  if (!to) throw new Error('The chart could not be drawn.');
  to.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png').split(',')[1]!;
}

/** A chart for "Use in…": null when its range has no numbers to draw. */
export function chartParcel(sheet: Sheet, chart: SheetChart): Parcel | null {
  const drawn = drawnOf(sheet, chart);
  return drawn && parcelOf(sheet, chart, drawn);
}
function parcelOf(sheet: Sheet, chart: SheetChart, { name, print, svg, numbers }: Drawn): Parcel {
  const path = `sheets/${sheet.workbook}/${sheet.sheet}.csv`;
  return {
    from: { title: name, path, figure: figureText({ path, cell: idOf(chart), n: 0, print }) },
    picture: async () => pictureFile(`data:image/png;base64,${await pngOf(svg)}`, name),
    chart: numbers,
  };
}

/* ---------- Copied and pasted ---------- */

const KEY = 'mobius.copied-chart';
/** By then the clipboard more likely holds another picture that only has the same size. */
const STILL_MS = 10 * 60_000;
interface Copied { figure: string; title: string; width: number; height: number; at: number }
const sizeOf = async (file: Blob) => { const b = await createImageBitmap(file); const size = { width: b.width, height: b.height }; b.close(); return size; };

/** Ctrl+C on a chart: its picture, for anywhere. Where it is from stays in Mobius, for a document. False when it could not be copied. */
export async function copyChart(sheet: Sheet, chart: SheetChart): Promise<boolean> {
  const parcel = chartParcel(sheet, chart);
  if (!parcel?.picture) return false;
  try {
    const file = await parcel.picture();
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': file })]);
    window.localStorage.setItem(KEY, JSON.stringify({ figure: parcel.from.figure!, title: parcel.from.title, ...await sizeOf(file), at: Date.now() } satisfies Copied));
    return true;
  } catch { return false; }
}
/** What a pasted picture is, when it is the chart copied last. The clipboard writes the picture anew, so its size tells. */
export async function copiedChart(file: File): Promise<{ file: File; from: Parcel['from'] } | null> {
  try {
    const got = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Copied | null;
    if (!got || file.type !== 'image/png' || Date.now() - got.at > STILL_MS) return null;
    const size = await sizeOf(file);
    return size.width === got.width && size.height === got.height ? { file: new File([file], fileNamed(got.title, 'png', 'Chart'), { type: file.type }), from: { title: got.title, figure: got.figure } } : null;
  } catch { return null; }
}

/* ---------- Found again ---------- */

const placeOf = (path: string): { workbook: string; sheet: string } | null => { const m = /^sheets\/([^/]+)\/([^/]+)\.csv$/.exec(path); return m ? { workbook: m[1]!, sheet: m[2]! } : null; };
async function readSheet(path: string): Promise<Sheet | null> {
  const at = placeOf(path), got = at && await window.mobius.sheets?.read(at.workbook, at.sheet).catch(() => null);
  return got && !isNotesFailure(got) ? got : null;
}
/** What the workbook draws in a chart's place now: `same`, another drawing, or nothing. */
export async function chartNow(from: FigureFrom, read: (path: string) => Promise<Sheet | null> = readSheet, draw: typeof pngOf = pngOf): Promise<{ same: true } | { png: string; print: string } | null> {
  const sheet = await read(from.path), chart = sheet && chartStill(from.cell, sheet.charts ?? []), drawn = chart && drawnOf(sheet, chart);
  if (!drawn) return null;
  return drawn.print === from.print ? { same: true } : { png: await draw(drawn.svg), print: drawn.print };
}

/** A chart to pick, with its own small drawing. */
export interface ChartToPick { key: string; name: string; where: string; look: string; parcel: Parcel }
/** The charts of a sheet that have something to draw. */
export async function chartsOf(path: string): Promise<ChartToPick[]> {
  const sheet = await readSheet(path);
  return (sheet?.charts ?? []).flatMap((c) => {
    const drawn = drawnOf(sheet!, c);
    return drawn ? [{ key: `${path} ${idOf(c)}`, name: drawn.name, where: sheet!.workbook === sheet!.sheet ? sheet!.workbook : `${sheet!.workbook}, ${sheet!.sheet}`, look: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawn.svg.svg)}`, parcel: parcelOf(sheet!, c, drawn) }] : [];
  });
}
