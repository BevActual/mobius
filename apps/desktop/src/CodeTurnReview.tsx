import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { ReviewActions } from './ReviewBar';
import { KEPT_EVENT, fileKept, keepTurn, keptTurns, turnId } from './ReviewStrip';
import { highlight, langOf, lineDiff, type DiffRow } from './code-view';
import { foldRows, lineCounts, turnCodeFiles } from './code-turn-review';
import type { CodeState } from './useCode';

/** The files of the open project that Mobius's last turn changed and that are not kept yet, with the turn they are from. */
export interface TurnFiles { id: string | null; paths: string[] }

export function useTurnFiles(code: CodeState, review: { conversation: string; settled?: boolean } | null | undefined): TurnFiles & { reload: () => void } {
  const [got, setGot] = useState<TurnFiles>({ id: null, paths: [] });
  const project = code.project;
  const conversation = review?.conversation;
  const reload = useCallback(() => {
    let live = true;
    void (async () => {
      if (!conversation || !project || !window.mobius.changes) { setGot({ id: null, paths: [] }); return; }
      const last = await window.mobius.changes.lastTurn(conversation).catch(() => null);
      if (!live) return;
      const id = last && 'files' in last ? turnId(conversation, last.checkpoint) : null;
      if (!last || !('files' in last) || !id || keptTurns('code').includes(id) || keptTurns().includes(id)) { setGot({ id: null, paths: [] }); return; }
      setGot({ id, paths: turnCodeFiles(last.files, project, (f) => fileKept(id, f)) });
    })();
    return () => { live = false; };
  }, [conversation, project]);
  useEffect(() => reload(), [reload, review?.settled, code.entries.length, code.open?.modified]);
  useEffect(() => {
    const again = () => { reload(); };
    window.addEventListener(KEPT_EVENT, again);
    const off = window.mobius.code?.onChanged?.(again);
    return () => { window.removeEventListener(KEPT_EVENT, again); off?.(); };
  }, [reload]);
  return { ...got, reload };
}

interface Loaded { path: string; before: string | null; now: string | null; rows: DiffRow[] }

/**
 * Review Mobius's changes: every file of this project its last turn changed, one under another, each change shown with
 * the lines around it. A file can be opened or put back on its own; Keep and Discard at the top answer for all of them.
 */
export function TurnReview({ code, conversation, files, onOpen, onClose }: { code: CodeState; conversation: string; files: TurnFiles & { reload: () => void }; onOpen: (path: string) => void; onClose: () => void }) {
  const project = code.project ?? '';
  const [loaded, setLoaded] = useState<Loaded[] | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const key = files.paths.join('\n');
  useEffect(() => {
    let live = true;
    void (async () => {
      const out: Loaded[] = [];
      for (const path of files.paths) {
        const was = await window.mobius.changes.before(conversation, `code/${project}/${path}`).catch(() => null);
        const now = await window.mobius.code?.read(project, path).catch(() => null);
        const before = was && was.ok ? was.text : null;
        const text = now && !isNotesFailure(now) ? now.text : null;
        out.push({ path, before, now: text, rows: lineDiff(before ?? '', text ?? '') });
      }
      if (live) setLoaded(out);
    })();
    return () => { live = false; };
  }, [key, conversation, project, code.open?.modified]); // eslint-disable-line react-hooks/exhaustive-deps
  const totals = useMemo(() => (loaded ?? []).reduce((t, f) => { const c = lineCounts(f.rows); return { added: t.added + c.added, removed: t.removed + c.removed }; }, { added: 0, removed: 0 }), [loaded]);
  const full = (path: string) => `code/${project}/${path}`;
  const discardOne = async (path: string) => {
    await window.mobius.changes.undoFile(conversation, full(path)).catch(() => null);
    await code.reload();
    files.reload();
  };
  const discardAll = async () => {
    const paths = files.paths.map(full);
    const changes = window.mobius.changes;
    if (changes.undoFiles) await changes.undoFiles(conversation, paths).catch(() => null);
    else for (const p of paths) await changes.undoFile(conversation, p).catch(() => null);
    await code.reload();
    files.reload();
    onClose();
  };
  const keepAll = () => { if (files.id) keepTurn(files.id, 'code'); onClose(); };
  const toggle = (path: string) => setFolded((s) => { const n = new Set(s); if (n.has(path)) n.delete(path); else n.add(path); return n; });

  return (
    <div className="code-turn" role="region" aria-label="Mobius's changes" tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}>
      <header className="code-turn-head">
        <div className="code-turn-title">
          <strong>Mobius's changes</strong>
          <span className="muted">{files.paths.length === 1 ? 'One file' : `${files.paths.length} files`}{loaded ? <> · <span className="code-turn-add">+{totals.added}</span> <span className="code-turn-del">−{totals.removed}</span></> : null}</span>
        </div>
        <ReviewActions onKeep={keepAll} onDiscard={discardAll} keepText="Keep all" discardText="Discard all" keepTitle="Keep every change in these files" discardTitle="Put every one of these files back as it was before the turn" />
        <button type="button" className="btn quiet" title="Back to the editor (Esc)" onClick={onClose}>Close</button>
      </header>
      {loaded === null && <p className="note-empty">Reading the changes…</p>}
      {loaded?.map((f) => {
        const c = lineCounts(f.rows);
        const lang = langOf(f.path);
        const shut = folded.has(f.path);
        const state = f.before === null ? 'New file' : f.now === null ? 'Removed' : null;
        return (
          <section key={f.path} className="code-turn-file" aria-label={f.path}>
            <div className="code-turn-file-head">
              <button type="button" className="code-turn-fold" aria-expanded={!shut} title={shut ? 'Show the changes' : 'Hide the changes'} onClick={() => toggle(f.path)}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d={shut ? 'm8 5 5 5-5 5' : 'm5 8 5 5 5-5'} /></svg>
                <span className="code-turn-path">{f.path}</span>
              </button>
              {state && <span className="code-turn-state">{state}</span>}
              <span className="code-turn-count"><span className="code-turn-add">+{c.added}</span> <span className="code-turn-del">−{c.removed}</span></span>
              <span className="code-cp-gap" />
              {f.now !== null && <button type="button" className="btn quiet" onClick={() => onOpen(f.path)}>Open</button>}
              <button type="button" className="btn quiet" title="Put this file back as it was before the turn" onClick={() => void discardOne(f.path)}>Discard</button>
            </div>
            {!shut && (
              <div className="code-lines code-turn-diff">
                {foldRows(f.rows, 3).slice(0, 2000).map((item, i) => (
                  'hidden' in item
                    ? <div key={i} className="code-turn-gap">{item.hidden === 1 ? '1 line the same' : `${item.hidden} lines the same`}</div>
                    : (
                      <Fragment key={i}>
                        <div className="code-line" data-kind={item.row.kind === 'same' ? undefined : item.row.kind}>
                          <span className="code-n" aria-hidden="true">{item.row.n ?? ''}</span>
                          <span className="code-sign" aria-hidden="true">{item.row.kind === 'del' ? '−' : item.row.kind === 'add' ? '+' : ''}</span>
                          <span className="code-text">{highlight(item.row.text, lang).map((t, k) => <span key={k} className={`tok-${t.k}`}>{t.t}</span>)}{item.row.text === '' ? '\u200b' : null}</span>
                        </div>
                      </Fragment>
                    )
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
