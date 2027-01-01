/**
 * The game's levels as a map, over the game itself: each as it looks, joined by how one gets from it to the next, with how
 * it went when Mobius played it under it. What a level is and where the ways go is play-format.ts.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { BAR_ICONS, FootTools, Menu, barIcon, type BarTool, type MenuEntry } from '../../ui';
import { FIRST, addLevel, connect, hardness, mapOf, removeLevel, renameLevel, timeWords, ways, waysOn, wentWords, type Game, type Patch, type Texts, type Went } from './play-format';
import { levelSheet } from './play-flat';

const ICONS = { connect: barIcon('M7.500 16c0-3 5-3.500 5-6.500S8.500 7 8.500 4'), flag: barIcon('M6 16.500v-13M6 4h8.500l-2 3 2 3H6') };
/** What a level's own files say: once it is other, its picture and how it went are of another level. */
const sign = (texts: Texts, level: string) => JSON.stringify(Object.entries(texts).filter(([p]) => /^(game|rules|kinds)/.test(p) || p.startsWith(level === FIRST ? 'squares/' : `levels/${level}/`)));
const played = new Map<string, { sign: string; went: Went }>(), pictured = new Map<string, string>();

export function PlayLevels({ path, title, game: g, texts, onOpen, onChange, onShow, onAll }: {
  path: string; title: string; game: Game; texts: Texts;
  /** Goes into a level, to build in it. */
  onOpen: (level: string) => void;
  onChange: (patch: Patch) => void;
  /** Shows a level in the game behind, all of it, and gives its picture. */
  onShow: (level: string) => Promise<string | null>;
  /** Mobius plays the whole game, and says how that went. */
  onAll: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(0), [high, setHigh] = useState(0);
  useLayoutEffect(() => {
    const el = box.current!, look = () => { setWide(el.clientWidth); setHigh(el.clientHeight); }, seen = new ResizeObserver(look);
    look(); seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const [chosen, setChosen] = useState(g.level);
  const [naming, setNaming] = useState<string | null>(null);
  /** Connecting: first the level one leaves, then the one one comes to, then how. */
  const [joining, setJoining] = useState<{ from: string | null; to: string | null } | null>(null);

  // ---- How each looks, and how hard it is ----
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const [went, setWent] = useState<Record<string, Went | 'playing' | undefined>>({});
  const key = (level: string) => `${path}\n${level}`, all = g.levels.map((l) => l.id).join(' ');
  const signs = useMemo(() => Object.fromEntries(g.levels.map((l) => [l.id, sign(texts, l.id)])), [texts, all]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = useRef(onShow);
  show.current = onShow;
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const id of all.split(' ')) {
        const kept = await window.mobius.play?.cover(path, null, id).catch(() => null);
        if (!live) return;
        if (kept && !isNotesFailure(kept) && kept.base64) setPictures((p) => ({ ...p, [id]: kept.base64! }));
      }
      for (const id of all.split(' ')) {
        if (pictured.get(key(id)) === signs[id]) continue;
        const got = await show.current(id);
        if (!live) return;
        if (!got) continue;
        pictured.set(key(id), signs[id]!);
        setPictures((p) => ({ ...p, [id]: got }));
        void window.mobius.play?.cover(path, got, id).catch(() => undefined);
      }
    })();
    return () => { live = false; };
  }, [path, all, signs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const id of all.split(' ')) {
        const had = played.get(key(id));
        if (had?.sign === signs[id]) { setWent((w) => ({ ...w, [id]: had!.went })); continue; }
        setWent((w) => ({ ...w, [id]: 'playing' }));
        const got = await window.mobius.play?.try(path, id).catch(() => null);
        if (!live) return;
        if (!got || isNotesFailure(got)) { setWent((w) => ({ ...w, [id]: undefined })); continue; }
        const own = got.levels?.[0], now: Went = { won: got.won, seconds: got.seconds, falls: got.falls, caught: own?.caught ?? 0, stuck: got.stuck, near: got.troubles?.[0]?.near ?? null };
        played.set(key(id), { sign: signs[id]!, went: now });
        setWent((w) => ({ ...w, [id]: now }));
      }
    })();
    return () => { live = false; };
  }, [path, all, signs]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Where each stands ----
  const map = useMemo(() => mapOf(g), [g]), joined = useMemo(() => ways(g), [g]);
  const columns = Math.max(...[...map.values()].map((m) => m.across)) + 1, rows = Math.max(...[...map.values()].map((m) => m.down)) + 1;
  // Three and a way between them fit beside each other; more are a scroll away.
  const gap = Math.max(84, Math.min(190, wide * 0.11)), each = Math.max(190, Math.min(340, (wide - 80 - gap * (Math.max(columns, 3) - 1)) / Math.max(columns, 3)));
  const tall = each * 0.625, row = tall + 120, width = Math.max(wide, columns * each + (columns - 1) * gap + 80), left = (width - columns * each - (columns - 1) * gap) / 2;
  const middle = Math.max(20, (high - rows * row) / 2 - 20);
  const place = (id: string) => { const m = map.get(id)!; return { x: left + m.across * (each + gap), y: middle + m.down * row + (columns > 1 ? [0.35, -0.35, 0.55, 0][m.across % 4]! * Math.min(70, Math.max(0, middle - 20)) : 0) }; };

  const press = (id: string) => {
    if (!joining) { if (chosen === id) onOpen(id); else setChosen(id); return; }
    if (!joining.from) setJoining({ from: id, to: null }); else if (joining.from !== id) setJoining({ ...joining, to: id });
  };
  const more = (copy: boolean) => {
    let n = g.levels.length + 1;
    while (g.levels.some((l) => l.name === `Level ${n}`)) n++;
    const { id, patch: made } = addLevel(texts, g, `Level ${n}`, chosen, !copy), patch = { ...made, ...levelSheet(texts, g, chosen, id, !copy) };
    onChange(patch);
    setChosen(id);
    setNaming(id);
  };
  const named = (id: string) => g.levels.find((l) => l.id === id)?.name ?? id;
  const about = (id: string): MenuEntry[] => [
    { label: 'Build in it', run: () => onOpen(id) }, { label: 'Rename', run: () => setNaming(id) },
    ...(id === FIRST ? [] : [{ label: 'Delete', danger: true, separated: true, run: () => { onChange(removeLevel(texts, g, id)); setChosen(FIRST); } }]),
  ];
  const rename = (id: string, name: string) => { setNaming(null); if (name.trim() && name.trim() !== named(id)) onChange(renameLevel(texts, id, name.trim())); };
  const ready = joining?.from && joining.to ? { from: joining.from, to: joining.to } : null;
  const choices = ready ? waysOn(g, ready.from) : [];
  const foot: BarTool[] = [
    { label: 'New level', icon: BAR_ICONS.add, menu: [{ label: `A copy of ${named(chosen)}, to change`, run: () => more(true) }, { label: 'Only the ground one starts on', run: () => more(false) }] },
    { label: 'Connect', title: 'Connect: how one gets from one level to another', icon: ICONS.connect, disabled: g.levels.length < 2, run: () => setJoining({ from: null, to: null }) },
    { label: 'Play them all', title: 'Play them all: Mobius plays the game from start to finish', icon: ICONS.flag, run: onAll },
  ];

  return (
    <div className="play-levels" role="region" aria-label={`Levels of ${title}`} onKeyDown={(e) => { if (e.key === 'Escape' && joining) { e.stopPropagation(); e.preventDefault(); setJoining(null); } }}>
      <h2>Levels</h2>
      <div ref={box} className="play-map">
        {wide > 0 && <div style={{ width, height: Math.max(high, middle * 2 + rows * row) }}>
          <svg aria-hidden="true">{joined.map((w) => {
            const a = place(w.from), b = place(w.to), [x1, y1, x2, y2] = [a.x + each + 10, a.y + tall / 2, b.x - 10, b.y + tall / 2], half = Math.max(40, (x2 - x1) / 2);
            return <path key={`${w.from} ${w.rule}`} d={`M${x1} ${y1}C${x1 + half} ${y1} ${x2 - half} ${y2} ${x2} ${y2}`} />;
          })}</svg>
          {g.levels.map((l) => {
            const at = place(l.id), how = went[l.id], done = how && how !== 'playing' ? how : null, hard = done ? hardness(done) : 0;
            return (
              <section key={l.id} className="play-level" aria-label={l.name} style={{ left: at.x, top: at.y, width: each }}>
                <button type="button" className="play-level-look" aria-pressed={joining ? joining.from === l.id || joining.to === l.id : chosen === l.id} aria-label={joining ? l.name : `${l.name}${chosen === l.id ? ': build in it' : ''}`} style={{ height: tall, background: l.sky?.middle ?? g.file.sky?.middle }} onClick={() => press(l.id)} onDoubleClick={() => { if (!joining) onOpen(l.id); }}>
                  {pictures[l.id] && <img src={`data:image/jpeg;base64,${pictures[l.id]}`} alt="" draggable={false} />}
                </button>
                <header>
                  {naming === l.id ? <input className="bare" aria-label="What it is called" defaultValue={l.name} maxLength={60} ref={(el) => { if (el && document.activeElement !== el) { el.focus(); el.select(); } }} onBlur={(e) => rename(l.id, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.value = l.name; e.currentTarget.blur(); } }} />
                    : <Menu label={`About ${l.name}`} entries={about(l.id)} trigger={<button type="button" className="play-level-name">{l.name}</button>} />}
                  {done?.won && <span>{timeWords(done.seconds)}</span>}
                </header>
                <div className="play-hard" role="meter" aria-label="How hard it is" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hard * 100)} data-hard={hard > 0.75 || undefined} data-playing={how === 'playing' || undefined}><i style={{ width: `${hard * 100}%` }} /></div>
                <p>{how === 'playing' ? 'Mobius is playing it' : done ? wentWords(g, done) : ''}</p>
              </section>
            );
          })}
          {joined.map((w) => {
            const a = place(w.from), b = place(w.to);
            return <span key={`${w.from} ${w.rule}`} className="play-way" style={{ left: (a.x + each + b.x) / 2, top: (a.y + b.y + tall) / 2, maxWidth: Math.max(gap + 30, 100) }}>
              <Menu label={`From ${named(w.from)} to ${named(w.to)}`} align="center" entries={[
                ...waysOn(g, w.from).filter((o) => o.words !== w.words).map((o) => ({ label: o.words, run: () => onChange(connect(g, w.from, w.to, o.when)) })),
                { label: 'Take this way out', danger: true, separated: true, run: () => onChange(connect(g, w.from, w.to, null)) },
              ]} trigger={<button type="button">{w.words}</button>} />
            </span>;
          })}
        </div>}
      </div>
      {joining ? <div className="ui-foot-tools glass-over play-joining" role="group" aria-label="Connect two levels">
        <span>{!joining.from ? 'Press the level one leaves' : !ready ? `From ${named(joining.from)} to which one?` : choices.length ? `From ${named(ready.from)} to ${named(ready.to)} once` : `${named(ready.from)} has nothing yet to light or to reach`}</span>
        {choices.slice(0, 4).map((c) => <button key={c.words} type="button" className="play-chip" onClick={() => { onChange(connect(g, ready!.from, ready!.to, c.when)); setJoining(null); }}>{c.words}</button>)}
        <button type="button" className="play-chip" onClick={() => setJoining(null)}>Cancel</button>
      </div> : <FootTools label="Levels" words tools={foot} />}
    </div>
  );
}
