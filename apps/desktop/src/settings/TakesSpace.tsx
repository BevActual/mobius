import { useCallback, useEffect, useState } from 'react';
import type { LargeFile, SpaceTaken } from '@mobius/shared';
import { Button, Dialog } from '../ui';
import { settingPath, type SectionId } from './manifest';
import { formatBytes } from './models-format';
import { Row } from './primitives';

type Kind = 'models' | 'files' | 'media' | 'web' | 'trash' | 'other';

const KINDS: readonly { kind: Kind; title: string; description?: string }[] = [
  { kind: 'models', title: 'Models on this computer' },
  { kind: 'files', title: 'Your files' },
  { kind: 'media', title: 'Recordings and renders' },
  { kind: 'web', title: 'Web pages and previews', description: 'Kept so pages open quickly. After clearing it you are still signed in.' },
  { kind: 'trash', title: 'Trash' },
  { kind: 'other', title: 'Threads and earlier versions' },
];

/** What is under the bar: how much Mobius uses and what is left on the disk. */
export const inAll = (s: SpaceTaken): string => `${formatBytes(s.used)} used${s.free === null ? '' : `, ${formatBytes(s.free)} free`}`;

/** Settings › Storage and backup › What takes space: what Mobius uses of the disk, for what, and what can go. */
export function TakesSpace({ highlight, onGo }: { highlight: string | null | undefined; onGo?: ((section: SectionId, subpage?: string, row?: string) => void) | undefined }) {
  const [space, setSpace] = useState<SpaceTaken | null>(null);
  const [largest, setLargest] = useState<'files' | 'media' | null>(null);
  const [emptying, setEmptying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ kind: Kind; text: string } | null>(null);
  const look = useCallback(async () => { const found = await window.mobius.taken?.look().catch(() => null); if (found) setSpace(found); }, []);
  useEffect(() => { void look(); }, [look]);

  const clear = async () => {
    setBusy(true);
    setProblem(null);
    const done = await window.mobius.browserSettings?.clear({ cookies: false, cache: true, history: false }).catch(() => false);
    if (!done) setProblem({ kind: 'web', text: 'It could not be cleared now.' });
    await look();
    setBusy(false);
  };
  const empty = async () => {
    setEmptying(false);
    setProblem(null);
    const done = await window.mobius.files?.emptyTrash?.('').catch(() => null);
    if (!done?.ok) setProblem({ kind: 'trash', text: done?.error ?? 'The Trash could not be emptied.' });
    await look();
  };
  const button = (kind: Kind) => {
    if (kind === 'models') return <Button onClick={() => onGo?.('model', 'here')}>Manage</Button>;
    if (kind === 'files' || kind === 'media') return <Button disabled={!space?.[kind]} onClick={() => setLargest(kind)}>Show largest</Button>;
    if (kind === 'web') return <Button disabled={busy || !space?.web} onClick={() => void clear()}>{busy ? 'Clearing…' : 'Clear'}</Button>;
    if (kind === 'trash') return <Button disabled={!space?.trash} onClick={() => setEmptying(true)}>Empty…</Button>;
    return null;
  };

  return (
    <>
      <div className="srow space-taken">
        <div className="space-bar" role="img" aria-label={space ? KINDS.map((k) => `${k.title}, ${formatBytes(space[k.kind])}`).join('; ') : 'Counting'}>
          {space && KINDS.filter((k) => space[k.kind] > 0).map((k) => <i key={k.kind} data-kind={k.kind} style={{ flexGrow: space[k.kind] }} />)}
        </div>
        <p className="srow-text" role="status">{space ? inAll(space) : 'Counting…'}</p>
      </div>
      {KINDS.map(({ kind, title, description }) => (
        <Row key={kind} path={settingPath('storage', 'space', `space-${kind}`)} title={title} {...(description ? { description } : {})} highlight={highlight === `space-${kind}`} icon={<i className="space-dot" data-kind={kind} aria-hidden="true" />}>
          <span className="field-inline"><span className="space-size">{space ? formatBytes(space[kind]) : ''}</span>{button(kind)}</span>
          {problem?.kind === kind && <span className="field-error" role="alert">{problem.text}</span>}
        </Row>
      ))}
      {largest && space && <Largest title={largest === 'files' ? 'Your largest files' : 'Your largest recordings and renders'} files={largest === 'files' ? space.largestFiles : space.largestMedia} onChanged={look} onClose={() => setLargest(null)} />}
      {emptying && space && (
        <Dialog open onOpenChange={(open) => { if (!open) setEmptying(false); }} title="Empty the Trash?" description={`${formatBytes(space.trash)} is deleted for good.`}
          actions={<><Button onClick={() => setEmptying(false)}>Cancel</Button><Button kind="primary" danger onClick={() => void empty()}>Empty the Trash</Button></>} />
      )}
    </>
  );
}

/** The largest files of a kind, each with its two ways on: see it in its folder, or put it in the Trash. */
function Largest({ title, files, onChanged, onClose }: { title: string; files: readonly LargeFile[]; onChanged: () => Promise<void>; onClose: () => void }) {
  // The list stands still while it is open: a file put in the Trash keeps its place, with the way back.
  const [shown] = useState(files);
  const [held, setHeld] = useState<Readonly<Record<string, string>>>({});
  const [problem, setProblem] = useState('');
  const trash = async (path: string) => {
    const done = await window.mobius.files?.trash?.(path).catch(() => null);
    setProblem(done?.ok ? '' : done?.error ?? 'It could not be moved to the Trash.');
    if (done?.ok) { setHeld((h) => ({ ...h, [path]: done.path })); await onChanged(); }
  };
  const back = async (path: string) => {
    const done = await window.mobius.files?.putBack?.(held[path]!, path).catch(() => null);
    setProblem(done?.ok ? '' : done?.error ?? 'It could not be put back.');
    if (done?.ok) { setHeld(({ [path]: _, ...rest }) => rest); await onChanged(); }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }} title={title} className="space-largest" description="What goes to the Trash takes space until the Trash is emptied." actions={<Button kind="primary" onClick={onClose}>Done</Button>}>
      <ul className="space-files">
        {shown.map((f) => {
          const name = f.path.slice(f.path.lastIndexOf('/') + 1);
          const folder = f.path.slice(0, Math.max(0, f.path.lastIndexOf('/')));
          return (
            <li key={f.path} {...(held[f.path] ? { 'data-gone': 'true' } : {})}>
              <span className="space-file"><span className="space-name" title={f.path}>{name}</span><span className="space-where">{held[f.path] ? 'In the Trash' : folder || 'Files'}</span></span>
              <span className="space-size">{formatBytes(f.bytes)}</span>
              {held[f.path]
                ? <Button aria-label={`Put back ${name}`} onClick={() => void back(f.path)}>Put back</Button>
                : <><Button kind="quiet" aria-label={`Show ${name} in its folder`} onClick={() => void window.mobius.files?.show?.(f.path)}>Show</Button><Button aria-label={`Move ${name} to the Trash`} onClick={() => void trash(f.path)}>Move to Trash</Button></>}
            </li>
          );
        })}
      </ul>
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </Dialog>
  );
}
