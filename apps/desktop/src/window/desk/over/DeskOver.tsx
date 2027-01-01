import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { appName } from '../../../apps';
import { Field } from '../../../launcher/FloatWindow';
import { MadeWorldContext, type MadeWorld } from '../../../common/made/made-data';
import { partApp } from '../../../common/made/made-format';
import { useAppearance } from '../../../common/basics/useAppearance';
import { usePreferences } from '../../../common/basics/usePreferences';
import { UndoToast } from '../../../ui';
import { actionForPress } from '@mobius/shared';
import { timeLabel } from '../../../common/time/dates';
import { windowName } from '../../../bridge/transport';
import { WidgetBody } from '../DeskWidgets';
import { DeskIcon } from '../DeskParts';
import { Few } from '../DeskFew';
import { APP_PARTS } from '../KeepOnDesk';
import { dataOf, saidOf, type OverData, type OverNeed, type OverPress } from './over-data';
import '../desk.css';
import '../../../launcher/float.css';
import './over.css';

/** True in the window of the Desk over other programs. `?view=desk-over` shows it in a plain browser. */
export function isDeskOverWindow(): boolean {
  if (windowName() === 'desk-over') return true;
  try { return new URLSearchParams(window.location.search).get('view') === 'desk-over'; } catch { return false; }
}

const close = () => void window.mobius.deskOver?.close();
const press = (p: OverPress, leaves = false) => void window.mobius.deskOver?.press(p, leaves);

/** What is a card, and so a piece of the window. The rest of it is not there: the program under it shows. */
const CARDS = '.over-head > div, .dk-panel, .dk-field, .ui-undo';

/** How long a card takes no press once it is on the screen: a hand that was clicking fast in a game answers nothing. */
const SETTLES = 500;

/**
 * Tells the shell where the cards are, each time one comes, goes, moves or changes size. Gives back a way to have them
 * told again, which answers once the shell has cut the window to them, so once they can be seen and pressed.
 */
function useCards(root: React.RefObject<HTMLElement | null>): (then: () => void) => void {
  const again = useRef<(then: () => void) => void>(() => undefined);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return undefined;
    let said = '', waiting = 0, asked: (() => void)[] = [];
    const say = () => {
      waiting = 0;
      const dots = window.devicePixelRatio || 1;
      const cards = [...el.querySelectorAll<HTMLElement>(CARDS)].flatMap((card) => {
        const r = card.getBoundingClientRect(), round = Number.parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0;
        if (r.width < 1 || r.height < 1) return [];
        // Inwards, so that no edge of what is not a card shows.
        const x = Math.ceil(r.left * dots), y = Math.ceil(r.top * dots);
        return [[x, y, Math.floor(r.right * dots) - x, Math.floor(r.bottom * dots) - y, Math.round(Math.min(round, r.height / 2) * dots)]];
      });
      const now = JSON.stringify(cards), told = asked;
      if (now === said && told.length === 0) return;
      said = now;
      asked = [];
      const seen = () => { for (const then of told) then(); };
      void Promise.resolve(window.mobius.deskOver?.cards(cards)).then(seen, seen);
    };
    const soon = () => { waiting ||= window.requestAnimationFrame(say); };
    again.current = (then) => { asked.push(then); soon(); };
    const sizes = new ResizeObserver(soon);
    const look = () => { sizes.disconnect(); sizes.observe(el); for (const card of el.querySelectorAll(CARDS)) sizes.observe(card); soon(); };
    const pieces = new MutationObserver(look);
    pieces.observe(el, { childList: true, subtree: true });
    window.addEventListener('scroll', soon, true);
    look();
    return () => { sizes.disconnect(); pieces.disconnect(); window.removeEventListener('scroll', soon, true); window.cancelAnimationFrame(waiting); };
  }, [root]);
  return useCallback((then) => again.current(then), []);
}

/** What lies where: when it changes, something else is under the pointer. A tick or the minutes of an event don't. */
const layoutOf = (d: OverData | null) => d && JSON.stringify([d.needs.map((n) => [n.key, saidOf(n)]), d.events.map((e) => e.key), d.due.map((t) => [t.key, saidOf(t)]), d.widgets.map(({ tile }) => [tile.id, tile.card?.rows?.map((r) => r.text), tile.card?.buttons]), d.undo?.text]);

