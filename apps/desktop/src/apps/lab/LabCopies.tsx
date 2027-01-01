import { useCallback, useEffect, useState } from 'react';
import type { LabCopy, LocalModel, ModelsEvent } from '@mobius/shared';
import { Button } from '../../ui';
import { gb } from './test-format';

interface Coming { bits: number; done: number; making: boolean }

/**
 * Smaller copies of a model, under it in the list: what each would take, and one press for each. Nothing is fetched or made
 * until its own button is pressed.
 */
export function SmallerCopies({ model, name, onNew }: { model: LocalModel; name: string; onNew: () => void }) {
  const [open, setOpen] = useState(false), [copies, setCopies] = useState<LabCopy[] | null>(null), [coming, setComing] = useState<Coming | null>(null), [problem, setProblem] = useState<string | null>(null);
  const list = useCallback(async () => {
    const r = await window.mobius.lab?.copies(model.id);
    if (r?.ok) setCopies(r.copies); else if (r) setProblem(r.message);
  }, [model.id]);
  const look = useCallback(async () => {
    const at = await window.mobius.lab?.copying();
    setComing((was) => {
      if (at && 'id' in at) return at.id === model.id ? { bits: at.bits, done: at.done, making: true } : was;
      if (was?.making) { onNew(); void list(); if (at) setProblem(at.message); return null; }
      return was;
    });
  }, [model.id, list, onNew]);
  useEffect(() => { void look(); return window.mobius.lab?.onTest(() => void look()); }, [look]);
  useEffect(() => window.mobius.models.onEvent((e: ModelsEvent) => { if (e.kind === 'progress') setComing((was) => (was && !was.making ? { ...was, done: e.total > 0 ? e.done / e.total : 0 } : was)); }), []);

  const get = async (copy: LabCopy) => {
    setProblem(null);
    setComing({ bits: copy.bits, done: 0, making: !copy.file });
    if (!copy.file) { const r = await window.mobius.lab?.makeCopy(model.id, copy.bits); if (r && !r.ok) { setComing(null); setProblem(r.message); } return; }
    const r = await window.mobius.models.download(model.repo ?? '', copy.file);
    setComing(null);
    if (!r.ok && r.error) setProblem(r.error);
    onNew(); void list();
  };
  const stop = () => void (coming?.making ? window.mobius.lab?.stopCopy() : window.mobius.models.cancelDownload());

  if (coming) return <div className="lab-coming"><p role="status">{coming.making ? 'Making' : 'Getting'} the {coming.bits}-bit copy</p><progress aria-label={`The ${coming.bits}-bit copy`} max={1} value={coming.done} /><Button onClick={stop}>Stop</Button></div>;
  return (
    <div className="lab-copies">
      {!open ? <button type="button" className="lab-link" aria-label={`Add a smaller copy of ${name}`} onClick={() => { setOpen(true); void list(); }}>Add a smaller copy</button>
        : copies?.length ? <ul aria-label={`Smaller copies of ${name}`}>{copies.map((c) => <li key={c.bits}><span>{c.bits}-bit copy</span><span>{c.file ? '' : 'about '}{gb(c.size)}</span><Button aria-label={`${c.file ? 'Get' : 'Make'} the ${c.bits}-bit copy`} onClick={() => void get(c)}>{c.file ? 'Get' : 'Make'}</Button></li>)}</ul>
          : !problem && <p role="status">{copies ? 'There are no smaller copies of this one.' : 'Looking for smaller copies…'}</p>}
      {open && !!copies?.length && <p>{copies[0]!.file ? 'From Hugging Face, from the same people as the one here.' : 'Made here from the full model, which stays as it came.'}</p>}
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
