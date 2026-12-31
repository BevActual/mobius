import { useEffect, useState, type ReactNode } from 'react';
import type { ComparedFound, ComparedTable, MadeCard } from '@mobius/shared';
import { relativeTime } from '../time/relative-time';
import { Popover } from '../../ui/Popover';
import { Slider } from '../../ui/Slider';
import { useMadeWorld } from './made-data';
import { disagree, inUnit, parseCompared, siteOf, slide, slidTo, stands } from './compared-format';

const DAY = 86_400_000;

/** A page, by its site: pressing it opens the page in Browser. */
function Site({ n, table }: { n: number; table: ComparedTable }) {
  const { open } = useMadeWorld(), source = table.sources.find((s) => s.n === n);
  if (!source) return null;
  return (
    <span className="made-site">
      <button type="button" title={`${source.title || source.url}\nOpen in Browser`} onClick={() => open({ app: 'browser', url: source.url })}>{siteOf(source.url)}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M7 4H4v8h8V9M9.500 3.500h3v3M12.500 3.500 7.500 8.500" /></svg></button>
      <i>{n}</i>
    </span>
  );
}

/** The words a value stands in on its page, with the value marked. */
function Quote({ words, value }: { words: string; value: string }) {
  const at = words.toLowerCase().indexOf(value.replace(/^(from|max) /, '').toLowerCase()), size = value.replace(/^(from|max) /, '').length;
  return <q>{at < 0 ? words : <>{words.slice(0, at)}<mark>{words.slice(at, at + size)}</mark>{words.slice(at + size)}</>}</q>;
}

/** The numbers of the pages behind a value, and a press away what they say. */
function From({ found, cell, table, what }: { found: ComparedFound; cell: readonly ComparedFound[]; table: ComparedTable; what: string }) {
  const apart = disagree(cell), all = apart ? cell : [found], pages = new Set(all.flatMap((f) => f.from.map((s) => s.n))).size;
  return (
    <Popover label={`Where ${what} is from`} className="made-from" trigger={<button type="button" className="made-n" data-apart={apart || undefined} aria-label={`${found.value}: source ${found.from.map((s) => s.n).join(' and ')}`} title={apart ? 'The pages disagree' : 'Where this is from'}>{found.from.map((s) => s.n).join(' ')}</button>}>
      <h4>{apart ? `${pages === 2 ? 'Two' : pages} pages disagree` : found.check ? 'Check this price' : pages > 1 ? `${pages} pages say so` : 'Where this is from'}</h4>
      {found.check && !apart && <p>Only this page gives it, and prices change. See it there before you decide.</p>}
      <ul>{all.flatMap((f) => f.from.map((s) => <li key={`${f.value}:${s.n}`}><Site n={s.n} table={table} /><Quote words={s.words} value={f.value} /></li>))}</ul>
    </Popover>
  );
}

