import type { ReactNode } from 'react';
import { BAR_ICONS as I, barIcon, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry, type ToolList } from '../../ui';
// Style's panel has Docs' look (DocStylePanel), with what a cell has.
import '../../common/pages/docs-one.css';

/**
 * Sheets' tools in the one-row bar (docs/design/guide.md, The top bar): Add, Style, Number, Sum, and Sort and filter,
 * with Share at the end. A chart that is chosen brings its own. Rows and columns are also changed from their own letters
 * and numbers, functions stand beside the formula, and what is done to the whole sheet is under its name.
 * Sheets.tsx gives each tool what it does.
 */
export const SHEET_ICONS = {
  // An arrow into a page: the chosen chart put somewhere else.
  into: barIcon('M11 4.500h4.500v11h-11v-6M4.500 4.500l6 6M10.500 6.500v4h-4'),
  number: barIcon('M14.5 5.500l-9 9M6.5 5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM13.5 12a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z'),
  sum: barIcon('M14.5 4.500h-9l5 5.5-5 5.500h9'),
  filter: barIcon('M3.5 5h13l-5 6v4.500l-3-1.500v-3z'),
  chart: barIcon('M4 16V9M8.5 16V5M13 16v-5M3 16.500h14'),
  cells: barIcon('M4 6.500V4h2.500M13.5 4H16v2.500M16 13.500V16h-2.500M6.5 16H4v-2.500M7.5 7.500h5v5h-5z'),
  error: barIcon('M10 7v3.700M10 13v.01M10 3.500l7 12.500H3z'),
  left: barIcon('M4 5h12M4 8.500h8M4 12h12M4 15.500h8'),
  center: barIcon('M4 5h12M6 8.500h8M4 12h12M6 15.500h8'),
  right: barIcon('M4 5h12M8 8.500h8M4 12h12M8 15.500h8'),
};
const ICONS = SHEET_ICONS;
export const STYLE_ICONS = I;
const EDGES: Record<string, string> = { 'Bottom border': 'M3.5 16.500h13', 'Top border': 'M3.5 3.500h13', 'Outside borders': 'M3.5 3.500h13v13h-13z', 'All borders': 'M3.5 3.500h13v13h-13zM10 3.500v13M3.5 10h13', 'No border': '' };
export const edgeIcon = (label: string) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 3.500h13v13h-13zM10 3.500v13M3.5 10h13" strokeDasharray=".1 2.5" opacity=".6" />{EDGES[label] && <path d={EDGES[label]} />}</svg>;

/** A choice that is a color, and the color. */
export type ToneEntry = MenuEntry & { tone?: string };
/** What Style offers for the chosen cells. */
export interface CellStyles {
  bold: boolean; italic: boolean; underline: boolean;
  mark: (which: 'b' | 'i' | 'u') => void;
  align: readonly MenuEntry[];
  fill: readonly ToneEntry[];
  ink: readonly ToneEntry[];
  borders: readonly MenuEntry[];
  /** The looks for a whole table: a colored header row and banded rows. */
  tables: readonly ToneEntry[];
  rows: readonly MenuEntry[];
}

export function StylePanel({ s, close }: { s: CellStyles; close: () => void }) {
  const pick = (run: () => void) => () => { close(); run(); };
  const icon = (label: string, title: string, shape: ReactNode, on: boolean | undefined, run: () => void) => (
    <button key={label} type="button" aria-label={label} title={title} {...(on === undefined ? {} : { 'aria-pressed': on })} onClick={pick(run)}>{shape}</button>
  );
  const dots = (label: string, entries: readonly MenuEntry[]) => (
    <div className="sheet-style-line" role="group" aria-label={label}>
      <span aria-hidden="true">{label}</span>
      <div>{entries.map((e) => <button key={e.label} type="button" aria-label={e.label} title={e.label} aria-pressed={e.checked ?? false} onClick={pick(e.run)}>{e.checked === undefined && /^(No fill|Automatic)$/.test(e.label) ? <i className="sheet-style-none" /> : e.icon}</button>)}</div>
    </div>
  );
  return (
    <div className="doc-style sheet-style">
      <div className="doc-style-row" role="group" aria-label="Words">
        {icon('Bold', 'Bold (Ctrl+B)', I.bold, s.bold, () => s.mark('b'))}{icon('Italic', 'Italic (Ctrl+I)', I.italic, s.italic, () => s.mark('i'))}{icon('Underline', 'Underline (Ctrl+U)', I.underline, s.underline, () => s.mark('u'))}
      </div>
      <div className="doc-style-row" role="group" aria-label="Align">
        {s.align.map((e, i) => icon(e.label, e.label, [ICONS.left, ICONS.center, ICONS.right][i], e.checked ?? false, e.run))}
      </div>
      <div className="doc-style-row" role="group" aria-label="Borders">{s.borders.map((e) => icon(e.label, e.label, edgeIcon(e.label), undefined, e.run))}</div>
      {dots('Fill', s.fill)}
      {dots('Text', s.ink)}
      {dots('Table', s.tables)}
      <div className="doc-style-kinds">{s.rows.map((e) => <button key={e.label} type="button" disabled={e.disabled} onClick={pick(e.run)}>{e.label}</button>)}</div>
    </div>
  );
}

