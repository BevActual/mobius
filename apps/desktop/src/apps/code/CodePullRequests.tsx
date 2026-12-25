import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { isNotesFailure, type CodePull, type CodePullSummary } from '@mobius/shared';
import { parsePatch, type PatchFile } from './code-pr';
import { RichText } from '../../mobius/RichText';
import type { CodeState } from './useCode';

type LineComment = CodePull['lineComments'][number];

const ago = (iso: string) => {
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.round(ms / 60_000);
  if (!Number.isFinite(m)) return '';
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
const decision = (d: string) => ({ APPROVED: 'Approved', CHANGES_REQUESTED: 'Changes asked for', REVIEW_REQUIRED: 'Review needed' } as Record<string, string>)[d] ?? '';

/**
 * Pull requests: the project's open pull requests on GitHub, through the person's own GitHub CLI. One opens to its
 * description, conversation and reviews, and its changes file by file with the comments on their lines; a comment or
 * a reply is written as the person, and Check out switches the project to its branch.
 */
export function PullRequestsPanel({ code }: { code: CodeState }) {
  const project = code.project ?? '';
  const api = window.mobius.code;
  const [list, setList] = useState<CodePullSummary[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(async () => {
    if (!api?.prList || !project) return;
    setProblem(null);
    const got = await api.prList(project).catch(() => null);
    if (!got || isNotesFailure(got)) { setList([]); setProblem(got?.message ?? 'GitHub could not be reached.'); return; }
    setList(got.prs);
  }, [api, project]);
  useEffect(() => { setOpen(null); setList(null); void load(); }, [load]);
  if (open !== null) return <PullView code={code} n={open} onBack={() => { setOpen(null); void load(); }} />;
  return (
    <div className="code-pr code-panel">
      <div className="code-pr-bar">
        <span className="muted">{list === null ? 'Reading…' : `${list.length} open`}</span>
        <span className="code-cp-gap" />
        <button type="button" className="btn quiet" onClick={() => void load()}>Refresh</button>
      </div>
      {problem && <p className="code-cp-empty muted" role="status">{problem}</p>}
      {list && list.length === 0 && !problem && <p className="code-cp-empty muted">No open pull requests.</p>}
      {list && list.length > 0 && (
        <ul className="code-pr-list" aria-label="Pull requests">
          {list.map((p) => (
            <li key={p.number}>
              <button type="button" className="code-pr-row" onClick={() => setOpen(p.number)}>
                <span className="code-pr-title"><span className="muted">#{p.number}</span> {p.title}{p.isDraft ? <span className="code-pr-tag">Draft</span> : null}</span>
                <span className="code-pr-meta muted">{p.author.login} · {p.headRefName} · {ago(p.updatedAt)}{decision(p.reviewDecision) ? ` · ${decision(p.reviewDecision)}` : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PullView({ code, n, onBack }: { code: CodeState; n: number; onBack: () => void }) {
  const project = code.project ?? '';
  const api = window.mobius.code;
  const [pr, setPr] = useState<CodePull | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [writing, setWriting] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const got = await api?.prView?.(project, n).catch(() => null);
    if (!got || isNotesFailure(got)) { setProblem(got?.message ?? 'GitHub could not be reached.'); return; }
    setPr(got);
  }, [api, project, n]);
  useEffect(() => { void load(); }, [load]);
  const files = useMemo(() => (pr ? parsePatch(pr.patch) : []), [pr]);
  const send = async (body: string, replyTo?: number) => {
    if (!api?.prComment) return false;
    setBusy(true);
    const got = await api.prComment(project, n, body, replyTo).catch(() => null);
    setBusy(false);
    if (!got || isNotesFailure(got)) { setNote(got?.message ?? 'GitHub would not take the comment.'); return false; }
    await load();
    return true;
  };
  const checkout = async () => {
    if (!api?.prCheckout) return;
    setBusy(true);
    const got = await api.prCheckout(project, n).catch(() => null);
    setBusy(false);
    if (!got || isNotesFailure(got)) { setNote(got?.message ?? 'Git would not switch branches.'); return; }
    setNote(`Switched to ${pr?.headRefName ?? 'its branch'}.`);
    await code.reload();
  };
  return (
    <div className="code-pr code-panel" aria-label={`Pull request ${n}`} role="region">
      <div className="code-pr-bar">
        <button type="button" className="btn quiet" onClick={onBack}>← Pull requests</button>
        <span className="code-cp-gap" />
        {pr && <button type="button" className="btn quiet" disabled={busy} title={`Switch this project to ${pr.headRefName}`} onClick={() => void checkout()}>Check out</button>}
        {pr && <a className="btn quiet" href={pr.url} target="_blank" rel="noreferrer">On GitHub</a>}
      </div>
      {problem && <p className="code-cp-empty muted" role="status">{problem}</p>}
      {note && <p className="code-pr-note" role="status">{note}</p>}
      {pr && (
        <div className="code-pr-body">
          <h3 className="code-pr-head">{pr.title} <span className="muted">#{pr.number}</span></h3>
          <p className="code-pr-meta muted">{pr.author.login} wants to merge {pr.headRefName} into {pr.baseRefName} · <span className="code-pr-add">+{pr.additions}</span> <span className="code-pr-del">−{pr.deletions}</span>{pr.isDraft ? ' · Draft' : ''}</p>
          {pr.body.trim() && <div className="code-pr-desc"><RichText text={pr.body} /></div>}
          <h4 className="code-pr-sub">Changes</h4>
          {files.map((f) => <PatchView key={f.path} file={f} comments={pr.lineComments.filter((c) => c.path === f.path)} onReply={(id, body) => send(body, id)} busy={busy} onOpen={() => void code.openFile(f.path)} />)}
          <h4 className="code-pr-sub">Conversation</h4>
          <ol className="code-pr-talk" aria-label="Conversation">
            {[...pr.comments.map((c) => ({ who: c.author.login, body: c.body, when: c.createdAt, state: '' })), ...pr.reviews.filter((r) => r.body.trim() || r.state !== 'COMMENTED').map((r) => ({ who: r.author.login, body: r.body, when: r.submittedAt, state: r.state }))]
              .sort((a, b) => a.when.localeCompare(b.when))
              .map((c, i) => (
                <li key={i} className="code-pr-comment">
                  <p className="code-pr-meta muted"><b>{c.who}</b>{c.state === 'APPROVED' ? ' approved' : c.state === 'CHANGES_REQUESTED' ? ' asked for changes' : ''} · {ago(c.when)}</p>
                  {c.body.trim() && <div className="code-pr-text"><RichText text={c.body} /></div>}
                </li>
              ))}
          </ol>
          <form className="code-pr-write" onSubmit={(e) => { e.preventDefault(); void send(writing).then((ok) => { if (ok) setWriting(''); }); }}>
            <textarea aria-label="Comment" placeholder="Write a comment…" value={writing} onChange={(e) => setWriting(e.target.value)} rows={3} />
            <button type="submit" className="btn primary" disabled={busy || !writing.trim()}>Comment</button>
          </form>
        </div>
      )}
    </div>
  );
}

/** One file's changes, with the comments on its lines under them and a reply box on each thread. */
function PatchView({ file, comments, onReply, busy, onOpen }: { file: PatchFile; comments: LineComment[]; onReply: (id: number, body: string) => Promise<boolean>; busy: boolean; onOpen: () => void }) {
  const [shown, setShown] = useState(true);
  const threads = useMemo(() => {
    const roots = comments.filter((c) => c.replyTo === null);
    return roots.map((r) => ({ root: r, all: [r, ...comments.filter((c) => c.replyTo === r.id)] }));
  }, [comments]);
  return (
    <section className="code-pr-file" aria-label={`Changes to ${file.path}`}>
      <header className="code-pr-file-head">
        <button type="button" className="code-cp-files" aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? '▾' : '▸'}</button>
        <button type="button" className="code-pr-path" title="Open the file" onClick={onOpen}>{file.path}</button>
        <span className="code-pr-add">+{file.added}</span> <span className="code-pr-del">−{file.removed}</span>
        {comments.length > 0 && <span className="muted"> · {comments.length === 1 ? '1 comment' : `${comments.length} comments`}</span>}
      </header>
      {shown && (
        <div className="code-pr-diff">
          {file.lines.map((l, i) => {
            const here = l.n !== null && l.kind !== 'del' ? threads.filter((t) => t.root.line === l.n) : [];
            return (
              <Fragment key={i}>
                {l.kind === 'hunk'
                  ? <div className="code-pr-hunk">{l.text || '…'}</div>
                  : <div className="code-line" data-kind={l.kind === 'same' ? undefined : l.kind}><span className="code-n">{l.n ?? ''}</span><span className="code-sign">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span><span>{l.text || ' '}</span></div>}
                {here.map((t) => <Thread key={t.root.id} all={t.all} onReply={(body) => onReply(t.root.id, body)} busy={busy} />)}
              </Fragment>
            );
          })}
        </div>
      )}
    </section>
  );
}

function Thread({ all, onReply, busy }: { all: LineComment[]; onReply: (body: string) => Promise<boolean>; busy: boolean }) {
  const [text, setText] = useState('');
  return (
    <div className="code-pr-thread" role="group" aria-label={`Comments on line ${all[0]?.line ?? ''}`}>
      {all.map((c) => (
        <div key={c.id} className="code-pr-comment">
          <p className="code-pr-meta muted"><b>{c.author}</b> · {ago(c.when)}</p>
          <div className="code-pr-text"><RichText text={c.body} /></div>
        </div>
      ))}
      <form className="code-pr-reply" onSubmit={(e) => { e.preventDefault(); void onReply(text).then((ok) => { if (ok) setText(''); }); }}>
        <input aria-label="Reply" placeholder="Reply…" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn quiet" disabled={busy || !text.trim()}>Reply</button>
      </form>
    </div>
  );
}
