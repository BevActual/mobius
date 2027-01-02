import { useState } from 'react';
import { APP_ICONS } from '../basics/Rail';
import type { AppId } from '../../apps';
import { DateField, Menu } from '../../ui';
import { isoDay } from '../time/calendar-view';
import { howOften, offerOf, placeOf, useWatches } from './watches';
import './watch.css';

const Tick = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.500 8.500 3 3 6-7" /></svg>;
const Down = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.500 6.500 3.500 3.500 3.500-3.500" /></svg>;
export const WatchIcon = ({ app }: { app: string }) => <svg viewBox="0 0 20 20" aria-hidden="true" className="watch-icon" data-app={app}>{APP_ICONS[app as AppId]}</svg>;

/**
 * Under an answer that offers to watch for something: what it waits for, what it sees now, once or each time, and until
 * when. Nothing is watched before the person presses Watch for it.
 */
export function WatchOffer({ conversation, asked }: { conversation: string; asked: unknown }) {
  const { watches, ready } = useWatches();
  const w = offerOf(watches, conversation, asked);
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  if (!w) return ready ? <p className="watch-gone">Mobius offered to watch for something here.</p> : null;
  const set = async (change: Parameters<NonNullable<typeof window.mobius.watches>['set']>[1]) => {
    setBusy(true);
    const r = await window.mobius.watches?.set(w.id, change).catch(() => null);
    setBusy(false);
    setProblem(r?.ok ? '' : r?.error ?? 'That could not be done.');
  };
  if (w.state === 'declined') return <p className="watch-gone">Not watching for “{w.title}”. <button type="button" onClick={() => void set({ state: 'on' })}>Watch for it</button></p>;
  const on = w.state !== 'offered', where = placeOf(w);
  return (
    <section className="watch-offer" aria-label={w.title}>
      <h3>{w.then ? 'When this happens' : 'I’ll tell you when this happens'}</h3>
      <div className="watch-what"><WatchIcon app={w.app} /><span><b>{w.title}</b>{where && <small>{where}</small>}</span></div>
      {w.trouble ? <p className="watch-saw" data-trouble>{w.trouble.said}</p>
        : w.saw && !(w.then && w.steps?.length) && <p className="watch-saw"><Tick /><span>{w.already && w.state === 'told' ? <><b>It is so now: {w.saw}.</b> You were told.</> : w.already ? <><b>It is so already: {w.saw}.</b> You’d be told the next time.</> : <><b>{Date.now() - w.lookedMs < 180_000 ? 'Looked just now:' : 'At the last look:'}</b> {w.saw}</>}</span></p>}
      {w.then && <>
        <h3>I’ll get this ready</h3>
        <ol className="watch-steps">{(w.steps?.length ? w.steps : [w.then]).map((s, i) => <li key={i}>{s}</li>)}</ol>
        {w.saw && !w.trouble && <p className="watch-saw"><Tick /><span>{w.saw}</span></p>}
      </>}
      <div className="watch-how">
        Tell me{' '}
        <Menu label="How often" entries={[{ label: 'once', checked: !w.each, run: () => void set({ each: false }) }, { label: 'each time', checked: w.each, run: () => void set({ each: true }) }]}
          trigger={<button type="button" className="watch-choice">{w.each ? 'each time' : 'once'}<Down /></button>} />
        {w.what.kind !== 'noReply' && <>{' '}and keep looking until{' '}
          <DateField label="Until" hideLabel className="watch-until" quick={[]} value={new Date(w.untilMs)} onChange={(d) => { if (d) void set({ until: isoDay(d) }); }} /></>}
      </div>
      {problem && <p className="watch-saw" data-trouble role="alert">{problem}</p>}
      <div className="watch-foot">
        <small>{howOften(w)}</small>
        {on ? <span className="watch-on" role="status"><Tick />{w.state === 'paused' ? 'Paused' : w.state === 'on' ? 'Watching for it' : 'It is over'}</span> : <>
          <button type="button" className="watch-no" disabled={busy} onClick={() => void set({ state: 'declined' })}>Not now</button>
          <button type="button" className="watch-yes" disabled={busy} onClick={() => void set({ state: 'on' })}>{w.then ? 'Turn on' : 'Watch for it'}</button>
        </>}
      </div>
    </section>
  );
}
