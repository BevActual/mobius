import { Dialog, IconButton, Menu, type MenuEntry } from '../../ui';
import type { WatchInfo } from '@mobius/shared';
import { WatchIcon } from './WatchOffer';
import { going, past, useWatches, watchLine } from './watches';
import './watch.css';

const DOTS = <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="10" r="1.3" /><circle cx="10" cy="10" r="1.3" /><circle cx="15" cy="10" r="1.3" /></svg>;
const PLUS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.500v11M4.500 10h11" /></svg>;

/** Everything Mobius is watching for, each with what it saw last; opened from Today on the Desk. */
export function WatchList({ open, onOpenChange, onNew, onUrl, onUndo, onProblem }: {
  open: boolean; onOpenChange: (open: boolean) => void;
  /** Starts a new one in the field. */
  onNew: () => void; onUrl: (url: string) => void; onUndo: (text: string, undo: () => Promise<void>) => void; onProblem: (said: string) => void;
}) {
  const { watches } = useWatches(), api = window.mobius.watches, now = Date.now();
  const act = async (run: Promise<{ ok: boolean; error?: string } | null> | undefined) => { const r = await run?.catch(() => null); if (!r?.ok) onProblem(r?.error ?? 'That could not be done.'); };
  const stop = async (w: WatchInfo) => {
    const r = await api?.remove(w.id).catch(() => null);
    if (!r?.ok) { onProblem(r?.error ?? 'That could not be done.'); return; }
    onUndo(`Stopped watching for “${w.title}”`, async () => { await api?.putBack(r.was); });
  };
  const entries = (w: WatchInfo): MenuEntry[] => {
    const on = w.state === 'on', over = w.state === 'told' || w.state === 'over';
    return [
      ...(on ? [{ label: 'Look now', run: () => void act(api?.look(w.id)) }] : []),
      ...(w.what.url ? [{ label: 'Open the page', run: () => onUrl(w.what.url!) }] : []),
      ...(over ? [{ label: 'Watch again', run: () => void act(api?.set(w.id, { state: 'on' })) }] : [
        { label: 'Each time', checked: w.each, separated: true, run: () => void act(api?.set(w.id, { each: !w.each })) },
        { label: on ? 'Pause' : 'Go on', run: () => void act(api?.set(w.id, { state: on ? 'paused' : 'on' })) },
      ]),
      { label: over ? 'Take off the list' : 'Stop', separated: true, run: () => void stop(w) },
    ];
  };
  const row = (w: WatchInfo) => (
    <li key={w.id} data-quiet={(w.state !== 'on') || undefined}>
      <WatchIcon app={w.app} />
      <span><b>{w.title}</b><small data-trouble={(w.state === 'on' && !!w.trouble) || undefined}>{watchLine(w, now)}</small></span>
      {w.state === 'on' && w.trouble?.signIn && w.what.url && <button type="button" className="watch-pill" onClick={() => onUrl(w.what.url!)}>Sign in</button>}
      <Menu label={`More for ${w.title}`} align="end" entries={entries(w)} trigger={<button type="button" className="watch-dots" aria-label={`More for ${w.title}`}>{DOTS}</button>} />
    </li>
  );
  const now_ = going(watches), before = past(watches);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Watching for" className="watch-list">
      <IconButton className="watch-new" label="Watch for something else" icon={PLUS} onClick={onNew} />
      {now_.length > 0 ? <ul>{now_.map(row)}</ul> : <p className="watch-gone">Nothing now. Say “tell me when” and what you are waiting for.</p>}
      {before.length > 0 && <><h3>Over</h3><ul>{before.map(row)}</ul></>}
      <p className="watch-note">Email and files are seen as they come. Pages are looked at every hour while Mobius is open, and once when you open it.</p>
    </Dialog>
  );
}
