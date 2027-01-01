import { useCallback, useEffect, useMemo, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { goBackPlan, projectTurns, type ProjectTurn } from './code-checkpoints';
import { dayOf, gatherTurns, type ReviewTurn } from '../../review/review-view';
import { timeLabel } from '../../common/time/dates';
import { UndoToast } from '../../ui';
import type { CodeState } from './useCode';

/** How many conversations, newest first, are looked through. */
const CONVERSATIONS = 40;

/**
 * Checkpoints: every turn of Mobius's that changed this project's files, from any conversation, newest first, with
 * the files it changed. "Go back to before this" puts every file that turn or a later one changed back as it was
 * before, in one step that can be undone, so a run of changes across many files comes out together.
 */
export function CheckpointsPanel({ code, version }: { code: CodeState; /** Changes when the project's files may have, so the list is read again. */ version: string }) {
  const project = code.project ?? '';
  const [all, setAll] = useState<ReviewTurn[] | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ text: string; undo: { path: string; text: string | null }[] } | null>(null);
  const load = useCallback(async () => {
    const changes = window.mobius.changes;
    const list = await window.mobius.agent?.conversations?.().catch(() => []) ?? [];
    if (!changes?.turns) { setAll([]); return; }
    const recent = [...list].sort((a, b) => b.updated_ms - a.updated_ms).slice(0, CONVERSATIONS);
    const got = await Promise.all(recent.map(async (c) => [c.id, await changes.turns(c.id).catch(() => null)] as const));
    setAll(gatherTurns(recent, new Map(got.map(([id, r]) => [id, r && r.ok ? r.turns : []]))));
  }, []);
  useEffect(() => { void load(); }, [load, version, project]);
  const turns = useMemo(() => projectTurns(all ?? [], project), [all, project]);

  /** Writes each file as given (null removes it) and returns what each was before, for Undo. */
  const put = async (files: { path: string; text: string | null }[]) => {
    const api = window.mobius.code;
    const was: { path: string; text: string | null }[] = [];
    if (!api) return was;
    for (const f of files) {
      const now = await api.read(project, f.path).catch(() => null);
      if (now && !isNotesFailure(now) && now.text === null) continue; // Not text: left as it is.
      was.push({ path: f.path, text: now && !isNotesFailure(now) ? now.text : null });
      if (f.text === null) await api.removeFile(project, f.path).catch(() => null);
      else await api.save(project, f.path, f.text, null).catch(() => null);
    }
    await code.reload();
    return was;
  };

  const goBack = async (t: ProjectTurn) => {
    const changes = window.mobius.changes;
    if (!changes) return;
    setBusy(true);
    setAsking(null);
    const plan = goBackPlan(turns, t);
    const files: { path: string; text: string | null }[] = [];
    for (const p of plan) {
      const before = await changes.turnBefore(p.conversation, p.start, `code/${project}/${p.path}`).catch(() => null);
      if (before && before.ok) files.push({ path: p.path, text: before.text });
    }
    const undo = await put(files);
    setBusy(false);
    setDone({ text: `Went back to before “${short(t.ask)}”: ${files.length === 1 ? '1 file' : `${files.length} files`}`, undo });
  };

  if (!project) return null;
  if (all === null) return <p className="code-cp-empty muted">Reading Mobius’s changes…</p>;
  return (
    <div className="code-cp code-panel">
      {turns.length === 0 && <p className="code-cp-empty muted">Mobius has not changed this project yet. Each time it does, a checkpoint shows here to go back to.</p>}
      <ol className="code-cp-list" aria-label="Checkpoints">
        {turns.map((t, i) => {
          const key = `${t.conversation}:${t.start}`;
          const later = turns.slice(0, i).length;
          const count = goBackPlan(turns, t).length;
          return (
            <li key={key} className="code-cp-row" aria-label={short(t.ask)}>
              <div className="code-cp-head">
                <span className="code-cp-ask" title={t.ask}>{short(t.ask)}</span>
                <span className="code-cp-when">{dayOf(t.when) === 'Today' ? timeLabel(t.when) : `${dayOf(t.when)}, ${timeLabel(t.when)}`}</span>
              </div>
              <div className="code-cp-meta">
                <button type="button" className="code-cp-files" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>{t.paths.length === 1 ? '1 file' : `${t.paths.length} files`}</button>
                <span className="muted">{t.title}</span>
                <span className="code-cp-gap" />
                <button type="button" className="btn quiet" disabled={busy} onClick={() => setAsking(key)}>Go back to before this</button>
              </div>
              {open === key && (
                <ul className="code-cp-paths" aria-label="Files it changed">
                  {t.paths.map((p) => <li key={p}><button type="button" onClick={() => void code.openFile(p)}>{p}</button></li>)}
                </ul>
              )}
              {asking === key && (
                <div className="code-confirm" role="alertdialog" aria-label="Go back to before this?">
                  <p>Put {count === 1 ? '1 file' : `${count} files`} back as {count === 1 ? 'it was' : 'they were'} before this{later > 0 ? `, undoing ${later === 1 ? 'the later checkpoint' : `${later} later checkpoints`} too` : ''}? What changed in {count === 1 ? 'it' : 'them'} since, by Mobius or you, is replaced.</p>
                  <div>
                    <button type="button" className="btn" autoFocus onClick={() => setAsking(null)}>Cancel</button>
                    <button type="button" className="btn primary" onClick={() => void goBack(t)}>Go back</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {done && <UndoToast text={done.text} onUndo={() => { const u = done.undo; setDone(null); void put(u); }} onDismiss={() => setDone(null)} />}
    </div>
  );
}

const short = (ask: string) => {
  const line = ask.trim().split('\n')[0] ?? '';
  return line ? (line.length > 80 ? `${line.slice(0, 79)}…` : line) : 'A change by Mobius';
};
