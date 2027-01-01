import { useEffect, useRef, useState } from 'react';
import { isNotesFailure, type RepeatPlan } from '@mobius/shared';
import { Button, Dialog } from '../../ui';
import { rowsOf, triedSay } from './doc-repeat';
import './doc-repeat.css';

const tick = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10.500l3.5 3.500 7.5-8" /></svg>;

/** Share so others can repeat it (docs/guide/a-folder-others-can-repeat.md): what the folder holds, trying it, and saving it. */
export function DocRepeat({ path, onSave, onClose }: { path: string; /** `tried`: what came of trying it, when all was the same. */ onSave: (tried: string | null) => void; onClose: () => void }) {
  const [plan, setPlan] = useState<RepeatPlan | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tried, setTried] = useState<ReturnType<typeof triedSay> | 'running' | null>(null);
  const live = useRef(true), running = useRef(false);
  const api = window.mobius.follow!;
  useEffect(() => {
    live.current = true;
    void api.repeatPlan!(path).then((p) => { if (live.current) { if (isNotesFailure(p)) setProblem(p.message); else setPlan(p); } }).catch(() => { if (live.current) setProblem('This document could not be read.'); });
    // Closed while it runs: the run ends with it.
    return () => { live.current = false; if (running.current) void api.repeatStop!(); };
  }, [api, path]);
  const run = async () => {
    setTried('running');
    running.current = true;
    const got = await api.repeatTry!(path).catch(() => null);
    running.current = false;
    if (live.current) setTried(got && !isNotesFailure(got) ? triedSay(got) : triedSay({ ok: true, message: got?.message ?? '' }));
  };
  const nothing = plan && !plan.notebooks.length && !plan.sheets.length;
  const runs = plan !== null && plan.notebooks.length > 0, good = tried !== null && tried !== 'running' && tried.good;
  const save = () => onSave(good ? `Before it was shared, the notebooks were ${tried.says.replace(/^Run/, 'run')}.` : null);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Share so others can repeat it" description="One folder that opens without Mobius" className="doc-repeat"
      actions={<>
        <Button onClick={onClose}>Cancel</Button>
        {runs && !good && <Button kind="primary" disabled={tried === 'running'} onClick={() => void run()}>{tried === null ? 'Try it first' : 'Try again'}</Button>}
        <Button {...(runs && !good ? {} : { kind: 'primary' as const })} disabled={!plan || Boolean(nothing) || tried === 'running'} onClick={save}>Save the folder</Button>
      </>}>
      {problem ? <p className="doc-repeat-note" role="alert">{problem}</p> : !plan ? <p className="doc-repeat-note" role="status">Looking at what this document stands on…</p>
        : nothing ? <p className="doc-repeat-note">Nothing in this document comes from a sheet or a notebook yet. Copy a number or a figure from one and paste it here, and what it stands on goes along.</p>
          : <>
            <dl className="doc-repeat-rows">{rowsOf(plan).map((r) => <div key={r.name}><dt>{r.name}</dt><dd>{r.says}</dd></div>)}</dl>
            {plan.notes.length > 0 && <ul className="doc-repeat-notes" aria-label="Worth knowing">{plan.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            {runs && <div className="doc-repeat-tried" role="status" data-good={good || undefined}>
              {good && tick}
              {tried === null ? <p>Try it first: everything runs from the start in an empty folder, and what comes out is held against this document.</p>
                : tried === 'running' ? <><p>Running from the start in an empty folder…</p><button type="button" className="doc-repeat-stop" onClick={() => void api.repeatStop!()}>Stop</button></>
                  : <div><p>{tried.says}</p>{tried.more.map((m) => <p key={m} className="doc-repeat-more">{m}</p>)}</div>}
            </div>}
          </>}
    </Dialog>
  );
}
