import { useEffect, useRef, useState } from 'react';
import { describeCombo, type MadeCard } from '@mobius/shared';
import { eventWhen } from '../../../common/time/home-view';
import { restOfToday } from '../../../apps/home/home-apps';
import { useSchedules } from '../../../apps/home/home-state';
import { usePinnedView, useTileTables } from '../../../apps/database/views/Views';
import { tileContent } from '../../../apps/database/views/views-data';
import { changeTile, tileTitle } from '../../../apps/database/views/views-format';
import { ticked } from '../../../common/made/made-format';
import type { WithRequests } from '../../useRequests';
import type { DeskWindow } from '../DeskLayer';
import { useWidgets } from '../DeskWidgets';
import { useDeskNeeds, type Need } from '../useDeskNeeds';
import { useInbox } from '../useInbox';
import { MOST_NEEDS, oneRow, pressOf, saidOf, type OverData, type OverNeed, type OverPress } from './over-data';

/** In the main window: while the Desk is open over another program, what it shows goes there, and what is pressed comes back. */
export function OverFeed(props: { w: WithRequests; /** The Desk's own keys. */ keys: string; /** Asks Mobius with a card's button, the card going along. */ say: (words: string, card: MadeCard) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => window.mobius.deskOver?.onOpen(setOpen), []);
  return open ? <Feed {...props} /> : null;
}

const plain = (n: Need): OverNeed => ({ key: n.key, app: n.app, title: n.title, line: n.line, verb: n.verb, ...(n.space ? { space: n.space } : {}), ...(n.late ? { late: true } : {}), ...(n.here ? { here: true } : {}) });

function Feed({ w: window_, keys, say }: Parameters<typeof OverFeed>[0]) {
  const inbox = useInbox(window_.mail);
  const w: DeskWindow = { ...window_, inbox, pinWork: () => undefined };
  const now = new Date();
  const needs = useDeskNeeds(w, '', now);
  const all = [...needs.away.shown, ...needs.away.more, ...needs.needs];
  const events = restOfToday(w.calendar.events.filter((e) => !w.calendar.hidden.has(e.calendar)), now).filter((e) => !needs.invited.has(`invite:${e.id}:${e.start}`));
  const kept = useWidgets(usePinnedView('')), tiles = oneRow(kept.tiles);
  const sources = { ...w.viewApps, schedules: useSchedules(), tables: useTileTables(kept.tiles) };
  const cards = tiles.some((t) => t.card);
  const data: OverData = {
    needs: all.slice(0, MOST_NEEDS).map(plain),
    more: Math.max(0, all.length - MOST_NEEDS),
    events: events.map((e) => ({ key: `${e.id}:${e.start}`, when: eventWhen(e, now), name: e.title || 'Event', ...(e.location ? { note: e.location } : {}) })),
    due: needs.due.map(plain),
    widgets: tiles.map((tile) => ({ tile, title: tileTitle(tile), content: tileContent(tile, sources, now) })),
    tasks: cards ? w.tasks.all : {},
    busy: [...needs.busy],
    undo: needs.undo ? { text: needs.undo.text, open: needs.undo.open !== undefined } : null,
    keys: keys ? describeCombo(keys, window.mobius.platform) : '',
  };
  const text = JSON.stringify(data);
  useEffect(() => { void window.mobius.deskOver?.send(JSON.parse(text)); }, [text]);
  // The time moves on though nothing else does: an event that is over goes.
  const [, minute] = useState(0);
  useEffect(() => { const t = window.setInterval(() => minute((n) => n + 1), 60_000); return () => window.clearInterval(t); }, []);

  const toDesk = () => { w.closeSettings(); w.homeTab.current(); };
  const press = (p: OverPress) => {
    if (p.what === 'desk') { toDesk(); return; }
    if (p.what === 'undo' || p.what === 'undo-gone' || p.what === 'undo-open') {
      const { undo } = needs;
      needs.setUndo(null);
      if (p.what === 'undo') void undo?.undo(); else if (p.what === 'undo-open') undo?.open?.();
      return;
    }
    if (p.what === 'event') { const e = events.find((x) => `${x.id}:${x.start}` === p.key); if (e) w.openTarget({ app: 'calendar', date: e.start.slice(0, 10), event: e.id }); return; }
    if (p.what === 'widget') { if (tiles.some((t) => t.id === p.id)) w.openViewTarget(p.target); return; }
    if (p.what === 'tick') { void kept.change((v) => { const card = v.tiles.find((t) => t.id === p.id)?.card; return card ? changeTile(v, p.id, { card: ticked(card, p.row, p.done) }) : v; }); return; }
    if (p.what === 'task') { const same = JSON.stringify(p.task), task = (w.tasks.all[p.list] ?? []).find((t) => JSON.stringify(t) === same); if (task) void w.tasks.change(p.list, task, { done: p.done }); return; }
    if (p.what === 'say') { say(p.words, p.card); return; }
    const need = [...all, ...needs.due].find((n) => n.key === p.key);
    if (!need) return;
    // It asks for something else by now: what was read is not what would be answered.
    if (p.what === 'do' && saidOf(need) !== p.said) return;
    if (p.what === 'do' && need.here) { void needs.hold(need.key, async () => { await need.act(); }); return; }
    // Read and finished in its own row, which is on the Desk.
    if (need.key.startsWith('ready:')) { toDesk(); return; }
    w.closeSettings();
    void (p.what === 'do' ? need.act() : need.open());
  };
  const pressed = useRef(press);
  pressed.current = press;
  useEffect(() => window.mobius.deskOver?.onPress((value) => { const p = pressOf(value); if (p) pressed.current(p); }), []);
  return null;
}
