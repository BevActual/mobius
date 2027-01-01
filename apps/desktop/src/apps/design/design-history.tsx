import { useCallback, useEffect, useMemo, useState } from 'react';
import { isNotesFailure, type NoteVersion } from '@mobius/shared';
import { parseDesign, pagesOf, pageOf, type DesignDoc } from './design-format';
import { frameSvg } from './design-svg';
import { measurer } from './design-export';
import { changesSummary, versionChanges, versionLabel } from './design-versions';
import { byDay, dayOf } from '../../common/pages/NoteHistory';
import { timeLabel } from '../../common/time/dates';

/**
 * A design's version history, over the canvas: the design named as it is now (kept for good), its earlier versions down
 * the side (named ones, autosaves, and the design before Mobius changed it), the chosen one's frames as pictures with
 * what restoring it would change, and Restore. Restoring is an edit like any other, so Undo takes it back.
 */
export function DesignHistory({ path, doc, pictures, flush, onRestore, onClose }: {
  path: string; doc: DesignDoc; pictures: Readonly<Record<string, string>>;
  /** Writes what was just done, so a name given now is given to the design as it shows. */
  flush: () => Promise<boolean>;
  onRestore: (content: string) => void; onClose: () => void;
}) {
  const api = window.mobius.designs;
  const [versions, setVersions] = useState<NoteVersion[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [chosen, setChosen] = useState(0);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ whenMs: number; text: string } | null>(null);
  const read = useCallback(async () => {
    if (!api?.versions) { setVersions([]); return; }
    const v = await api.versions(path).catch(() => null);
    if (Array.isArray(v)) { setVersions(v); setProblem(null); } else { setVersions([]); setProblem(v?.message ?? 'The earlier versions could not be read.'); }
  }, [api, path]);
  useEffect(() => { setVersions(null); setChosen(0); void read(); }, [read]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const nameNow = async () => {
    const text = name.trim();
    if (!text || !api?.nameVersion) return;
    await flush();
    const r = await api.nameVersion(path, text).catch(() => ({ ok: false as const, message: 'The version could not be named.' }));
    if (isNotesFailure(r)) { setProblem(r.message); return; }
    setName('');
    setChosen(0);
    await read();
  };
  const rename = async (whenMs: number, text: string) => {
    setRenaming(null);
    if (!api?.nameVersion) return;
    const r = await api.nameVersion(path, text.trim(), whenMs).catch(() => ({ ok: false as const, message: 'The version could not be named.' }));
    if (isNotesFailure(r)) setProblem(r.message);
    await read();
  };

  const shown = versions?.[chosen] ?? null;
  const then = useMemo(() => { if (!shown) return null; const r = parseDesign(shown.content); return 'doc' in r ? r.doc : null; }, [shown]);
  // Its frames on its first page, as pictures (at most six, so a big design opens quickly).
  const shots = useMemo(() => {
    if (!then) return [];
    const measure = measurer();
    const first = pagesOf(then)[0]?.id;
    return then.frames.filter((f) => pageOf(then, f) === first && !f.component).slice(0, 6).map((f) => ({
      id: f.id, name: f.name, w: f.w, h: f.h,
      src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(frameSvg(then, f, pictures, measure))}`,
    }));
  }, [then, pictures]);
  const summary = useMemo(() => (then ? changesSummary(versionChanges(doc, then)) : ''), [doc, then]);
  const now = Date.now();
  const move = (list: HTMLElement, by: number) => {
    const next = Math.min(Math.max(0, chosen + by), (versions?.length ?? 1) - 1);
    setChosen(next);
    list.querySelector<HTMLElement>(`[data-i="${next}"]`)?.focus();
  };

  return (
    <section className="design-history" role="dialog" aria-label="Version history">
      <header className="design-history-head">
        <h2>Version history</h2>
        <form className="design-history-name" onSubmit={(e) => { e.preventDefault(); void nameNow(); }}>
          <input className="field" value={name} maxLength={120} placeholder="Name this version…" aria-label="Version name" onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn" disabled={!name.trim()}>Save version</button>
        </form>
        <span className="spacer" />
        {shown && then && <button type="button" className="btn primary" onClick={() => onRestore(shown.content)}>Restore this version</button>}
        <button type="button" className="btn" onClick={onClose}>Done</button>
      </header>
      {problem && <p className="design-history-problem" role="status">{problem}</p>}
      {versions !== null && versions.length === 0 ? (
        <div className="design-history-empty">
          <p>No earlier versions yet.</p>
          <p className="design-history-hint">A version is kept every few minutes as you work, and before Mobius changes the design. Name one to keep it for good.</p>
        </div>
      ) : (
        <div className="design-history-body">
          <nav className="design-history-list" aria-label="Versions" onKeyDown={(e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); move(e.currentTarget, e.key === 'ArrowDown' ? 1 : -1); } }}>
            {byDay(versions ?? [], now).map((group) => (
              <div key={group.day} role="group" aria-label={group.day}>
                <h3>{group.day}</h3>
                {group.versions.map((v) => {
                  const i = versions!.indexOf(v);
                  if (renaming?.whenMs === v.whenMs) {
                    return (
                      <input key={`${v.whenMs}-${v.source}`} className="field design-history-rename" autoFocus value={renaming.text} maxLength={120} aria-label="Version name"
                        onChange={(e) => setRenaming({ whenMs: v.whenMs, text: e.target.value })}
                        onBlur={() => void rename(v.whenMs, renaming.text)}
                        onKeyDown={(e) => { if (e.key === 'Enter') void rename(v.whenMs, renaming.text); if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null); } }} />
                    );
                  }
                  return (
                    <button key={`${v.whenMs}-${v.source}`} type="button" className="design-history-row" data-named={v.name ? 'true' : undefined} aria-current={i === chosen ? 'true' : undefined} data-i={i}
                      title={v.source === 'kept' ? 'Double-click to name it' : undefined}
                      onClick={() => setChosen(i)} onDoubleClick={() => { if (v.source === 'kept') setRenaming({ whenMs: v.whenMs, text: v.name ?? '' }); }}>
                      <span className="design-history-label">{versionLabel(v)}</span>
                      <span className="design-history-time">{timeLabel(v.whenMs)}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
          {shown && (
            <div className="design-history-view">
              <div className="design-history-bar">
                <span>{`${versionLabel(shown)} · ${dayOf(shown.whenMs, now)}, ${timeLabel(shown.whenMs)}`}</span>
                <span className="design-history-counts">{then ? summary : 'This version could not be read.'}</span>
                <span className="spacer" />
                {shown.source === 'kept' && <button type="button" className="btn" onClick={() => setRenaming({ whenMs: shown.whenMs, text: shown.name ?? '' })}>{shown.name ? 'Rename' : 'Name it'}</button>}
              </div>
              <div className="design-history-shots" aria-label="That version">
                {shots.map((s) => (
                  <figure key={s.id} className="design-history-shot">
                    <img src={s.src} alt={s.name} style={{ aspectRatio: `${s.w} / ${s.h}` }} />
                    <figcaption>{s.name}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
