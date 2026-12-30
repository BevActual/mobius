import { useCallback, useEffect, useState } from 'react';
import type { MadeCard } from '@mobius/shared';
import { useSchedules } from '../../apps/home/home-state';
import { TILES_EVENT, setWidgetsPath, useTileTables } from '../../apps/database/views/Views';
import { countText, tileContent, tileSummary, type ViewSources } from '../../apps/database/views/views-data';
import { changeTile, moveTile, parseView, removeTile, tileTitle, writeView, type Tile, type View } from '../../apps/database/views/views-format';
import { MadeBody } from '../../common/made/MadeParts';
import { partApp, ticked } from '../../common/made/made-format';
import { Menu, type MenuEntry } from '../../ui';
import { DeskIcon, Dots } from './DeskParts';
import type { DeskNeeds } from './useDeskNeeds';
import type { DeskWindow } from './DeskLayer';

interface Read { path: string; view: View | null; modified: number }
/** As they were when last read: the Desk come back to has them from its first frame, and reads them again. */
const lastRead = new Map<string, Read>();

/**
 * The view a space (or the Desk) keeps its widgets in, read again whenever it may have changed. A change is saved with the
 * time of the version it was made from, so what Mobius or a dashboard's page wrote meanwhile is never written over.
 */
export function useWidgets(path: string | null) {
  const [got, setAt] = useState<Read | null>(null);
  const at = got?.path === path ? got : (path !== null && lastRead.get(path)) || null;
  if (got) lastRead.set(got.path, got);
  const load = useCallback(async () => {
    const got = path ? await window.mobius.views?.read(path).catch(() => null) : null;
    if (!path) return;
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
  const change = async (to: (view: View) => View): Promise<boolean> => {
    if (!here?.view) return false;
    const next = to(here.view);
    setAt({ ...here, view: next });
    const saved = await window.mobius.views?.save(here.path, writeView(next), here.modified);
    if (!saved || !('modified' in saved)) { await load(); return false; }
    setAt({ path: here.path, view: next, modified: saved.modified });
    return true;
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

/** What the person kept, side by side in the Overview: live, and in the order they gave it. `room` is how many fit in the row. */
export function DeskWidgets({ w, space, widgets, room, needs, onSay, now }: { w: DeskWindow; space: string; widgets: Widgets; room: number; needs: DeskNeeds; onSay: (words: string, card: MadeCard) => void; now: Date }) {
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
    ...(i > 0 ? [{ label: 'Move left', run: () => void change((v) => moveTile(v, tile.id, i - 1)) }] : []),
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
            <li key={tile.id} className="dk-panel dk-widget" data-glide={`widget:${tile.id}`} data-size={tile.size} aria-label={tileSummary(name, content)}>
              <h3>
                {card ? <span>{name}</span> : <button type="button" onClick={() => open(content.target)}>{name}</button>}
                <Menu label={`More for ${name}`} align="end" entries={more(tile, i)} trigger={<button type="button" className="dk-dots" aria-label={`More for ${name}`}><Dots /></button>} />
                <DeskIcon app={card?.shows ? partApp(card.shows.from) : content.app} size={20} />
              </h3>
              {card ? <MadeBody card={card} onSay={onSay} onTick={(row, done) => void change((v) => changeTile(v, tile.id, { card: ticked(card, row, done) }))} /> : (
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
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
