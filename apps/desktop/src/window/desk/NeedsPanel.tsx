import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Menu } from '../../ui';
import { Few } from './DeskFew';
import { DeskIcon, Dots } from './DeskParts';
import { NeedLook } from './NeedLook';
import type { DeskNeeds, Need } from './useDeskNeeds';

function NeedRow({ need, needs, done }: { need: Need; needs: DeskNeeds; done: () => void }) {
  const open = !!need.look && needs.opened?.key === need.key;
  // It leaves as its row goes from the page, and the ones under it move up (useGlide).
  const run = (act: () => void | Promise<unknown>) => void needs.hold(need.key, async () => { await act(); done(); });
  const press = () => { if (need.look) needs.setOpened(open ? null : { key: need.key }); else need.open(); };
  return (
    <li className="dk-need-row" data-key={need.key} data-glide={`need:${need.key}`} data-open={open || undefined}>
      <div className="dk-need">
        <button type="button" className="dk-need-open" aria-expanded={need.look ? open : undefined} aria-label={`${need.title}: ${need.line}${need.space ? `, in ${need.space}` : ''}`} onClick={press}>
          <DeskIcon app={need.app} size={22} />
          <span className="dk-two"><b>{need.title}</b>{' '}<span data-late={need.late || undefined}>{need.line}</span></span>
          {need.space && <span className="dk-from">{need.space}</span>}
        </button>
        {need.more.length > 0 && <Menu label={`More for ${need.title}`} align="end" entries={need.more} trigger={<button type="button" className="dk-dots" aria-label={`More for ${need.title}`}><Dots /></button>} />}
        {open ? <button type="button" className="dk-round" aria-label={`Close ${need.title}`} title="Close (Esc)" onClick={() => needs.setOpened(null)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.500 5.500 9 9M14.500 5.500l-9 9" /></svg></button>
          : <button type="button" className="dk-pill" disabled={needs.busy.has(need.key)} aria-label={`${need.verb}: ${need.title}`} onClick={() => (need.here ? run(need.act) : void need.act())}>{need.verb}</button>}
      </div>
      {open && <NeedLook need={need} needs={needs} run={run} />}
    </li>
  );
}

/**
 * What needs the person. A row with something to see first opens where it is: the others step out and give it their room, so
 * nothing else on the Desk moves, and come back when it is done or closed.
 */
export function NeedsPanel({ needs, next }: { needs: DeskNeeds; /** The row acted on has gone: the keys go on from the first that waits. */ next: () => void }) {
  const [aside, setAside] = useState(false), panel = useRef<HTMLElement>(null), tall = useRef(0);
  const opened = [...needs.needs, ...needs.aways].find((n) => n.look && n.key === needs.opened?.key);
  // As tall as it was with every row in it, for as long as one of them has the room.
  useLayoutEffect(() => { if (!opened) tall.current = panel.current?.offsetHeight ?? 0; });
  const key = opened?.key;
  useLayoutEffect(() => { if (key) panel.current?.querySelector<HTMLElement>('.dk-need-open')?.focus({ preventScroll: true }); }, [key]);
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape' && opened && !e.defaultPrevented) {
      e.preventDefault();
      needs.setOpened(needs.opened?.change ? { key: opened.key } : null);
      setTimeout(() => panel.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(opened.key)}"] .dk-need-open`)?.focus(), 0);
      return;
    }
    // Up and Down go through the rows as one list. Letters type into the field, as everywhere on the Desk.
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.altKey || e.ctrlKey || e.metaKey) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('.dk-need-open')], at = rows.findIndex((r) => r === document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };
  const row = (n: Need) => <NeedRow key={n.key} need={n} needs={needs} done={next} />;
  return (
    <section ref={panel} className="dk-panel dk-needs" data-glide="needs" data-fades aria-label="Needs you" style={opened && { minHeight: tall.current }} onKeyDown={keys}>
      <h2>Needs you</h2>
      {opened ? <ul className="dk-rows">{row(opened)}</ul> : <>
        {needs.needs.length > 0 ? <Few label="Needs you" rows={needs.needs.map(row)} /> : <p className="dk-none">Nothing is waiting for you.</p>}
        {needs.aways.length > 0 && <button type="button" className="dk-quiet" aria-expanded={aside} onClick={() => setAside((v) => !v)}>{aside ? 'Hide what is set aside' : `${needs.aways.length} set aside for later`}</button>}
        {aside && needs.aways.length > 0 && <ul className="dk-rows" aria-label="Set aside for later">{needs.aways.map(row)}</ul>}
      </>}
    </section>
  );
}
