import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { CodePart } from '@mobius/shared';
import { ChangeBar, ReviewActions, WhyThis, useTurnSaid } from '../../review/ReviewBar';
import { useNoSide } from '../../ui';
import { IS_MAC } from './code-edit';
import { changeSaid, firstSaid } from './code-foot';
import { groupParts } from './code-parts';
import { applyGroups, changeGroups, highlight, lineDiff, sideBySide, type DiffRow, type Lang } from './code-view';

/** What changed in the open file, drawn line by line: beside the last commit (Compare), and what Mobius did, to answer (Suggestion). */

/** The open file's changes one by one, as git has them. */
export type FileParts = { unstaged: CodePart[]; staged: CodePart[] };

/**
 * Compare: the file as the last commit has it on the left and as it is now on the right, side by side, each change with
 * Put back (that change only, the rest stays). Put back saves the file.
 */
export function Compare({ before, after, lang, parts, onStage, onPutBack, onEdit }: { before: string; after: string; lang: Lang; /** The file's changes as git has them, when some can be staged alone. */ parts?: FileParts | null; onStage: (ids: string[], on: boolean) => void; onPutBack: (text: string) => void; onEdit: () => void }) {
  const rows = useMemo(() => lineDiff(before, after), [before, after]);
  const side = useMemo(() => sideBySide(rows), [rows]);
  const groups = changeGroups(rows), desk = useNoSide();
  const staging = useMemo(() => (parts ? groupParts(rows, parts.unstaged, parts.staged) : null), [rows, parts]);
  const putBack = (g: number) => onPutBack(applyGroups(rows, new Set(groups.map((_, i) => i).filter((i) => i !== g)), after.endsWith('\n')));
  return (
    <div className="code-compare" role="region" aria-label="Compare with the last commit" tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onEdit(); } }}>
      <div className="code-compare-head"><span aria-hidden="true">Last commit</span><span aria-hidden="true">Now</span>{desk && <button type="button" className="btn" title="Back to the file (Esc)" onClick={onEdit}>Done</button>}</div>
      {groups.length === 0 && <p className="note-empty">No changes since the last commit.</p>}
      {side.map((r, i) => (
        <Fragment key={i}>
          {r.starts !== undefined && (
            <div className="code-compare-change" role="group" aria-label={`Change ${r.starts + 1} of ${groups.length}`}>
              {staging && staging[r.starts]!.unstage.length > 0 && <span className="code-compare-staged">{staging[r.starts]!.stage.length > 0 ? 'Partly staged' : 'Staged'}</span>}
              {staging && staging[r.starts]!.stage.length > 0 && <button type="button" className="review-btn" title="Stage: put only this change in the next commit" onClick={() => onStage(staging[r.starts!]!.stage, true)}>Stage</button>}
              {staging && staging[r.starts]!.unstage.length > 0 && <button type="button" className="review-btn" title="Unstage: leave this change out of the next commit" onClick={() => onStage(staging[r.starts!]!.unstage, false)}>Unstage</button>}
              <button type="button" className="review-btn" title="Put this change back as the last commit has it, and save" onClick={() => putBack(r.starts!)}>Put back</button>
            </div>
          )}
          <div className="code-compare-row" data-changed={r.changed || undefined}>
            <span className="code-n" aria-hidden="true">{r.left?.n ?? ''}</span>
            <span className="code-text" data-kind={r.changed && r.left ? 'del' : undefined}>{r.left ? <Line text={r.left.text} lang={lang} /> : null}</span>
            <span className="code-n" aria-hidden="true">{r.right?.n ?? ''}</span>
            <span className="code-text" data-kind={r.changed && r.right ? 'add' : undefined}>{r.right ? <Line text={r.right.text} lang={lang} /> : null}</span>
          </div>
        </Fragment>
      ))}
    </div>
  );
}

export function Line({ text, lang }: { text: string; lang: Lang }) {
  return <>{highlight(text, lang).map((t, i) => <span key={i} className={`tok-${t.k}`}>{t.t}</span>)}{text === '' ? '​' : null}</>;
}

/** Changes of a file kept one at a time while others in it still wait, by the turn and file they are from. All kept, the file is. */
const keptParts = new Map<string, ReadonlySet<string>>();
export const forgetKeptParts = (conversation: string) => { for (const k of [...keptParts.keys()]) if (k.startsWith(`${conversation}|`)) keptParts.delete(k); };

/**
 * What the agent's last turn changed in the open file, as removed and added lines, each change kept or put back. With the
 * Desk on (`placed`) each change has its own answer under its lines; before that, one bar at the foot answers for all.
 */
