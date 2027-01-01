import { useEffect, useState } from 'react';
import type { Way, WayPlan, WayRow } from '@mobius/shared';
import { appName, type AppId } from '../../apps';
import { APP_ICONS } from '../../common/basics/Rail';
import { Button, Dialog, Segmented } from '../../ui';
import { shortWay, wayBack, type WaysHere } from './useWays';
import './ways.css';

/** The app a thing is of, by the folder it is in. */
const APP_OF: Record<string, AppId> = { designs: 'design', boards: 'board' };
const appOf = (path: string) => { const folder = path.slice(0, path.indexOf('/')); return APP_OF[folder] ?? folder as AppId; };
const Glyph = ({ app }: { app: AppId }) => <svg viewBox="0 0 20 20" aria-hidden="true" className="desk-glyph" data-app={app}>{APP_ICONS[app]}</svg>;
const places = (n: number) => (n > 1 ? `, ${n - 1} more` : '');
const NOTHING = 'That could not be read.';

/** As a list shows it: a long number with its thousands apart, and a capital first. */
const tidy = (text: string) => (/^-?\d{5,}(\.\d+)?$/.test(text) ? Number(text).toLocaleString('en-US', { maximumFractionDigits: 10 }) : text);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What a row says each way: the words that differ, or that the thing is only there one way. */
function sides(row: WayRow): [string, string] {
  if (row.fresh) return ['Not there', 'New'];
  if (!row.planned && !row.this) return ['As it was', 'Changed'];
  const about = row.about ? `${row.about} ` : '';
  return [row.planned ? capital(about + tidy(row.planned)) : 'Not there', (row.this ? capital(about + tidy(row.this)) : 'Taken out') + places(row.count)];
}

/**
 * On a space's Home (docs/design/both-ways.md): the two ways side by side while one is being tried, with what differs
 * between them; and after one was kept or left, a line to go back to the other.
 */
