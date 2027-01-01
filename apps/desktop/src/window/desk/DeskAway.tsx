import { useRef, useState } from 'react';
import { foldWhile } from '../../common/basics/app-motion';
import { awayLine, setAway } from './away';
import { DeskIcon } from './DeskParts';
import { NeedLook } from './NeedLook';
import type { DeskNeeds, Need } from './useDeskNeeds';

/** One thing that happened: opened in place where it needs a yes, so what is sent or kept has been seen. */
function AwayRow({ need, needs, open, onOpen }: { need: Need; needs: DeskNeeds; open: boolean; onOpen: () => void }) {
  const row = useRef<HTMLLIElement>(null), { look } = need;
  const run = (act: () => void | Promise<unknown>) => void needs.hold(need.key, () => foldWhile(row.current, async () => { await act(); }));
  return (
    <li ref={row} data-open={open || undefined}>
      <div className="dk-need">
        <button type="button" className="dk-need-open" aria-label={`${need.title}: ${need.line}`} onClick={look ? onOpen : need.open}>
          <DeskIcon app={need.app} size={22} />
          <span className="dk-two"><b>{need.title}</b>{' '}<span title={need.line}>{need.line.replace(/ in the background/i, '')}{need.space && ` · ${need.space}`}</span></span>
        </button>
        {!open && <button type="button" className="dk-pill" disabled={needs.busy.has(need.key)} aria-expanded={look ? false : undefined} aria-label={`${need.away ?? need.verb}: ${need.title}`} onClick={look ? onOpen : need.away ? need.open : () => void need.act()}>{need.away ?? need.verb}</button>}
      </div>
      {open && look && <NeedLook need={need} needs={needs} run={run} />}
    </li>
  );
}

/** What finished, changed or waits for a yes since the person was last here, in the one spot that is Mobius's to fill. */
export function DeskAway({ needs, brief }: { needs: DeskNeeds; /** Shows the morning brief, whose place this has. */ brief?: { name: string; shown: boolean; show: () => void } | undefined }) {
  const { shown, more } = needs.away, { opened, setOpened } = needs; const [all, setAll] = useState(false);
  const rows = all ? [...shown, ...more] : shown;
  return (
    <div className="dk-panel dk-away" data-glide="away" role="group" aria-label="While you were away" onKeyDown={(e) => {
      if (e.key !== 'Escape' || !opened || e.defaultPrevented) return;
      e.preventDefault();
      setOpened(opened.change ? { key: opened.key } : null);
    }}>
      <h3>While you were away</h3>
      <p>{awayLine(shown.filter((n) => n.yes).length)}</p>
      <ul>{rows.map((n) => <AwayRow key={n.key} need={n} needs={needs} open={opened?.key === n.key} onOpen={() => setOpened(opened?.key === n.key ? null : { key: n.key })} />)}</ul>
      <div className="dk-made-foot">
        {more.length > 0 && <button type="button" className="dk-quiet" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `${more.length} more finished`}</button>}
        {brief && !brief.shown && <button type="button" className="dk-quiet" onClick={brief.show}>{brief.name}</button>}
        <button type="button" className="dk-pill" aria-label="Done with While you were away" title="What is left goes to Needs you" onClick={() => { setOpened(null); setAway(null); }}>Done</button>
      </div>
    </div>
  );
}