export function Suggestion({ rows, lang, file, endsWithNewline, onWrite, onKeepAll, onDiscardAll, conversation, others, onAll, placed = false }: { rows: DiffRow[]; lang: Lang; /** The file in the workspace. */ file: string; endsWithNewline: boolean; onWrite: (text: string) => unknown; onKeepAll: () => void; onDiscardAll: () => unknown; conversation?: string; /** How many files the turn changed, when more than this one: All N files shows them together. */ others?: number; onAll?: () => void; placed?: boolean }) {
  const groups = changeGroups(rows);
  const lastOf = new Map(groups.map(([, e], g) => [e, g]));
  const discardOne = (g: number) => onWrite(applyGroups(rows, new Set(groups.map((_, i) => i).filter((i) => i !== g)), endsWithNewline));
  // One change is known by its lines, which stay the same as others around it are put back.
  const under = `${conversation ?? ''}|${file}`;
  const [kept, setKept] = useState<ReadonlySet<string>>(() => keptParts.get(under) ?? new Set());
  const keys = groups.map(([from, to]) => rows.slice(from, to + 1).map((r) => `${r.kind} ${r.text}`).join('\n')).map((k, g, all) => `${all.slice(0, g).filter((x) => x === k).length}|${k}`);
  const answered = placed ? new Set(groups.flatMap((_, g) => (kept.has(keys[g]!) ? [g] : []))) : new Set<number>();
  const keepOne = (g: number) => {
    const next = new Set([...kept, keys[g]!]);
    if (keys.every((k) => next.has(k))) { keptParts.delete(under); onKeepAll(); return; }
    keptParts.set(under, next);
    setKept(next);
  };
  const undoOne = (g: number) => {
    // The last one waiting put back leaves only kept ones: then the file is kept as it is.
    if (groups.length === 1) return onDiscardAll();
    return Promise.resolve(discardOne(g)).then(() => { if (keys.every((k, i) => i === g || kept.has(k))) { keptParts.delete(under); onKeepAll(); } });
  };
  const said = firstSaid(useTurnSaid(placed ? conversation : null));
  // A long file opens at its first change.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = top.current, first = placed ? box?.querySelector<HTMLElement>('.code-line[data-kind]') : null;
    if (box && first && first.offsetTop - box.offsetTop > box.clientHeight / 2) box.scrollTop = first.offsetTop - box.offsetTop - box.clientHeight / 3;
  }, [placed, file]);
  const inGroup = new Map(groups.flatMap(([from, to], g) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, g] as const)));
  return (
    <div ref={top} className="code-lines code-diff" role="region" aria-label="Suggested change" data-placed={placed || undefined}>
      {rows.map((r, i) => {
        const g = lastOf.get(i), done = answered.has(inGroup.get(i) ?? -1);
        const bar = placed && g !== undefined && !done;
        return (
          <Fragment key={i}>
            {!(done && r.kind === 'del') && <div className="code-line" data-kind={r.kind === 'same' || done ? undefined : r.kind}>
              <span className="code-n" aria-hidden="true">{r.n ?? ''}</span>
              <span className="code-sign" aria-hidden="true">{done ? '' : r.kind === 'del' ? '−' : r.kind === 'add' ? '+' : ''}</span>
              <span className="code-text">{r.kind === 'del' ? <s><Line text={r.text} lang={lang} /></s> : <Line text={r.text} lang={lang} />}</span>
            </div>}
            {bar && (
              <ChangeBar floating who={(groups.length === 1 && said) || changeSaid(rows.slice(groups[g]![0], groups[g]![1] + 1).filter((x) => x.kind === 'add').length, rows.slice(groups[g]![0], groups[g]![1] + 1).filter((x) => x.kind === 'del').length)}
                {...(conversation ? { why: <WhyThis conversation={conversation} file={file} /> } : {})} discardText="Undo" discardTitle="Put these lines back as they were" keepTitle="Keep these lines" onKeep={() => keepOne(g)} onDiscard={() => undoOne(g)} />
            )}
            {!placed && g !== undefined && (
              <div className="code-diff-actions" role="group" aria-label={`Change ${g + 1}`}>
                {groups.length > 1 && <button type="button" className="review-btn" onClick={() => discardOne(g)}>Discard this</button>}
              </div>
            )}
          </Fragment>
        );
      })}
      {!placed && <div className="code-diff-bar" role="group" aria-label="Mobius's change">
        <span>{groups.length === 1 ? 'One change from Mobius' : `${groups.length} changes from Mobius`}{conversation && <WhyThis conversation={conversation} />}</span>
        {onAll && others && <button type="button" className="btn quiet" title="Every file Mobius changed in this turn, one under another" onClick={onAll}>All {others} files</button>}
        <ReviewActions onKeep={onKeepAll} onDiscard={onDiscardAll} discardTitle={`Discard (${IS_MAC ? '⌘⌫' : 'Ctrl+Backspace'})`} keepTitle={`Keep (${IS_MAC ? '⌘⏎' : 'Ctrl+Enter'})`} />
      </div>}
    </div>
  );
}
