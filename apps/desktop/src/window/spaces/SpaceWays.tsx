import { useEffect, useState } from 'react';
import type { Way, WayChange, WayPlan, WayRow } from '@mobius/shared';
import { clock } from '../../common/time/calendar-view';
import { appName, type AppId } from '../../apps';
import { appOf as fileApp } from '../../things';
import { APP_ICONS } from '../../common/basics/Rail';
import { Button, Dialog, Segmented } from '../../ui';
import { wayBack, wayKept, type WaysHere } from './useWays';
import './ways.css';

/** The app a thing is of, by the folder it is in. */
const appOf = (path: string): AppId => fileApp(path) ?? 'files';
const Glyph = ({ app }: { app: AppId }) => <svg viewBox="0 0 20 20" aria-hidden="true" className="desk-glyph" data-app={app}>{APP_ICONS[app]}</svg>;
const places = (n: number) => (n > 1 ? `, ${n - 1} more` : '');
const NOTHING = 'That could not be read.';

/** As a list shows it: a long number with its thousands apart, a time as this computer's clock says it, and a capital first. */
const timed = (text: string) => text.replace(/\b\d\d:\d\d$/, (t) => clock(`2000-01-01T${t}`));
const tidy = (text: string) => (/^-?\d{5,}(\.\d+)?$/.test(text) ? Number(text).toLocaleString('en-US', { maximumFractionDigits: 10 }) : text);
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What a row says each way: the words that differ, or that the thing is only there one way. */
function sides(row: WayRow): [string, string] {
  if (row.fresh) return ['Not there', 'New'];
  if (!row.planned && !row.this) return ['As it was', 'Changed'];
  if (row.path.startsWith('calendar/')) return [row.planned ? timed(row.planned) : 'Not there', (row.this ? timed(row.this) : 'Taken out') + places(row.count)];
  const about = row.about ? `${row.about} ` : '';
  return [row.planned ? capital(about + tidy(row.planned)) : 'Not there', (row.this ? capital(about + tidy(row.this)) : 'Taken out') + places(row.count)];
}

/** "Ada, Mei and 2 more". */
const listed = (names: readonly string[]) => { const [head, last] = names.length > 3 ? [names.slice(0, 2), `${names.length - 2} more`] : [names.slice(0, -1), names[names.length - 1] ?? '']; return head.length > 0 ? `${head.join(', ')} and ${last}` : last; };
/** Under what happens to a calendar's events: whom the person has to write to, or which they are. */
const eventsSaid = (c: WayChange) => {
  const guests = c.guests?.filter((g) => !g.online).map((g) => g.title) ?? [];
  return [guests.length > 0 ? `${listed(guests)} ${guests.length === 1 ? 'has' : 'have'} guests, so an email to them waits in Drafts` : (c.names?.length ?? 0) > 1 ? listed(c.names!) : `In ${c.title}`, c.also ? 'your own later edit stays' : ''].filter(Boolean).join('; ');
};

/**
 * On a space's Home (docs/design/both-ways.md): the ways side by side while one or two are being tried, with what
 * differs between them; and after one was kept or left, a line to go back to each.
 */
