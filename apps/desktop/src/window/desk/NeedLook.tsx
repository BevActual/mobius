import { useEffect, useState } from 'react';
import { madeTitle } from '../../common/work/Projects';
import type { DeskNeeds, Need } from './useDeskNeeds';

/**
 * What waits for a yes, opened in its own row: who it goes to, its words or its files, and the buttons that finish it there.
 * Its words are the person's to change, where they stand.
 */
export function NeedLook({ need, needs, run }: { need: Need; needs: DeskNeeds; /** Does what a button does, and lets the row go. */ run: (act: () => void | Promise<unknown>) => void }) {
  const look = need.look!, { to } = look, changing = look.change !== undefined && needs.opened?.key === need.key && needs.opened.change;
  const [read, setRead] = useState<string | null>(null), { load } = look;
  useEffect(() => {
    let gone = false;
    if (load) void load().then((words) => { if (!gone) setRead(words); });
    return () => { gone = true; };
  }, [need.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const words = look.words ?? read, busy = needs.busy.has(need.key);
  return (
    <div className="dk-look">
      {to && <div className="dk-look-to" title={`To ${to.to || 'nobody yet'}${to.cc ? `\nCc ${to.cc}` : ''}`}>To {to.to || 'nobody yet'}{to.cc && ` · Cc ${to.cc}`}</div>}
      {changing ? <textarea aria-label={need.title} autoFocus spellCheck value={look.words} onChange={(e) => look.change!(e.target.value)} onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)} /> : words && <p tabIndex={0}>{words.trim()}</p>}
      {look.files && look.files.length > 0 && <ul>{look.files.map((f) => <li key={f} title={f}>{madeTitle(f)}</li>)}</ul>}
      {look.said && <div className="dk-look-to" data-said>{look.said}</div>}
      <div className="dk-made-foot">
        {look.acts.flatMap((a, i) => [<button key={a.label} type="button" className="dk-pill" data-keep={i === 0 || undefined} disabled={busy || (look.change !== undefined && i === 0 && !look.words?.trim())} aria-label={`${a.label}: ${need.title}`} onClick={() => { if (a.stays) { needs.setOpened(null); void a.run(); } else run(a.run); }}>{a.label}</button>,
          ...(i === 0 && look.change && !changing ? [<button key="edit" type="button" className="dk-pill" aria-label={`Edit: ${need.title}`} onClick={() => needs.setOpened({ key: need.key, change: true })}>Edit</button>] : [])])}
      </div>
    </div>
  );
}