export function SheetsBar({ add, style, number, sums, arrange, errors, chart, name, share, tools }: {
  add: readonly MenuEntry[];
  style: CellStyles | null;
  number: readonly MenuEntry[];
  sums: readonly MenuEntry[];
  arrange: readonly MenuEntry[];
  /** Rows are hidden by a filter, or its buttons show. */
  errors: { count: number; next: () => void };
  /** The chosen chart: its kinds, showing the cells it draws, drawing the chosen ones, taking it away. */
  chart: { kinds: readonly MenuEntry[]; cells: readonly MenuEntry[]; useIn: () => void; remove: () => void } | null;
  name: readonly MenuEntry[];
  share: readonly MenuEntry[];
  tools: readonly ToolList[];
}) {
  const filtering = arrange.some((e) => e.label === 'Filter' && e.checked);
  const cells: BarTool[] = [
    ...(style ? [{ label: 'Style', title: 'Style: marks, colors, borders and tables', icon: I.style, side: 'format', card: true, panel: (close: () => void) => <StylePanel s={style} close={close} /> }] : []),
    { label: 'Number format', title: 'How numbers look', icon: ICONS.number, menu: number },
  ];
  const work: BarTool[] = [
    { label: 'Sum', title: 'Sum, average and count (Alt+= adds up)', icon: ICONS.sum, menu: sums },
    { label: 'Sort and filter', icon: ICONS.filter, pressed: filtering, menu: arrange },
  ];
  const wrong: BarTool[] = errors.count ? [{ label: `Next error (${errors.count})`, title: 'Go to the next cell whose formula gives an error', icon: ICONS.error, count: errors.count, run: errors.next }] : [];
  const drawn: BarTool[] = chart ? [
    { label: 'Chart type', icon: ICONS.chart, menu: chart.kinds },
    { label: 'Chart data', title: 'The cells this chart draws', icon: ICONS.cells, menu: chart.cells },
    { label: 'Use in…', title: 'Put this chart in a document or another app (Ctrl+C copies it)', icon: ICONS.into, run: chart.useIn },
    { label: 'Remove chart', icon: I.trash, run: chart.remove },
  ] : [];
  const all: ToolList[] = [
    ...(style ? [{ label: 'Style', entries: [
      { label: 'Bold', checked: style.bold, keys: 'Ctrl+B', run: () => style.mark('b') }, { label: 'Italic', checked: style.italic, keys: 'Ctrl+I', run: () => style.mark('i') }, { label: 'Underline', checked: style.underline, keys: 'Ctrl+U', run: () => style.mark('u') },
      ...style.align.map((e) => ({ ...e, label: `Align ${e.label.toLowerCase()}` })), ...style.borders, ...style.rows,
    ].map(({ icon: _i, ...e }) => e) }] : []),
    { label: 'Number format', entries: number.map(({ icon: _i, ...e }) => e) },
    { label: 'Sum', entries: sums },
    { label: 'Sort and filter', entries: arrange },
    ...tools,
  ];
  return <>
    {share.length > 0 && <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: export or print', icon: I.share, menu: share }} /></OneBarEnd>}
    <OneBarTools app="sheets" add={add} groups={chart ? [drawn] : [cells, work, wrong]} name={name} tools={all} />
  </>;
}
