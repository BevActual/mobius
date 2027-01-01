import { useEffect, useMemo, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { lineDiff } from './code-view';
import { dayOf } from '../../review/review-view';
import { timeLabel } from '../../common/time/dates';
import type { CodeState } from './useCode';

/**
 * Local history: the open file's saved versions, kept on this computer, newest first. Picking one shows what differs
 * from the file now; Restore puts that version in the editor, to save or not.
 */
export function LocalHistoryPanel({ code }: { code: CodeState }) {
  const project = code.project ?? '';
  const path = code.open?.path ?? '';
  const [versions, setVersions] = useState<{ when: number; size: number }[] | null>(null);
  const [picked, setPicked] = useState<{ when: number; text: string } | null>(null);
  useEffect(() => {
    setPicked(null);
    setVersions(null);
    const api = window.mobius.code;
    if (!project || !path || !api?.localHistory) return undefined;
    let gone = false;
    void api.localHistory(project, path).then((got) => { if (!gone) setVersions(got && !isNotesFailure(got) ? got.versions : []); });
    return () => { gone = true; };
  }, [project, path, code.open?.modified]);
  const pick = async (when: number) => {
    if (picked?.when === when) { setPicked(null); return; }
    const got = await window.mobius.code?.localVersion?.(project, path, when).catch(() => null);
    if (got && !isNotesFailure(got)) setPicked({ when, text: got.text });
  };
  const rows = useMemo(() => (picked ? lineDiff(picked.text, code.draft).filter((r) => r.kind !== 'same') : []), [picked, code.draft]);
  const label = (when: number) => (dayOf(when) === 'Today' ? timeLabel(when) : `${dayOf(when)}, ${timeLabel(when)}`);

  if (!path) return <p className="code-cp-empty muted">Open a file to see its saved versions.</p>;
  if (versions === null) return null;
  if (versions.length === 0) return <p className="code-cp-empty muted">No saved versions of {path.split('/').pop()} yet. Each save keeps one here for 30 days.</p>;
  return (
    <div className="code-cp code-panel">
      <ol className="code-cp-list" aria-label="Saved versions">
        {versions.map((v, i) => (
          <li key={v.when} className="code-cp-row" aria-label={`Saved ${label(v.when)}`}>
            <div className="code-cp-head">
              <button type="button" className="code-lh-pick" aria-expanded={picked?.when === v.when} onClick={() => void pick(v.when)}>{label(v.when)}{i === 0 ? ' · latest save' : ''}</button>
              <span className="code-cp-when">{v.size < 1024 ? `${v.size} B` : `${Math.round(v.size / 1024)} KB`}</span>
            </div>
            {picked?.when === v.when && (
              <>
                {rows.length === 0
                  ? <p className="code-cp-empty muted">The same as the file now.</p>
                  : (
                    <pre className="code-lh-diff" aria-label="Differences from now">
                      {rows.slice(0, 200).map((r, k) => <div key={k} className="code-line" data-kind={r.kind === 'del' ? 'add' : 'del'}><span className="code-sign">{r.kind === 'del' ? '+' : '−'}</span><span>{r.text || ' '}</span></div>)}
                    </pre>
                  )}
                <div className="code-cp-meta">
                  <span className="muted">+ was in this version, − is in the file now</span>
                  <span className="code-cp-gap" />
                  <button type="button" className="btn quiet" disabled={rows.length === 0} onClick={() => { code.setDraft(picked.text); setPicked(null); }}>Restore</button>
                </div>
              </>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