/** Things from the web side by side: each fact with the pages behind it, a limit to slide, and one to pick. */
export function ComparedPart({ table, title, onSay, onAgain, onSlid, extra }: { table: ComparedTable; title: string; onSay: (words: string) => void; /** Reads the pages again; says what went wrong. */ onAgain: () => Promise<string | null>; /** Keeps where the limit was slid to. */ onSlid?: ((table: ComparedTable) => void) | undefined; /** With the limit as it is slid now. */ extra?: ((table: ComparedTable) => ReactNode) | undefined }) {
  const [picked, setPicked] = useState<number | null>(null);
  const [slid, setSlid] = useState<number | null>(null);
  const [again, setAgain] = useState<{ busy: boolean; problem: string | null }>({ busy: false, problem: null });
  const { facts, things, limit, sources } = table, reading = table.reading ?? 0;
  const at = slid ?? limit?.value ?? 0, now = Date.now(), old = now - table.at > DAY;
  const readAgain = async () => { setAgain({ busy: true, problem: null }); setAgain({ busy: false, problem: await onAgain() }); };
  const when = relativeTime(table.at, Math.max(now, table.at)).replace(/^(Just|Yesterday)/, (w) => w.toLowerCase());
  const used = sources.filter((s) => !s.why).length;
  return (
    <div className="made-pick made-compared">
      <div className="made-things" role="radiogroup" aria-label={title} data-many={things.length} style={{ '--rows': facts.length + 1, '--many': things.length } as React.CSSProperties}>
        <div className="made-facts" aria-hidden="true"><span />{facts.map((f) => <span key={f}>{f}</span>)}</div>
        {things.map((t, i) => {
          const stand = limit ? stands(t, limit, facts[limit.fact]!, at) : null;
          return (
            <div key={t.name} className="made-thing" data-chosen={picked === i || undefined} data-out={stand?.within === false || undefined}>
              <button type="button" role="radio" aria-checked={picked === i} onClick={() => setPicked(picked === i ? null : i)}>{t.name}</button>
              {t.cells.map((cell, f) => (
                <div key={facts[f]} className="made-cell" data-money={cell[0]?.kind === 'price' || undefined}>
                  <span className="made-fact">{facts[f]}</span>
                  <div>
                    {cell.map((found) => <p key={found.value}><b>{found.value}</b><From found={found} cell={cell} table={table} what={`${t.name}, ${facts[f]}`} /></p>)}
                    {cell.length === 0 && (reading > 0 ? <span className="made-wait" aria-label="Still reading" /> : <p className="made-none">Not given</p>)}
                    {stand && limit?.fact === f && <small data-out={!stand.within || undefined}>{stand.words}</small>}
                    {cell.length === 1 && cell[0]!.check && reading === 0 && <small>Check this price</small>}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {limit && <Slider className="made-limit" label={limit.label} value={at} {...slide(table)} reset={limit.was ?? limit.value} onChange={setSlid} onCommit={(n) => onSlid?.(slidTo(table, n))} format={(n) => inUnit(n, limit)} />}
      <div className="made-pick-foot">
        <p className="made-line" role="status">
          {reading > 0 ? `Reading ${reading === 1 ? 'one more page' : `${reading} pages`}…` : again.busy ? 'Reading the pages again…' : (
            <>
              <Popover label="Sources" side="top" className="made-from" trigger={<button type="button" className="made-sources">{used} {used === 1 ? 'source' : 'sources'}</button>}>
                <h4>Sources</h4>
                <ul>{sources.map((s) => <li key={s.n}><Site n={s.n} table={table} /><span>{s.why ?? s.title}</span></li>)}</ul>
                <button type="button" className="ui-popover-link" onClick={() => void readAgain()}>Read them again</button>
              </Popover>{' '}read {when}
              {old && <> · <button type="button" className="made-sources" onClick={() => void readAgain()}>Read again</button></>}
            </>
          )}
          {again.problem && <span className="made-problem">{again.problem}</span>}
        </p>
        {reading === 0 && extra?.(slidTo(table, at))}
        {picked !== null && <button type="button" className="made-button" data-first title="Say this to Mobius" onClick={() => onSay(`Choose ${things[picked]!.name}`)}>Choose {things[picked]!.name}</button>}
      </div>
    </div>
  );
}

const NOT_READ = 'The pages could not be read just now.';
/** Reads a comparison's pages again: the new card, or what went wrong. */
export async function readAgain(conversation: string, call: unknown): Promise<{ table: ComparedTable } | { problem: string }> {
  const got = await window.mobius.made?.readAgain?.(conversation, call).catch(() => null);
  const table = got && 'table' in got ? parseCompared(got.table) : null;
  return table ? { table } : { problem: (got && 'error' in got && got.error) || NOT_READ };
}

/** The comparison a turn made, drawn from what the engine keeps for that call: it fills in while the pages are read. */
export function ComparedAnswer({ conversation, call, onSay }: { conversation: string; call: unknown; onSay: (words: string) => void }) {
  const { keep } = useMadeWorld();
  const [table, setTable] = useState<ComparedTable | null>(null);
  const said = JSON.stringify(call);
  useEffect(() => {
    let live = true;
    const load = () => void window.mobius.made?.compared?.(conversation, JSON.parse(said)).then((got) => { if (live) setTable(parseCompared(got)); }).catch(() => undefined);
    load();
    const off = window.mobius.made?.onCompared?.((c) => { if (c.conversation === conversation) load(); });
    return () => { live = false; off?.(); };
  }, [conversation, said]);
  if (!table) return null;
  const again = async () => { const got = await readAgain(conversation, call); if ('problem' in got) return got.problem; setTable(got.table); return null; };
  return (
    <section className="made-answer made" aria-label={table.title}>
      <h3>{table.title}</h3>
      <ComparedPart table={table} title={table.title} onSay={onSay} onAgain={again} extra={keep && ((now) => <button type="button" className="made-button" onClick={() => keep({ title: table.title, compared: now } satisfies MadeCard)}>Keep on the Desk</button>)} />
    </section>
  );
}