/** Takes no press of the mouse from when the Desk opens, or a row takes another's place, until SETTLES after it shows. */
function useHeld(tellCards: (then: () => void) => void, opened: number, layout: string | null) {
  const free = useRef(Infinity), turn = useRef(0), down = useRef(false);
  useLayoutEffect(() => {
    const mine = ++turn.current;
    free.current = Infinity;
    tellCards(() => { if (turn.current === mine) free.current = performance.now() + SETTLES; });
  }, [tellCards, opened, layout]);
  const stop = (e: React.SyntheticEvent) => { e.preventDefault(); e.stopPropagation(); };
  const held = () => performance.now() < free.current;
  const pressed = (e: React.SyntheticEvent) => { down.current = held(); if (down.current) stop(e); };
  return {
    onPointerDownCapture: pressed, onMouseDownCapture: pressed,
    // One that began too early is not a press either. With the keys (detail 0) it is meant.
    onClickCapture: (e: React.MouseEvent) => { if (e.detail > 0 && (down.current || held())) stop(e); },
  };
}

function Row({ need, busy }: { need: OverNeed; busy: boolean }) {
  const said = saidOf(need);
  return (
    <li className="dk-need-row">
      <div className="dk-need">
        <button type="button" className="dk-need-open" title="Open in Mobius" aria-label={`${need.title}: ${need.line}${need.space ? `, in ${need.space}` : ''}`} onClick={() => press({ what: 'open', key: need.key, said }, true)}>
          <DeskIcon app={need.app} size={22} />
          <span className="dk-two"><b>{need.title}</b>{' '}<span data-late={need.late || undefined}>{need.line}</span></span>
          {need.space && <span className="dk-from">{need.space}</span>}
        </button>
        <button type="button" className="dk-pill" disabled={busy} aria-label={`${need.verb}: ${need.title}`} onClick={() => press({ what: 'do', key: need.key, said }, !need.here)}>{need.verb}</button>
      </div>
    </li>
  );
}

/** The time, as the corner of the screen it lies over cannot be seen. */
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 5_000); return () => window.clearInterval(t); }, []);
  return <time>{timeLabel(now)}</time>;
}

/**
 * The Desk over other programs (docs/design/desk.md): what needs the person, today, their widgets and the field, over
 * the program they are in. It shows what the main window sends and says back what is pressed; a question is answered by
 * the floating Mobius over the same program, and anything else that opens goes on in Mobius.
 */
