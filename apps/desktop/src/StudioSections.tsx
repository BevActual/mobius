import { memo, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import './studio-song.css';
import type { Song } from './song-format';
import { heights, sectionLength, sectionName, sectionsOf } from './studio-sections';

/**
 * The song's sections as blocks over its tracks (docs/design/looks 96-music, 2-song): each with its name, its length and
 * how loud the song is through it, as the engine hears it. Pressed, one plays from there; dragged, it moves with all
 * that is in it; its left edge moves where it starts.
 */

type Heard = readonly (number | null)[];
const heard = new Map<string, Heard>();
/** How long the song is left alone before it is listened to again. */
const QUIET = 2500;

/** How loud the song is at each beat, 0 to 1 (studio-sections.ts `heights`): listened to in the background once it has
 *  not changed for a moment and is not playing. The last that was heard stays until then. */
export function useSongShape(path: string | undefined, song: Song | null, busy: boolean, file = path): readonly number[] | null {
  const [loudness] = useLoudness(path, song, busy, file);
  return useMemo(() => loudness && heights(loudness), [loudness]);
}

/** The same in LUFS, to draw two versions of a song against each other, and whether it is of `song` as it stands. Only
 *  one song is listened to at a time: a new one stops the last. */
export function useLoudness(path: string | undefined, song: Song | null, busy: boolean, file = path): readonly [Heard | null, boolean] {
  const [shape, setShape] = useState<{ path: string; at: Heard; song: Song } | null>(null);
  const last = useRef<Song | null>(null);
  useEffect(() => {
    const listen = window.mobius.music?.shape;
    if (!path || !file || !song || busy || !listen || !song.tracks.length || last.current === song) return undefined;
    let gone = false;
    const id = window.setTimeout(() => {
      void listen(file, song).then((got) => {
        if (gone || !got.ok || !got.loudness) return;
        last.current = song;
        const at = got.loudness;
        heard.set(path, at);
        setShape({ path, at, song });
      }, () => { /* Drawn without it. */ });
    }, heard.has(path) ? QUIET : 400);
    return () => { gone = true; window.clearTimeout(id); };
  }, [path, file, song, busy]);
  return [path ? (shape?.path === path ? shape.at : heard.get(path) ?? null) : null, shape?.path === path && shape?.song === song];
}

/** The part of `shape` from one beat to another as a filled line, 100 by 100. */
export function Loudness({ shape, from, to, before }: { shape: readonly number[]; from: number; to: number; /** Drawn dashed, as how it was before a change. */ before?: boolean }) {
  const at = (beat: number) => { const i = Math.floor(beat), a = shape[i] ?? 0, b = shape[i + 1] ?? a; return a + (b - a) * (beat - i); };
  const n = Math.max(2, Math.min(96, Math.round(to - from)));
  const points = Array.from({ length: n + 1 }, (_, i) => `${((i / n) * 100).toFixed(2)} ${(100 - 96 * at(Math.min(shape.length - 0.5, from + ((to - from) * i) / n))).toFixed(1)}`);
  return <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" data-before={before || undefined}>{!before && <path className="studio-section-fill" d={`M0 100L${points.join('L')}L100 100Z`} />}<path className="studio-section-line" d={`M${points.join('L')}`} /></svg>;
}

export const Sections = memo(function Sections({ song, perBar, bw, shape, was, changed, at, naming, onNaming, onJump, onRename, onMove, onEdge, onMenu, onAdd, onKey }: {
  song: Song; perBar: number; bw: number;
  shape: readonly number[] | null;
  /** Mobius's change under review: how loud the song was before it, and the stretches it changed. */
  was?: readonly number[] | null | undefined;
  changed?: readonly { from: number; to: number }[] | undefined;
  /** The section the playhead is in. */
  at: number;
  naming: number | null;
  onNaming: (i: number | null) => void;
  onJump: (i: number) => void;
  onRename: (i: number, name: string) => void;
  onMove: (i: number, before: number) => void;
  /** Its start, moved to another beat. */
  onEdge: (i: number, beat: number) => void;
  onMenu: (i: number, x: number, y: number) => void;
  onAdd: (x: number, y: number) => void;
  onKey: (i: number, key: 'delete' | 'left' | 'right') => void;
}) {
  const list = useMemo(() => sectionsOf(song), [song]);
  const row = useRef<HTMLDivElement>(null);
  const drag = useRef<{ i: number; x: number; edge: boolean; moved: boolean } | null>(null);
  const [moving, setMoving] = useState<{ i: number; by: number; before: number | null; edge: number | null } | null>(null);
  /** What a drag is doing where the pointer is: the place it would stand before, or the beat its edge is at. */
  const placed = (e: ReactPointerEvent): typeof moving => {
    const d = drag.current!, s = list[d.i]!, by = e.clientX - d.x;
    if (d.edge) {
      const beat = Math.round((s.from + by / bw) / perBar) * perBar;
      return { i: d.i, by, before: null, edge: Math.max((list[d.i - 1]?.from ?? 0) + perBar, Math.min(s.to - perBar, beat)) };
    }
    const x = (e.clientX - row.current!.getBoundingClientRect().left) / bw;
    const before = list.filter((o) => (o.from + o.to) / 2 < x).length;
    return { i: d.i, by, before: before === d.i || before === d.i + 1 ? null : before, edge: null };
  };
  const down = (e: ReactPointerEvent<HTMLElement>, i: number, edge: boolean) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget.closest('.studio-section') as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { i, x: e.clientX, edge, moved: false };
  };
  const over = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.abs(e.clientX - d.x) < 5)) return;
    d.moved = true;
    setMoving(placed(e));
  };
  const up = (e: ReactPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setMoving(null);
    if (!d) return;
    if (!d.moved) { onJump(d.i); return; }
    drag.current = d;
    const to = placed(e);
    drag.current = null;
    if (to?.edge !== null && to?.edge !== undefined) { if (Math.abs(to.edge - list[d.i]!.from) > 1e-6) onEdge(d.i, to.edge); } else if (to && to.before !== null) onMove(d.i, to.before);
  };
  const total = list[list.length - 1]!.to;
  const spot = moving?.before !== null && moving?.before !== undefined ? (list[moving.before]?.from ?? total) : null;
  return (
    <div ref={row} className="studio-sections" role="group" aria-label="Sections" style={{ width: total * bw }}>
      {list.map((s, i) => {
        const name = sectionName(list, i), long = sectionLength(s, perBar), mine = moving?.i === i;
        const from = mine && moving.edge !== null ? moving.edge : s.from, to = moving?.i === i + 1 && moving.edge !== null ? moving.edge : s.to;
        const width = (to - from) * bw - 3;
        const touched = !!changed?.some((c) => c.from < s.to - 1e-6 && c.to > s.from + 1e-6);
        return (
          <div key={`${i}:${s.from}`} className="studio-section" role="button" tabIndex={0} aria-label={`${name}, ${long}`} aria-current={i === at || undefined}
            title={`${name}, ${long}. Press to go there, drag to move it with all that is in it, double-click to name it`}
            data-moving={(mine && moving.edge === null) || undefined} data-changed={touched || undefined}
            style={{ left: from * bw + 1.5, width, translate: mine && moving.edge === null ? `${moving.by}px` : undefined }}
            onPointerDown={(e) => { if (naming !== i) down(e, i, false); }} onPointerMove={over} onPointerUp={up} onPointerCancel={() => { drag.current = null; setMoving(null); }}
            onDoubleClick={() => onNaming(i)}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onMenu(i, e.clientX, e.clientY); }}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === 'Enter' || e.key === ' ') onJump(i);
              else if (e.key === 'F2') onNaming(i);
              else if (e.key === 'Delete' || e.key === 'Backspace') onKey(i, 'delete');
              else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) onKey(i, e.key === 'ArrowLeft' ? 'left' : 'right');
              else return;
              e.preventDefault(); e.stopPropagation();
            }}>
            {shape && <Loudness shape={shape} from={s.from} to={s.to} />}
            {touched && was && <Loudness shape={was} from={s.from} to={s.to} before />}
            {i > 0 && <span className="studio-section-edge" onPointerDown={(e) => down(e, i, true)} title="Drag to change where it starts" />}
            {naming === i
              ? <input className="studio-section-naming" aria-label="Section name" defaultValue={s.name} maxLength={40} autoFocus onFocus={(e) => e.currentTarget.select()}
                  onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = s.name; e.currentTarget.blur(); } }}
                  onBlur={(e) => { onNaming(null); if (e.currentTarget.value.trim() !== s.name) onRename(i, e.currentTarget.value); }} />
              : <span className="studio-section-name">{name}</span>}
            {width > name.length * 8 + 72 && naming !== i && <span className="studio-section-long">{long}</span>}
          </div>
        );
      })}
      {spot !== null && <span className="studio-section-spot" aria-hidden="true" style={{ left: spot * bw }} />}
      <button type="button" className="studio-section-add" aria-label="Add a section" title="Add a section" style={{ left: total * bw + 3 }} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onAdd(r.left, r.bottom + 4); }}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 5v10M5 10h10" /></svg>
      </button>
    </div>
  );
});
