/** Check for printing: the part against the printer's space, the floor, its pieces, overhangs, thin walls and footprint; each component of an assembly by itself, lying as Export lays it. */
import { useEffect, useMemo, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { PRINTERS, printChecks, readMesh, writePart, type Part, type PartMesh, type PrintCheck, type Vec3 } from './cad-format';
import { Button, Dialog } from '../../ui';

const PRINTER_KEY = 'mobius.cad.printer';
/** The printer chosen last, for the checks. */
export const printerNow = () => { let id = 'bambu'; try { id = localStorage.getItem(PRINTER_KEY) ?? id; } catch { /* the usual one */ } return PRINTERS.find((p) => p.id === id) ?? PRINTERS[0]!; };
interface Piece { name: string; count: number; mesh: PartMesh }

const Checks = ({ checks, label }: { checks: readonly PrintCheck[]; label: string }) => (
  <ul className="cad-checks" aria-label={label}>
    {checks.map((c) => (
      <li key={c.id} data-ok={c.ok || undefined}>
        <span className="cad-check-mark" aria-hidden="true">{c.ok ? '✓' : '!'}</span>
        <span><strong>{c.title}</strong><span className="muted">{c.detail}</span></span>
      </li>
    ))}
  </ul>
);

export function PrintDialog({ onOpenChange, part, path, mesh, onSave }: { /** Saves the file a slicer opens; given where Print it opens this. */ onSave?: () => void; onOpenChange: (o: boolean) => void; part: Part; path: string | null; mesh: PartMesh | null }) {
  const [printer, setPrinter] = useState(() => printerNow().id);
  const chosen = PRINTERS.find((p) => p.id === printer) ?? PRINTERS[0]!;
  /** An assembly's components as they are printed; null until they are there. */
  const [pieces, setPieces] = useState<Piece[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const assembly = !!part.components?.length;
  const text = useMemo(() => (assembly ? writePart(part) : null), [assembly, part]);
  useEffect(() => {
    const api = window.mobius.cad;
    if (!text || !api?.prints) return undefined;
    let gone = false;
    void api.prints(text, path ?? undefined).then((got) => {
      if (gone) return;
      if (isNotesFailure(got)) { setFailed(got.message); setPieces(null); } else { setFailed(null); setPieces(got.prints.map((p) => ({ name: p.name, count: p.ids.length, mesh: readMesh(p.mesh) }))); }
    }, (e: unknown) => { if (!gone) setFailed(e instanceof Error ? e.message : 'The part could not be built.'); });
    return () => { gone = true; };
  }, [text, path]);
  // The thin-wall check casts a ray from every face, so it is worked out only while this is open.
  const list: Piece[] | null = assembly ? pieces : mesh && mesh.triangles.length ? [{ name: '', count: 1, mesh }] : null;
  const checked = useMemo(() => list?.map((p) => ({ ...p, checks: printChecks(p.mesh, chosen.bed) })) ?? null, [pieces, mesh, assembly, chosen.bed]); // eslint-disable-line react-hooks/exhaustive-deps
  const bad = checked?.reduce((n, p) => n + p.checks.filter((c) => !c.ok).length, 0) ?? 0;
  const size = (m: PartMesh) => ([0, 1, 2].map((i) => Math.round((m.max[i]! - m.min[i]!) * 10) / 10) as Vec3).join(' × ');
  return (
    <Dialog open onOpenChange={onOpenChange} wide title="Check for printing"
      description={failed ?? (checked ? (bad ? `${bad} thing${bad === 1 ? '' : 's'} to look at before printing.` : `Ready to print: ${onSave ? 'save the file, and open it in your printer’s own app' : 'export it as STL or 3MF for your slicer'}.${assembly ? ' Each component comes out by itself, turned the way it prints best.' : ''}`) : assembly ? 'Building each component…' : 'There is nothing to check yet: add a shape first.')}
      actions={onSave
        ? <><Button onClick={() => onOpenChange(false)}>Done</Button><Button kind="primary" disabled={!checked} title="Kept with the part’s files. Open it in your printer’s own app (Bambu Studio, Cura, PrusaSlicer), which sends it to the printer" onClick={() => { onOpenChange(false); onSave(); }}>Save the file to print</Button></>
        : <Button kind="primary" onClick={() => onOpenChange(false)}>Done</Button>}>
      <label className="cad-field cad-printer">
        <span>Printer</span>
        <select aria-label="Printer" value={chosen.id} onChange={(e) => { setPrinter(e.target.value); try { localStorage.setItem(PRINTER_KEY, e.target.value); } catch { /* kept for this time only */ } }}>
          {PRINTERS.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.bed.join(' × ')} mm)</option>)}
        </select>
      </label>
      {checked && !assembly && checked.map((p) => <Checks key="part" label="Checks" checks={p.checks} />)}
      {checked && assembly && <ul className="cad-prints" aria-label="Components">
        {/* What is in order needs no more than a line. */}
        {checked.map((p, i) => {
          const wrong = p.checks.filter((c) => !c.ok);
          return (
            <li key={i} aria-label={p.name || 'Shapes in no component'}>
              <div className="cad-print-name"><strong>{p.name || 'Shapes in no component'}{p.count > 1 ? ` × ${p.count}` : ''}</strong><span className="muted">{size(p.mesh)} mm{wrong.length ? '' : ', ready to print'}</span></div>
              {wrong.length > 0 && <Checks checks={wrong} label={`To look at in ${p.name}`} />}
            </li>
          );
        })}
      </ul>}
    </Dialog>
  );
}