export function DeskOver() {
  useAppearance();
  const preferences = usePreferences();
  const root = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<OverData | null>(null);
  // Counts the times it was opened: the field starts empty each time, with the keyboard in it.
  const [opened, setOpened] = useState(0);
  useEffect(() => window.mobius.deskOver?.onData((value) => { const next = dataOf(value); if (next) setData(next); }), []);
  useEffect(() => window.mobius.deskOver?.onShown(() => setOpened((n) => n + 1)), []);
  // Put away, it forgets: opened again, it waits for what is so then.
  useEffect(() => window.mobius.deskOver?.onOpen((open) => { if (open === false) setData(null); }), []);
  // Locked while it is open: it goes, and Mobius has its lock.
  useEffect(() => window.mobius.lock?.onChange((locked) => { if (locked) close(); }), []);
  useEffect(() => { document.documentElement.classList.add('over-window'); return () => document.documentElement.classList.remove('over-window'); }, []);
  const held = useHeld(useCards(root), opened, layoutOf(data));

  const { keybindings } = preferences.value;
  useEffect(() => {
    const typed = (e: KeyboardEvent) => {
      // Opened from the field its keys are not held for the whole computer, and come here. Esc in the field is its own.
      if (e.key === 'Escape' ? !e.defaultPrevented && !(e.target as HTMLElement).closest?.('.dk-field') : actionForPress(keybindings, { code: e.code, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, shift: e.shiftKey }) === 'desk') { e.preventDefault(); close(); }
      else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target as HTMLElement).closest?.('input, textarea')) root.current?.querySelector<HTMLInputElement>('.dk-field input')?.focus();
    };
    window.addEventListener('keydown', typed);
    return () => window.removeEventListener('keydown', typed);
  }, [keybindings]);

  const tasks = data?.tasks;
  const world = useMemo((): MadeWorld => ({
    tasks: tasks ?? {}, events: [], parts: APP_PARTS,
    tick: (list, task, done) => { press({ what: 'task', list, task, done }); return Promise.resolve(true); },
    open: (target) => void window.mobius.float.run({ kind: 'open', target }),
    say: (words, card) => press({ what: 'say', words, card }, true),
  }), [tasks]);
  const busy = new Set(data?.busy);
  const day = data && [
    ...data.events.map((e) => (
      <li key={e.key}><button type="button" className="dk-time" title="Open in Calendar" onClick={() => press({ what: 'event', key: e.key }, true)}>
        <span>{e.when}</span><span className="dk-two"><b>{e.name}</b>{e.note && <span>{e.note}</span>}</span>
      </button></li>
    )),
    ...data.due.map((t) => (
      <li key={t.key} className="dk-due">
        <button type="button" className="dk-tick" disabled={busy.has(t.key)} aria-label={`Complete ${t.title}`} title="Tick it off" onClick={() => press({ what: 'do', key: t.key, said: saidOf(t) })} />
        <button type="button" className="dk-time" title="Open in Tasks" onClick={() => press({ what: 'open', key: t.key, said: saidOf(t) }, true)}><span className="dk-two"><b>{t.title}</b><span data-late={t.late || undefined}>{t.line}</span></span></button>
      </li>
    )),
  ];
  return (
    <MadeWorldContext.Provider value={world}>
      <div className="dk over" ref={root} role="region" aria-label="The Desk" {...held} onMouseDown={(e) => { if (!(e.target as HTMLElement).closest(CARDS)) close(); }}>
        <div className="over-page">
          <header className="over-head">
            <div><h1>Desk</h1></div>
            <div>
              <Clock />
              <button type="button" className="dk-pill" onClick={() => press({ what: 'desk' }, true)}>Open Mobius</button>
              <button type="button" className="dk-pill over-back" onClick={close}>Back{data?.keys && <kbd>{data.keys}</kbd>}</button>
            </div>
          </header>
          {data && day && <div className="dk-overview">
            <section className="dk-panel dk-needs" aria-label="Needs you">
              <h2>Needs you</h2>
              {data.needs.length > 0 ? <Few label="Needs you" rows={data.needs.map((n) => <Row key={n.key} need={n} busy={busy.has(n.key)} />)} /> : <p className="dk-none">Nothing is waiting for you.</p>}
              {data.more > 0 && <button type="button" className="dk-quiet" onClick={() => press({ what: 'desk' }, true)}>{data.more} more in Mobius</button>}
            </section>
            <section className="dk-panel dk-day" data-wide aria-label="Today">
              <h2>Today</h2>
              {day.length > 0 ? <Few label="Today" rows={day} /> : <p className="dk-none">Nothing more today.</p>}
            </section>
            {data.widgets.map(({ tile, title, content }) => {
              const from = tile.card?.shows ? partApp(tile.card.shows.from) : content.app, open = () => press({ what: 'widget', id: tile.id, target: content.target }, true);
              return (
                <section key={tile.id} className="dk-panel dk-widget" data-size={tile.size} aria-label={title}>
                  <h3>{tile.card ? <span>{title}</span> : <button type="button" title={`Open in ${appName(content.app)}`} onClick={open}>{title}</button>}<DeskIcon app={from} size={20} /></h3>
                  <WidgetBody tile={tile} content={content} open={(target) => press({ what: 'widget', id: tile.id, target }, true)} onSay={world.say}
                    change={() => Promise.resolve(false)} onTick={(row, done) => press({ what: 'tick', id: tile.id, row, done })} />
                </section>
              );
            })}
          </div>}
        </div>
        <div className="over-bar"><div className="dk-field"><Field key={opened} shown onAsk={(text) => { if (text.trim()) void window.mobius.deskOver?.ask(text.trim()); }} chips={null} /></div></div>
        {data?.undo && <UndoToast key={data.undo.text} text={data.undo.text} onOpen={data.undo.open ? () => press({ what: 'undo-open' }, true) : undefined} onUndo={() => press({ what: 'undo' })} onDismiss={() => press({ what: 'undo-gone' })} />}
      </div>
    </MadeWorldContext.Provider>
  );
}
