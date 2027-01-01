import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { MadeCard } from '@mobius/shared';
import { useSchedules } from '../../apps/home/home-state';
import { landOnCells } from '../../apps/sheets/sheets-landing';
import { TILES_EVENT, setWidgetsPath, useTileTables } from '../../apps/database/views/Views';
import { countText, tileContent, tileSummary, type TileContent, type ViewSources } from '../../apps/database/views/views-data';
import { changeTile, moveTile, parseView, removeTile, showsOf, tileTitle, writeView, type Tile, type View } from '../../apps/database/views/views-format';
import { appName } from '../../apps';
import { MadeBody, useLead } from '../../common/made/MadeParts';
import { madeItem, partApp, placeOf, ticked } from '../../common/made/made-format';
import { Menu, type MenuEntry } from '../../ui';
import { AskAbout, DeskIcon, Dots } from './DeskParts';
import { TakenContext } from './about';
import type { AboutCard } from './DeskAbout';
import type { DeskNeeds } from './useDeskNeeds';
import type { DeskWindow } from './DeskLayer';

interface Read { path: string; view: View | null; modified: number }
/** As they were when last read: the Desk come back to has them from its first frame, and reads them again. */
const lastRead = new Map<string, Read>();

/**
 * The view a space (or the Desk) keeps its widgets in, read again whenever it may have changed. A change is saved with the
 * time of the version it was made from, so what Mobius or a dashboard's page wrote meanwhile is never written over. Two
 * changes close together are saved one after the other, each from what the one before it left.
 */
export function useWidgets(path: string | null) {
  const [got, setAt] = useState<Read | null>(null);
  const at = got?.path === path ? got : (path !== null && lastRead.get(path)) || null;
  if (got) lastRead.set(got.path, got);
  /** The version on disk while changes wait to be saved, and how many wait. */
  const queue = useRef<{ kept: Read; waiting: number; last: Promise<unknown> } | null>(null);
  const load = useCallback(async () => {
    const got = path ? await window.mobius.views?.read(path).catch(() => null) : null;
    // What is being saved here is shown already.
    if (!path || (queue.current?.kept.path === path && queue.current.waiting > 0)) return;
    const parsed = got && 'content' in got ? parseView(got.content) : null;
    setAt({ path, view: parsed && 'view' in parsed ? parsed.view : null, modified: got && 'content' in got ? got.modified : 0 });
  }, [path]);
  useEffect(() => {
    void load();
    const again = () => void load();
    const off = window.mobius.views?.onChanged(again);
    window.addEventListener(TILES_EVENT, again);
    return () => { off?.(); window.removeEventListener(TILES_EVENT, again); };
  }, [load]);
  const here = at;
  /** Whether the change was saved. */
  const change = (to: (view: View) => View): Promise<boolean> => {
    if (!here?.view) return Promise.resolve(false);
    if (queue.current?.kept.path !== here.path || (queue.current.waiting === 0 && queue.current.kept.modified <= here.modified)) queue.current = { kept: here, waiting: 0, last: Promise.resolve() };
    const q = queue.current;
    q.waiting++;
    setAt((now) => { const from = now?.path === here.path && now.view ? now : here; return { ...from, view: to(from.view!) }; });
    const save = async () => {
      const next = to(q.kept.view!);
      const saved = await window.mobius.views?.save(q.kept.path, writeView(next), q.kept.modified).catch(() => undefined);
      q.waiting--;
      if (!saved || !('modified' in saved)) { if (q.waiting === 0) await load(); return false; }
      q.kept = { ...q.kept, view: next, modified: saved.modified };
      if (q.waiting === 0) setAt((now) => (now && now.path !== q.kept.path ? now : q.kept));
      return true;
    };
    const mine = q.last.then(save);
    q.last = mine;
    return mine;
  };
  return { path, /** Not read yet: whether there are any is not known. */ loading: path !== null && !here, tiles: here?.view?.tiles ?? NONE, change };
}
const NONE: readonly Tile[] = [];
export type Widgets = ReturnType<typeof useWidgets>;

