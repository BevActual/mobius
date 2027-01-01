import { useEffect, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { Button, Dialog } from '../../ui';
import { MATERIAL, partsList, partsText, partsWorkbook, type PartsRow } from './cad-parts';
import { readMesh, writePart, type Part } from './cad-format';
import { weigh } from './CadMachine';
import type { SheetStart } from '../../common/library/starts';

/**
 * Parts list: what the machine is made of, each different component once with how many there are, its material, size and
 * weight. It goes to Sheets, where prices can be put in.
 */
export function PartsDialog({ part, path, title, onOpenChange, onSheet, onChoose, onCopied }: {
  part: Part; path: string | null; title: string; onOpenChange: (open: boolean) => void;
  onSheet?: (start: SheetStart) => void;
  onChoose: (component: string) => void;
  onCopied: () => void;
}) {
  const [rows, setRows] = useState<PartsRow[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Built whole: the view may have it cut away, and a cut component weighs less.
  const text = writePart({ ...part, section: undefined });
  useEffect(() => {
    let live = true;
    void window.mobius.cad?.mesh(text, path ?? undefined).then((got) => {
      if (!live) return;
      if (isNotesFailure(got)) setFailed(got.message); else setRows(partsList(part, readMesh(got)));
    });
    return () => { live = false; };
  }, [text, path]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = rows?.reduce((n, r) => n + r.count, 0) ?? 0;
  const copy = () => { void navigator.clipboard.writeText(partsText(rows ?? [])).then(onCopied); };
  return (
    <Dialog open onOpenChange={onOpenChange} wide title="Parts list"
      description="Weights come from each component’s finish and its solid shape."
      actions={<>
        <Button kind="quiet" disabled={!rows?.length} onClick={copy}>Copy</Button>
        {onSheet && <Button kind="primary" disabled={!rows?.length} onClick={() => { onOpenChange(false); onSheet(partsWorkbook(title, rows!)); }}>Open in Sheets</Button>}
      </>}>
      {!rows ? <p className={failed ? 'cad-bad' : 'muted'} role={failed ? 'alert' : 'status'}>{failed ?? 'Counting the parts…'}</p> : (
        <div className="cad-parts">
          <table aria-label="Parts">
            <thead><tr><th scope="col">Part</th><th scope="col">Count</th><th scope="col">Material</th><th scope="col">Size (mm)</th><th scope="col">Each</th><th scope="col">Weight</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.ids[0]}>
                <td><button type="button" title="Choose it in the view" onClick={() => onChoose(r.ids[0]!)}>{r.name}</button></td>
                <td>{r.count}</td><td>{MATERIAL[r.finish]}</td><td>{r.size.join(' × ')}</td><td>{weigh(r.each)}</td><td>{weigh(r.each * r.count)}</td>
              </tr>
            ))}</tbody>
            <tfoot><tr><th scope="row">{rows.length} {rows.length === 1 ? 'kind of part' : 'kinds of part'}</th><td>{count}</td><td /><td /><td /><td>{weigh(rows.reduce((n, r) => n + r.each * r.count, 0))}</td></tr></tfoot>
          </table>
        </div>
      )}
    </Dialog>
  );
}
