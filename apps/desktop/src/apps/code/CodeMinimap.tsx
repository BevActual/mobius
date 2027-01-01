import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { MAP_CHAR, MAP_ROW, MAP_WIDTH, dragTo, inkOf, jumpTo, mapPlace, type MapView } from './code-minimap';
import type { Token, TokenKind } from './code-view';

const KINDS: TokenKind[] = ['plain', 'kw', 'type', 'fn', 'str', 'num', 'com', 'b1', 'b2', 'b3', 'param', 'prop', 'const'];
const LEFT = 4;
const COLUMNS = Math.floor((MAP_WIDTH - LEFT) / MAP_CHAR);

/** The file drawn small beside the editor, as code-minimap.ts places it. Click to go there, or drag the part in view. */
export function CodeMinimap({ view, rows, colour, tab, found, onScroll }: {
  view: MapView;
  /** The line on each row of the editor (a wrapped line holds several, a folded one none). */
  rows: readonly number[];
  /** The colours of the file's lines from the start to `last`. */
  colour: (last: number) => readonly (readonly Token[])[];
  tab: number;
  /** Lines with a found word, tinted. */
  found: ReadonlySet<number>;
  onScroll: (top: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const read = () => setHeight(el.clientHeight);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // The theme's colours, read again when it changes (chosen in Mobius, or by the computer going dark).
  const [theme, setTheme] = useState(0);
  useEffect(() => {
    const again = () => setTheme((n) => n + 1);
    const watch = new MutationObserver(again);
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    dark.addEventListener('change', again);
    return () => { watch.disconnect(); dark.removeEventListener('change', again); };
  }, []);
  const inks = useRef<{ theme: number; of: Map<string, string> } | null>(null);
  const place = mapPlace(view, height);
  const firstRow = Math.floor(place.first);
  const lastRow = Math.min(rows.length - 1, Math.ceil(place.first + height / MAP_ROW));
  const lines = useMemo(() => colour(rows[lastRow] ?? 0), [colour, rows, lastRow]);
  useLayoutEffect(() => {
    const c = canvas.current;
    const pen = c?.getContext('2d');
    if (!c || !pen || height === 0 || !probe.current) return undefined;
    if (inks.current?.theme !== theme) {
      const of = new Map<string, string>();
      for (const span of probe.current.children) of.set((span as HTMLElement).dataset.kind ?? '', getComputedStyle(span).color);
      inks.current = { theme, of };
    }
    const colours = inks.current.of;
    const frame = requestAnimationFrame(() => {
      const scale = window.devicePixelRatio || 1;
      const w = Math.round(MAP_WIDTH * scale);
      const h = Math.round(height * scale);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, MAP_WIDTH, height);
      for (let r = firstRow; r <= lastRow; r += 1) {
        const line = rows[r]!;
        const y = (r - place.first) * MAP_ROW;
        if (found.has(line)) { pen.globalAlpha = 0.45; pen.fillStyle = colours.get('found') ?? ''; pen.fillRect(0, y, MAP_WIDTH, MAP_ROW); }
        // The rows a wrapped line goes on to are left clear.
        if (r > 0 && rows[r - 1] === line) continue;
        pen.globalAlpha = 0.6;
        for (const { from, to, k } of inkOf(lines[line] ?? [], tab, COLUMNS)) {
          pen.fillStyle = colours.get(k) ?? '';
          pen.fillRect(LEFT + from * MAP_CHAR, y, (to - from) * MAP_CHAR, MAP_ROW * 0.75);
        }
      }
      pen.globalAlpha = 1;
    });
    return () => cancelAnimationFrame(frame);
  }, [lines, rows, firstRow, lastRow, place.first, height, tab, found, theme]);

  const drag = useRef<{ y: number; top: number } | null>(null);
  const live = useRef(view);
  live.current = view;
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const inside = y >= place.sliderTop && y <= place.sliderTop + place.sliderHeight;
    const top = inside ? view.top : jumpTo(view, height, y);
    if (!inside) onScroll(top);
    drag.current = { y: e.clientY, top };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current) onScroll(dragTo(live.current, height, drag.current.top, e.clientY - drag.current.y));
  };
  const up = () => { drag.current = null; };
  return (
    // The keyboard scrolls the editor itself, so the map is the pointer's alone.
    <div ref={box} className="ed-map" aria-hidden="true" title="The whole file: click to go there, drag to scroll" style={{ width: MAP_WIDTH }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <canvas ref={canvas} style={{ width: MAP_WIDTH, height }} />
      <div className="ed-map-view" style={{ top: place.sliderTop, height: place.sliderHeight }} />
      <span ref={probe} className="ed-map-inks">{KINDS.map((k) => <span key={k} data-kind={k} className={`tok-${k}`} />)}<span data-kind="found" className="ed-map-found" /></span>
    </div>
  );
}