export function SpaceWays({ ways, onOpen }: { ways: WaysHere; onOpen: (path: string) => void }) {
  const [rows, setRows] = useState<WayRow[] | null>(null);
  const [keeping, setKeeping] = useState<Way | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { open, last } = ways;
  useEffect(() => {
    if (!open) { setRows(null); return undefined; }
    let live = true;
    void window.mobius.ways?.compare(open.id).then((got) => { if (live) { setRows(got.ok ? got.rows : []); if (!got.ok) setProblem(got.message); } }).catch(() => { if (live) setProblem(NOTHING); });
    return () => { live = false; };
  }, [open]);
  const run = async (what: 'leave' | 'again' | 'remove', way: Way) => {
    const done = await window.mobius.ways?.[what](way.id).catch(() => ({ ok: false as const, message: 'That could not be done.' }));
    setProblem(done && !done.ok ? done.message : null);
    await ways.refresh();
    return done?.ok === true;
  };
  const see = async (path: string) => { if (open) await ways.show(open.id); onOpen(path); };
  const dialog = keeping && <KeepWay way={keeping} onClose={() => setKeeping(null)} onKept={() => { setKeeping(null); void ways.refresh(); }} />;
  if (!open) {
    if (!last) return problem ? <p className="ways-problem" role="alert">{problem}</p> : null;
    return (
      <p className="ways-last">
        <span>{last.state === 'kept' ? `“${last.other}” was kept.` : `“${last.name}” was left for now.`}</span>
        {last.state === 'kept'
          ? <button type="button" className="link-btn" onClick={() => setKeeping(last)}>Put {wayBack(last.name)} back</button>
          : <button type="button" className="link-btn" onClick={() => { void run('again', last).then((ok) => { if (ok) void ways.show(last.id); }); }}>Try it again</button>}
        <button type="button" className="link-btn" title={`Delete the copy called “${last.name}”. The real files are not touched.`} onClick={() => void run('remove', last)}>Delete “{last.name}”</button>
        {problem && <span className="ways-problem" role="alert">{problem}</span>}
        {dialog}
      </p>
    );
  }
  const card = (name: string, value: (f: { planned: string; this: string }) => string, action: React.ReactNode) => (
    <section className="ways-card" aria-label={name}>
      <h3>{name}</h3>
      {open.facts && open.facts.length > 0 && <dl>{open.facts.map((f) => <div key={f.name}><dt>{f.name}</dt><dd>{value(f) || 'Not said'}</dd></div>)}</dl>}
      {action}
    </section>
  );
  return (
    <section className="ways" aria-label="Two ways">
      <p className="ways-line">Two ways. Nothing real changes until you keep one.</p>
      <div className="ways-cards">
        {card(open.other, (f) => f.planned, <Button onClick={() => void run('leave', open)}>Keep {shortWay(open.other)}</Button>)}
        {card(open.name, (f) => f.this, <Button kind="primary" onClick={() => setKeeping(open)}>Keep {shortWay(open.name)}</Button>)}
      </div>
      <h3 className="desk-head">What is different</h3>
      {rows && rows.length === 0 && <p className="desk-sub">Nothing yet. Ask for the change below, or make it yourself in “{open.name}”.</p>}
      {rows && rows.length > 0 && (
        <ul className="ways-rows">
          {rows.map((r) => {
            const [planned, now] = sides(r);
            return (
              <li key={r.path}>
                <button type="button" className="ways-row" title={`Open ${r.title}, “${open.name}”`} onClick={() => void see(r.path)}>
                  <Glyph app={appOf(r.path)} />
                  <span className="ways-name">{r.title}<span className="sr-only">, {appName(appOf(r.path))}. {open.other}: </span></span>
                  <span className="ways-was">{planned}</span>
                  <span className="sr-only">{open.name}: </span>
                  <span className="ways-now">{now}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {problem && <p className="ways-problem" role="alert">{problem}</p>}
      {dialog}
    </section>
  );
}

/** Before a way becomes the real one: everything that changes, and what happens to edits made meanwhile. */
export function KeepWay({ way, onClose, onKept }: { way: Way; onClose: () => void; onKept: () => void }) {
  const [plan, setPlan] = useState<WayPlan | null>(null);
  const [mine, setMine] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const short = shortWay(way.name);
  const back = way.state === 'kept';
  useEffect(() => {
    let live = true;
    void window.mobius.ways?.plan(way.id).then((got) => { if (live) { if (got.ok) setPlan(got); else setProblem(got.message); } }).catch(() => { if (live) setProblem(NOTHING); });
    return () => { live = false; };
  }, [way.id]);
  const keep = async () => {
    setBusy(true);
    const done = await window.mobius.ways?.keep(way.id, [...mine]).catch(() => ({ ok: false as const, message: 'It could not be kept. Nothing was lost; try again.' }));
    setBusy(false);
    if (done?.ok) onKept(); else setProblem(done?.message ?? NOTHING);
  };
  return (
    <Dialog open onOpenChange={(on) => { if (!on) onClose(); }} className="ways-keep" title={back ? `Put ${wayBack(way.name)} back?` : `Keep ${short}?`} description="This is what changes for real."
      actions={<>
        <span className="ways-later">You can go back later</span>
        <Button onClick={onClose}>Not yet</Button>
        <Button kind="primary" disabled={!plan || busy} onClick={() => void keep()}>{back ? `Put ${wayBack(way.name)} back` : `Keep ${short}`}</Button>
      </>}>
      <ul className="ways-changes">
        {plan?.changes.map((c) => (
          <li key={c.path}>
            <Glyph app={appOf(c.path)} />
            <span className="ways-what">
              <strong>{c.title}</strong>
              <span>{c.clash ? 'Changed in the same place both ways' : c.fresh ? `New, made in “${way.name}”` : c.also ? 'Changes, and your own later edit stays' : 'Changes'}</span>
            </span>
            {c.clash && <Segmented label={`Which ${c.title} to keep where they clash`} value={mine.has(c.path) ? 'mine' : 'way'} choices={[{ value: 'way', label: way.name }, { value: 'mine', label: 'Yours' }]}
              onChange={(v) => setMine((m) => { const next = new Set(m); if (v === 'mine') next.add(c.path); else next.delete(c.path); return next; })} />}
          </li>
        ))}
        {plan?.stays.map((s) => (
          <li key={s.path}>
            <Glyph app={appOf(s.path)} />
            <span className="ways-what"><strong>You also changed {s.title} since</strong><span>It stays as it is</span></span>
          </li>
        ))}
        {plan && plan.changes.length === 0 && <li><span className="ways-what"><strong>Nothing changes</strong><span>The two ways are the same</span></span></li>}
      </ul>
      {problem && <p className="ways-problem" role="alert">{problem}</p>}
    </Dialog>
  );
}
