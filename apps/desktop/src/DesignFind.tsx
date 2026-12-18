import { useMemo, useState } from 'react';
import { Button, Checkbox, Dialog, TextField } from './ui';
import type { DesignDoc } from './design-format';
import { findText } from './design-find';

/**
 * Find and replace text across a design's layers, as Figma's Find and replace has it: every text layer and every
 * copy's own text on every page. Replace all is one change, so Undo takes it back.
 */
export function DesignFindDialog({ doc, onReplace, onShow, onClose }: {
  doc: DesignDoc;
  onReplace: (find: string, replace: string, matchCase: boolean) => void;
  /** Picks a layer where the word was found and brings it into view. */
  onShow: (frame: string, layer: string) => void;
  onClose: () => void;
}) {
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const found = useMemo(() => findText(doc, find, matchCase), [doc, find, matchCase]);
  const count = found.reduce((n, f) => n + f.count, 0);
  const layers = new Set(found.map((f) => f.layer)).size;
  const nameOf = (frame: string, layer: string) => {
    const f = doc.frames.find((x) => x.id === frame);
    return { frame: f?.name ?? '', layer: f?.children.find((n) => n.id === layer)?.name ?? '' };
  };
  const status = !find ? '' : count === 0 ? 'No matches.' : `${count} ${count === 1 ? 'match' : 'matches'} in ${layers} ${layers === 1 ? 'layer' : 'layers'}`;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Find and replace" className="design-find-dialog"
      description="Text in every layer of this design, on every page, and in copies of components."
      actions={<><Button onClick={onClose}>Close</Button><Button kind="primary" disabled={count === 0} onClick={() => onReplace(find, replace, matchCase)}>Replace all</Button></>}>
      <form className="design-find-form" aria-label="Find and replace" onSubmit={(e) => { e.preventDefault(); if (count) onReplace(find, replace, matchCase); }}>
        <TextField label="Find" value={find} onChange={setFind} spellCheck={false} autoFocus />
        <TextField label="Replace with" value={replace} onChange={setReplace} spellCheck={false} />
        <Checkbox label="Match case" checked={matchCase} onChange={setMatchCase} />
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
      <p className="design-find-status" role="status">{status}</p>
      {found.length > 0 && (
        <ul className="design-find-list" aria-label="Found in">
          {found.map((f) => {
            const n = nameOf(f.frame, f.layer);
            return (
              <li key={`${f.layer}/${f.override ?? ''}`}>
                <button type="button" className="design-find-row" onClick={() => onShow(f.frame, f.layer)}>
                  <span>{n.layer}</span><span className="design-find-where">{n.frame}{f.count > 1 ? ` · ${f.count}` : ''}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
