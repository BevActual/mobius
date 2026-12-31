import type { MouseEvent, ReactNode } from 'react';
import { AllSettings, Colors, Pictures, Switch } from '../../ui';
import type { NumberFormat } from './sheets-view';
import { SHEET_ICONS as ICONS, STYLE_ICONS as I, edgeIcon, type CellStyles, type ToneEntry } from './SheetsBar';

/** A press beside the grid leaves the keys and the chosen cells where they are; a field for words takes them. */
const stay = (e: MouseEvent) => { if (!(e.target as Element).closest('input[type="text"]')) e.preventDefault(); };

const FORMATS: readonly { id: NumberFormat; name: string; looks: string; title: string }[] = [
  { id: 'auto', name: 'Plain', looks: '123', title: 'Automatic (1234.5)' }, { id: 'number', name: 'Number', looks: '1,234', title: 'Number (1,234.50)' },
  { id: 'currency', name: 'Money', looks: '$12', title: 'Currency ($1,234.50)' }, { id: 'percent', name: 'Percent', looks: '12%', title: 'Percentage (12%)' },
  { id: 'date', name: 'Date', looks: '6 Dec', title: 'Date (6 Dec 2026)' },
];

/** A table in one of the looks, drawn small: its header, and every other row in a band. */
const tablePicture = (color: string) => (
  <span className="sheet-card-table" style={{ color }}><b /><b /><b data-band="" /><b /></span>
);

/**
 * Style beside the grid (docs/design/apps-and-the-desk.md), the card every app has: how numbers look, marks and
 * alignment, fill, a look for the whole table, lines. The rest is behind All settings.
 */
export function SheetCard({ s, at, format, onFormat, header, onHeader, all, onAll }: {
  s: CellStyles | null;
  /** The chosen cells, in words. */
  at: string;
  format: NumberFormat;
  onFormat: (f: NumberFormat) => void;
  header: boolean;
  onHeader: (on: boolean) => void;
  all: boolean;
  onAll: (all: boolean) => void;
}) {
  const icon = (label: string, title: string, shape: ReactNode, on: boolean | undefined, run: () => void) => (
    <button key={label} type="button" aria-label={label} title={title} {...(on === undefined ? {} : { 'aria-pressed': on })} onClick={run}>{shape}</button>
  );
  const tones = (label: string, name: string, entries: readonly ToneEntry[], none: string) => {
    const now = entries.find((e) => e.checked)?.label ?? none;
    return (
      <div className="sheet-card-part">
        <h3>{name}<span>{now === none ? 'None' : now}</span></h3>
        <Colors label={label} value={now} onPick={(id) => entries.find((e) => e.label === id)?.run()} choices={entries.map((e) => ({ id: e.label, name: e.label, fill: e.tone ?? 'none' }))} />
      </div>
    );
  };
  return (
    <div className="sheet-card" role="group" aria-label="Style" onMouseDown={stay}>
      <p className="sheet-card-at">{at}</p>
      <Pictures label="Number format" value={format} onPick={(id) => onFormat(id as NumberFormat)} choices={FORMATS.map((f) => ({ id: f.id, name: f.name, title: f.title, picture: f.looks }))} />
      {s && <>
        <div className="sheet-card-row">
          <div className="sheet-card-bar" role="group" aria-label="Words">
            {icon('Bold', 'Bold (Ctrl+B)', I.bold, s.bold, () => s.mark('b'))}{icon('Italic', 'Italic (Ctrl+I)', I.italic, s.italic, () => s.mark('i'))}{icon('Underline', 'Underline (Ctrl+U)', I.underline, s.underline, () => s.mark('u'))}
          </div>
          <div className="sheet-card-bar" role="group" aria-label="Align">{s.align.map((e, i) => icon(e.label, e.label, [ICONS.left, ICONS.center, ICONS.right][i], e.checked ?? false, e.run))}</div>
        </div>
        {tones('Fill', 'Fill', s.fill, 'No fill')}
        <div className="sheet-card-part"><h3>Table</h3>
          <Pictures label="Table" value={null} onPick={(id) => s.tables.find((e) => e.label === id)?.run()} choices={s.tables.map((e) => ({ id: e.label, name: e.label, picture: tablePicture(e.tone ?? 'currentColor') }))} />
        </div>
        <div className="sheet-card-part"><h3>Lines</h3>
          <div className="sheet-card-bar" role="group" aria-label="Borders">{s.borders.map((e) => icon(e.label, e.label, edgeIcon(e.label), undefined, e.run))}</div>
        </div>
      </>}
      {all && <>
        {s && tones('Text', 'Text color', s.ink, 'Automatic')}
        <Switch label="First row is a header" checked={header} onChange={onHeader} />
        {s && <div className="sheet-card-more">{s.rows.map((e) => <button key={e.label} type="button" disabled={e.disabled} onClick={e.run}>{e.label}</button>)}</div>}
      </>}
      <AllSettings all={all} onAll={onAll} />
    </div>
  );
}