/** Puts a widget back where it was, in the view as it is by now. */
async function putBack(path: string, tile: Tile, index: number): Promise<void> {
  const got = await window.mobius.views?.read(path);
  const parsed = got && 'content' in got ? parseView(got.content) : null;
  if (!got || !('content' in got) || !parsed || !('view' in parsed)) return;
  const tiles = parsed.view.tiles.filter((t) => t.id !== tile.id);
  await window.mobius.views?.save(path, writeView({ ...parsed.view, tiles: [...tiles.slice(0, index), tile, ...tiles.slice(index)] }), got.modified);
  window.dispatchEvent(new CustomEvent(TILES_EVENT));
}

/** A kept card's title: of something of an app's, it opens that, a sheet at the cells that are kept. */
function CardName({ card, name }: { card: MadeCard; name: string }) {
  const { to, gone, go } = useLead(placeOf(card));
  return to && !gone ? <button type="button" title={`Open in ${appName(to.app)}`} onClick={() => { if (card.shows?.from === 'sheets/cells') landOnCells(card.shows.of); go(); }}>{name}</button> : <span>{name}</span>;
}

type Change = (to: (view: View) => View) => Promise<boolean>;
/** What a widget holds under its title, live. `as`: another version of its card, looked at before it is taken. */
export function WidgetBody({ tile, content, open, onSay, change, as, onTick }: { tile: Tile; content: TileContent; open: (target: TileContent['target']) => void; onSay: (words: string, card: MadeCard) => void; change: Change; as?: MadeCard | undefined; onTick?: ((row: number, done: boolean) => void) | undefined }) {
  const { card } = tile;
  if (as) return <MadeBody card={as} onSay={onSay} onTick={onTick} />;
  if (card) return <MadeBody card={card} onSay={onSay} onTick={onTick ?? ((row, done) => void change((v) => changeTile(v, tile.id, { card: ticked(card, row, done) })))} onCompared={(compared) => void change((v) => changeTile(v, tile.id, { card: { ...card, compared } }))} />;
  return (
    <div className="made">
      {content.count && <p className="made-until"><b>{countText(content.count)}</b>{content.count.label}</p>}
      {content.rows.length > 0 ? (
        <ul className="made-rows">
          {content.rows.slice(0, content.count ? 3 : 4).map((row) => (
            <li key={row.key}><button type="button" className="made-row" data-late={row.tone === 'late' || undefined} onClick={() => open(row.target)}>
              {row.color && <i aria-hidden="true" style={{ background: row.color }} />}<b>{row.text}</b>{row.detail && <span className="made-note">{row.detail}</span>}
            </button></li>
          ))}
        </ul>
      ) : content.empty && <p className="made-line">{content.empty}</p>}
    </div>
  );
}

/** The space's widgets as cards to ask about. */
export function useAskable(w: DeskWindow, widgets: Widgets, onSay: (words: string, card: MadeCard) => void, now: Date): AboutCard[] {
  const sources: ViewSources = { ...w.viewApps, schedules: useSchedules(), tables: useTileTables(widgets.tiles) };
  const change: Change = async (to) => { const ok = await widgets.change(to); if (!ok) w.setToast('The widgets changed meanwhile. Try again.'); return ok; };
  return widgets.tiles.map((tile): AboutCard => {
    const { card } = tile, title = tileTitle(tile), content = tileContent(tile, sources, now);
    return {
      key: `widget:${tile.id}`, title, ...(card ? { card, put: (next) => change((v) => changeTile(v, tile.id, { card: { ...next, title: card.title } })) } : {}),
      item: card ? madeItem(card) : { kind: 'note', title, source: 'Widgets', text: [tileSummary(title, content), ...content.rows.map((r) => `- ${r.text}${r.detail ? `: ${r.detail}` : ''}`)].join('\n') },
      body: (as, onTick) => <WidgetBody tile={tile} content={content} open={w.openViewTarget} onSay={onSay} change={change} as={as} onTick={onTick} />,
    };
  });
}