export function SpaceWays({ ways, onOpen }: { ways: WaysHere; onOpen: (path: string, day?: string) => void }) {
  const [rows, setRows] = useState<ReadonlyMap<string, WayRow[]> | null>(null);
  const [keeping, setKeeping] = useState<Way | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { open, last } = ways;
  useEffect(() => {
    if (open.length === 0) { setRows(null); return undefined; }
    let live = true;
    void Promise.all(open.map(async (w) => [w.id, await window.mobius.ways?.compare(w.id).catch(() => null)] as const)).then((all) => {
      if (!live) return;
      setRows(new Map(all.map(([id, got]) => [id, got?.ok ? got.rows : []])));
      const failed = all.find(([, got]) => !got?.ok)?.[1];
      if (failed !== undefined) setProblem(failed && !failed.ok ? failed.message : NOTHING);
    });
    return () => { live = false; };
  }, [ways]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (what: 'leave' | 'again' | 'remove', of: readonly Way[]) => {
    let said: string | null = null;
    for (const way of of) {
      const done = await window.mobius.ways?.[what](way.id).catch(() => ({ ok: false as const, message: 'That could not be done.' }));
      if (done && !done.ok) said ??= done.message;
    }
    setProblem(said);
    await ways.refresh();
    return said === null;
  };
  const see = async (way: Way, row: WayRow) => { await ways.show(way.id); onOpen(row.path, row.day); };
  const dialog = keeping && <KeepWay way={keeping} others={open.filter((w) => w.id !== keeping.id)} onClose={() => setKeeping(null)} onKept={(notDrafted) => { setKeeping(null); setProblem(notDrafted.length > 0 ? `The email to ${listed(notDrafted)} could not be put in Drafts.` : null); void ways.refresh(); }} />;
  const first = open[0];
  if (!first) {
    if (last.length === 0) return problem ? <p className="ways-problem" role="alert">{problem}</p> : null;
    return (
      <div className="ways-lasts">
        {last.map((way) => (
          <p key={way.id} className="ways-last">
            <span>{way.state === 'kept' ? `“${way.other}” was kept.` : `“${way.name}” was left for now.`}</span>
            {way.state === 'kept'
              ? <button type="button" className="link-btn" onClick={() => setKeeping(way)}>Put {wayBack(way.name)} back</button>
              : <button type="button" className="link-btn" title={`Try “${way.name}” again`} onClick={() => { void run('again', [way]).then((ok) => { if (ok) void ways.show(way.id); }); }}>Try it again</button>}
            <button type="button" className="link-btn" title={`Delete the copy called “${way.name}”. The real files are not touched.`} onClick={() => void run('remove', [way])}>Delete “{way.name}”</button>
          </p>
        ))}
        {problem && <p className="ways-problem" role="alert">{problem}</p>}
        {dialog}
      </div>
    );
  }
  // What decides between them, by name: each way says its own value, and the real one's.
  const facts = [...new Set(open.flatMap((w) => w.facts?.map((f) => f.name) ?? []))];
  const factOf = (way: Way, name: string) => way.facts?.find((f) => f.name === name);
  const card = (key: string, name: string, value: (fact: string) => string | undefined, action: React.ReactNode) => (
    <section key={key} className="ways-card" aria-label={name}>
      <h3>{name}</h3>
      {facts.length > 0 && <dl>{facts.map((f) => <div key={f}><dt>{f}</dt><dd>{value(f) || 'Not said'}</dd></div>)}</dl>}
      <div className="ways-card-actions">{action}</div>
    </section>
  );
  const many = open.length > 1;
  const things = new Map<string, WayRow>();
  if (rows) for (const w of open) for (const r of rows.get(w.id) ?? []) if (!things.has(r.path)) things.set(r.path, r);
  return (
    <section className="ways" aria-label={many ? 'Three ways' : 'Two ways'}>
      <p className="ways-line">{many ? 'Three' : 'Two'} ways. Nothing real changes until you keep one.</p>
      <div className="ways-cards" data-three={many || undefined}>
        {card('', first.other, (f) => open.map((w) => factOf(w, f)?.planned).find(Boolean), <Button onClick={() => void run('leave', open)}>Keep {wayKept(first.other)}</Button>)}
        {open.map((w) => card(w.id, w.name, (f) => factOf(w, f)?.this, <>
          <Button kind={many ? undefined : 'primary'} onClick={() => setKeeping(w)}>Keep {wayKept(w.name)}</Button>
          {many && <Button kind="quiet" title={`Leave “${w.name}” for now. You can try it again later.`} onClick={() => void run('leave', [w])}>Leave</Button>}
        </>))}
      </div>
      <h3 className="desk-head">What is different</h3>
      {rows && things.size === 0 && <p className="desk-sub">Nothing yet. Ask for the change below, or make it yourself in “{first.name}”.</p>}
      {rows && things.size > 0 && (
        <ul className="ways-rows" data-three={many || undefined}>
          {many && <li className="ways-row ways-heads" aria-hidden="true"><span /><span /><span>{first.other}</span>{open.map((w) => <span key={w.id}>{w.name}</span>)}</li>}
          {[...things.values()].map((r) => {
            const own = open.map((w) => rows.get(w.id)?.find((x) => x.path === r.path));
            if (!many) {
              const [planned, now] = sides(r);
              return (
                <li key={r.path}>
                  <button type="button" className="ways-row" title={`Open ${r.title}, “${first.name}”`} onClick={() => void see(first, r)}>
                    <Glyph app={appOf(r.path)} />
                    <span className="ways-name">{r.title}<span className="sr-only">, {appName(appOf(r.path))}. {first.other}: </span></span>
                    <span className="ways-was">{planned}</span>
                    <span className="sr-only">{first.name}: </span>
                    <span className="ways-now">{now}</span>
                  </button>
                </li>
              );
            }
            return (
              <li key={r.path} className="ways-row" aria-label={`${r.title}, ${appName(appOf(r.path))}`}>
                <Glyph app={appOf(r.path)} />
                <span className="ways-name">{r.title}</span>
                <span className="ways-was"><span className="sr-only ways-of">{first.other}: </span>{sides(r)[0]}</span>
                {open.map((w, i) => {
                  const mine = own[i];
                  return mine
                    ? <button key={w.id} type="button" className="ways-now ways-see" title={`Open ${r.title}, “${w.name}”`} onClick={() => void see(w, mine)}><span className="sr-only ways-of">{w.name}: </span>{sides(mine)[1]}</button>
                    : <span key={w.id} className="ways-now ways-same"><span className="sr-only ways-of">{w.name}: </span>{first.other}</span>;
                })}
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
export function KeepWay({ way, others = [], onClose, onKept }: { way: Way; /** Being tried too: left once this one is kept. */ others?: readonly Way[]; onClose: () => void; onKept: (notDrafted: string[]) => void }) {
  const [plan, setPlan] = useState<WayPlan | null>(null);
  // Where both changed the same words the person's own stay, unless they choose otherwise here.
  const [theirs, setTheirs] = useState<ReadonlySet<string>>(new Set());
  const [tell, setTell] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const short = wayKept(way.name);
  const back = way.state === 'kept';
  useEffect(() => {
    let live = true;
    void window.mobius.ways?.plan(way.id).then((got) => { if (live) { if (got.ok) setPlan(got); else setProblem(got.message); } }).catch(() => { if (live) setProblem(NOTHING); });
    return () => { live = false; };
  }, [way.id]);
  // An online calendar writes to an event's guests by itself, so each of those waits for a yes.
  const waiting = plan?.changes.flatMap((c) => c.guests ?? []).filter((g) => g.online) ?? [];
  const keep = async () => {
    setBusy(true);
    const mine = plan?.changes.filter((c) => c.clash && !theirs.has(c.path)).map((c) => c.path) ?? [];
    const done = await window.mobius.ways?.keep(way.id, mine, [...tell]).catch(() => ({ ok: false as const, message: 'It could not be kept. Nothing was lost; try again.' }));
    setBusy(false);
    if (done?.ok) onKept(done.notDrafted ?? []); else setProblem(done?.message ?? NOTHING);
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
              <strong>{c.said ? timed(c.said) : c.title}</strong>
              <span>{c.said && !c.clash ? eventsSaid(c) : c.clash ? 'Changed in the same place both ways' : c.fresh ? `New, made in “${way.name}”` : c.also ? 'Changes, and your own later edit stays' : 'Changes'}</span>
            </span>
            {c.clash && <Segmented label={`Which ${c.title} to keep where they clash`} value={theirs.has(c.path) ? 'way' : 'mine'} choices={[{ value: 'mine', label: 'Yours' }, { value: 'way', label: way.name }]}
              onChange={(v) => setTheirs((t) => { const next = new Set(t); if (v === 'way') next.add(c.path); else next.delete(c.path); return next; })} />}
          </li>
        ))}
        {waiting.map((g) => (
          <li key={g.id}>
            <Glyph app="calendar" />
            <span className="ways-what"><strong>{g.title} has guests</strong><span>{tell.has(g.id) ? `${listed(g.to)} will be sent the change` : 'It stays as it is, and nobody is told'}</span></span>
            <Segmented label={`What happens to ${g.title}`} value={tell.has(g.id) ? 'tell' : 'stay'} choices={[{ value: 'stay', label: 'Leave it' }, { value: 'tell', label: 'Change it' }]}
              onChange={(v) => setTell((t) => { const next = new Set(t); if (v === 'tell') next.add(g.id); else next.delete(g.id); return next; })} />
          </li>
        ))}
        {plan?.drafts?.map((d) => (
          <li key={`${d.to} ${d.subject}`}>
            <Glyph app="mail" />
            <span className="ways-what"><strong>An email to {d.to} goes in Drafts</strong><span>“{d.subject}”, for you to send</span></span>
          </li>
        ))}
        {plan?.stays.map((s) => (
          <li key={s.path}>
            <Glyph app={appOf(s.path)} />
            <span className="ways-what"><strong>You also changed {s.title} since</strong><span>It stays as it is</span></span>
          </li>
        ))}
        {plan && others.map((w) => (
          <li key={w.id}><span className="ways-what"><strong>“{w.name}” is left for now</strong><span>You can try it again beside “{way.name}”</span></span></li>
        ))}
        {plan && plan.changes.length === 0 && <li><span className="ways-what"><strong>Nothing changes</strong><span>The two ways are the same</span></span></li>}
      </ul>
      {problem && <p className="ways-problem" role="alert">{problem}</p>}
    </Dialog>
  );
}
