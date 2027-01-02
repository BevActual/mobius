import { useEffect, useRef, useState } from 'react';
import { Button, Dialog } from '../../ui';
import { chartsOf, type ChartToPick } from '../../common/between/sheet-chart';
import '../../common/between/pick-from-mobius.css';
import './doc-chart.css';

/** Sheets looked through, worked on last first, and charts shown: past this a workbook's name finds it sooner. */
const SHEETS = 60, SHOWN = 24;

/**
 * "Chart from a workbook…": the charts of the workbooks, each as it would stand on the page. The one pressed goes in
 * where the cursor is, and the document keeps up with it (DocFrom.tsx).
 */
export function DocChart({ onPick, onClose }: { onPick: (file: File, figure: string | undefined) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<readonly ChartToPick[]>([]);
  const [looking, setLooking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const q = query.trim().toLowerCase();
  useEffect(() => {
    let live = true;
    setLooking(true); setFound([]);
    const look = async () => {
      const [books, recent] = await Promise.all([window.mobius.sheets?.list(), window.mobius.files?.recent?.(500)]).catch(() => [undefined, undefined]);
      const when = new Map(recent && 'entries' in recent ? recent.entries.map((e, i) => [e.path, i]) : []), at = (p: string) => when.get(p) ?? Number.MAX_SAFE_INTEGER;
      const paths = (Array.isArray(books) ? books : []).flatMap((b) => b.sheets.map((s) => `sheets/${b.name}/${s}.csv`)).sort((a, b) => at(a) - at(b));
      // A name typed may be the workbook's or the chart's own, so those of that name are looked in first.
      const sorted = q ? [...paths.filter((p) => p.toLowerCase().includes(q)), ...paths.filter((p) => !p.toLowerCase().includes(q))] : paths;
      const got: ChartToPick[] = [];
      for (const path of sorted.slice(0, SHEETS)) {
        const more = (await chartsOf(path).catch(() => [])).filter((c) => !q || `${c.name}\n${c.where}`.toLowerCase().includes(q));
        if (!live) return;
        if (more.length) { got.push(...more); setFound(got.slice(0, SHOWN)); }
        if (got.length >= SHOWN) break;
      }
      setLooking(false);
    };
    const t = window.setTimeout(() => void look(), q ? 180 : 0);
    return () => { live = false; window.clearTimeout(t); };
  }, [q]);
  const pick = async (c: ChartToPick) => {
    if (busy) return;
    setBusy(true); setProblem(null);
    try { onPick(await c.parcel.picture!(), c.parcel.from.figure); }
    catch { setProblem('The chart could not be drawn.'); setBusy(false); }
  };
  return (
    <Dialog open wide className="pick-mobius" title="Chart from a workbook" initialFocus={field} onOpenChange={(o) => { if (!o) onClose(); }} actions={<Button onClick={onClose}>Cancel</Button>}>
      <input ref={field} type="search" className="side-search" aria-label="Search charts" placeholder="Search charts and workbooks" value={query} onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && found[0] && !looking) { e.preventDefault(); void pick(found[0]); } else if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } }} />
      {problem && <p className="field-error" role="alert">{problem}</p>}
      <div className="pick-mobius-grid doc-charts" role="group" aria-label="Charts" aria-busy={looking || undefined}>
        {found.map((c) => (
          <button key={c.key} type="button" className="pick-mobius-tile" disabled={busy} onClick={() => void pick(c)}>
            <img src={c.look} alt="" draggable={false} />
            <span className="files-recent-name">{c.name}</span>
            <span className="files-recent-about">{c.where}</span>
          </button>
        ))}
      </div>
      {!looking && found.length === 0 && <p className="note-empty">{q ? `No chart or workbook is called “${query.trim()}”.` : 'No workbook has a chart yet. Choose some cells in Sheets, then Add, to draw one.'}</p>}
    </Dialog>
  );
}