/** What the person kept, side by side in the Overview: live, and in the order they gave it. `room` is how many fit in the row. */
export function DeskWidgets({ w, space, widgets, room, needs, onSay, onAbout, now, add }: { w: DeskWindow; space: string; /** What can be added. */ add: readonly MenuEntry[]; widgets: Widgets; room: number; needs: DeskNeeds; onSay: (words: string, card: MadeCard) => void; /** Asks about one of them. */ onAbout: (key: string) => void; now: Date }) {
  const grown = useContext(TakenContext);
  const { tiles, path } = widgets;
  const sources: ViewSources = { ...w.viewApps, schedules: useSchedules(), tables: useTileTables(tiles) };
  const [all, setAll] = useState(false);
  if (!path || tiles.length === 0) return null;
  const title = path.split('/').pop()!.replace(/\.json$/, '');
  const open = w.openViewTarget;
  const change = async (to: (view: View) => View) => { const ok = await widgets.change(to); if (!ok) w.setToast('The widgets changed meanwhile. Try again.'); return ok; };
  const takeOff = async (tile: Tile, i: number) => { if (await change((v) => removeTile(v, tile.id))) needs.setUndo({ text: `Took off “${tileTitle(tile)}”`, undo: () => putBack(path, tile, i) }); };
  const clear = () => { setWidgetsPath(space, null); needs.setUndo({ text: 'Took off all widgets', undo: () => setWidgetsPath(space, path) }); };
  const more = (tile: Tile, i: number): MenuEntry[] => [
    { label: tile.size === 'wide' ? 'Make it smaller' : 'Make it wider', run: () => void change((v) => changeTile(v, tile.id, { size: tile.size === 'wide' ? 'small' : 'wide' })) },
    ...showsOf(tile.kind).map((s, n) => ({ label: s.name, separated: n === 0, checked: tile.show ? tile.show === s.id : n === 0, run: () => void change((v) => changeTile(v, tile.id, { show: s.id })) })),
    ...(i > 0 ? [{ label: 'Move left', separated: showsOf(tile.kind).length > 0, run: () => void change((v) => moveTile(v, tile.id, i - 1)) }] : []),
    ...(i < tiles.length - 1 ? [{ label: 'Move right', run: () => void change((v) => moveTile(v, tile.id, i + 1)) }] : []),
    { label: 'Take it off', separated: true, run: () => void takeOff(tile, i) },
  ];
  // A wide one takes the room of two; the first always shows.
  let taken = 0;
  const fits = tiles.findIndex((t, i) => (taken += t.size === 'wide' ? 2 : 1) > room && i > 0);
  const shown = all || fits < 0 ? tiles : tiles.slice(0, fits);
  return (
    <section className="dk-widgets" data-fades data-room={room} aria-label="Widgets">
      <header data-glide="widgets">
        <h2>Widgets</h2>
        <Menu label="Add a widget" entries={add} trigger={<button type="button" className="dk-dots" aria-label="Add a widget" title="Add a widget"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 5v10M5 10h10" /></svg></button>} />
        <Menu label="More for the widgets" entries={[
          { label: 'Open as a dashboard', run: () => { w.openApp('views'); void w.views.open(path, title); } },
          { label: 'Take all of them off', separated: true, run: clear },
        ]} trigger={<button type="button" className="dk-dots" aria-label="More for the widgets"><Dots /></button>} />
        {fits > 0 && <button type="button" className="dk-quiet" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${tiles.length}`}</button>}
      </header>
      <ul>
        {shown.map((tile, i) => {
          const { card } = tile, name = tileTitle(tile), content = tileContent(tile, sources, now);
          return (
            <li key={tile.id} className="dk-panel dk-widget" data-glide={`widget:${tile.id}`} data-size={tile.size} data-taken={grown === `widget:${tile.id}` || undefined} aria-label={tileSummary(name, content)}>
              <h3>
                {card ? <CardName card={card} name={name} /> : <button type="button" onClick={() => open(content.target)}>{name}</button>}
                <AskAbout name={name} onPress={() => onAbout(`widget:${tile.id}`)} />
                <Menu label={`More for ${name}`} align="end" entries={more(tile, i)} trigger={<button type="button" className="dk-dots" aria-label={`More for ${name}`}><Dots /></button>} />
                <DeskIcon app={card?.shows ? partApp(card.shows.from) : content.app} size={20} />
              </h3>
              <WidgetBody tile={tile} content={content} open={open} onSay={onSay} change={change} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
