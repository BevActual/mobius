/** The Sun and its planets, each where it is at the hour. Their order and angles are true; the distances are drawn even unless asked for as they are. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { FACTS, moonsOfJupiter, orbit, PLANETS, ringTilt, roundTheSun, type BodyId } from './maps-sky';

export interface PlanetLayers { orbits: boolean; names: boolean; real: boolean }
/** Where the picture stands: the middle in its own measure (Neptune's ring is 1 away), and how much closer than all of it. */
export interface Orrery { x: number; y: number; zoom: number }
export const WHOLE: Orrery = { x: 0, y: 0, zoom: 1 };
const TILT = 0.62;
const SIZE: Partial<Record<BodyId, number>> = { Sun: 26, Mercury: 5, Venus: 7.5, Earth: 8, Mars: 6.5, Jupiter: 19, Saturn: 15.5, Uranus: 11, Neptune: 10.5 };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** How far out a distance is drawn: even steps from one planet to the next, or true. */
const STEPS = [0.387, 0.723, 1, 1.524, 5.203, 9.537, 19.19, 30.07];
export function outTo(au: number, real: boolean): number {
  if (real) return au / 30.07;
  const i = STEPS.findIndex((s) => au <= s), at = (n: number) => 0.14 + (0.86 * n) / 7;
  if (i === 0) return (au / STEPS[0]!) * at(0);
  if (i < 0) return at(7) * (au / STEPS[7]!);
  return at(i - 1) + ((au - STEPS[i - 1]!) / (STEPS[i]! - STEPS[i - 1]!)) * (at(i) - at(i - 1));
}
/** A planet in the picture's own measure. */
export function placeIn(id: BodyId, when: Date, real: boolean): { x: number; y: number } {
  if (id === 'Sun') return { x: 0, y: 0 };
  const p = roundTheSun(id, when), flat = Math.hypot(p.x, p.y), r = outTo(p.r, real);
  return { x: (p.x / flat) * r, y: -(p.y / flat) * r * TILT };
}
/** A ball lit from one side, with the bands or the rings it is known by. */
export function drawPlanet(g: CanvasRenderingContext2D, id: BodyId, x: number, y: number, r: number, light: number, tilt = 0.25): void {
  const [pale, mid, deep] = FACTS[id].colors, lx = Math.cos(light), ly = Math.sin(light);
  const rings = (front: boolean) => { g.save(); g.translate(x, y); g.rotate(-0.06); g.lineWidth = r * 0.34; g.strokeStyle = 'rgb(214 196 148 / 0.75)'; g.beginPath(); g.ellipse(0, 0, r * 1.95, Math.max(0.6, r * 1.95 * Math.abs(tilt)), 0, front ? 0 : Math.PI, front ? Math.PI : 2 * Math.PI); g.stroke(); g.lineWidth = r * 0.05; g.strokeStyle = 'rgb(30 28 24 / 0.55)'; g.beginPath(); g.ellipse(0, 0, r * 1.98, Math.max(0.6, r * 1.98 * Math.abs(tilt)), 0, front ? 0 : Math.PI, front ? Math.PI : 2 * Math.PI); g.stroke(); g.restore(); };
  if (id === 'Saturn') rings(false);
  g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.clip();
  g.fillStyle = mid; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  if ((id === 'Jupiter' || id === 'Saturn') && r > 8) { const bands = id === 'Jupiter' ? [-0.72, -0.42, -0.12, 0.2, 0.5, 0.78] : [-0.5, -0.1, 0.35]; for (const [i, b] of bands.entries()) { g.fillStyle = i % 2 ? pale : deep; g.globalAlpha = id === 'Jupiter' ? 0.42 : 0.2; g.fillRect(x - r, y + b * r, 2 * r, r * (i % 2 ? 0.15 : 0.11)); } g.globalAlpha = 1; if (id === 'Jupiter' && r > 24) { g.fillStyle = '#b9603f'; g.globalAlpha = 0.7; g.beginPath(); g.ellipse(x + r * 0.34, y + r * 0.31, r * 0.17, r * 0.09, 0, 0, 7); g.fill(); g.globalAlpha = 1; } }
  const shade = g.createRadialGradient(x + lx * r * 0.55, y + ly * r * 0.55, r * 0.1, x + lx * r * 0.2, y + ly * r * 0.2, r * 1.35);
  shade.addColorStop(0, `${pale}b0`); shade.addColorStop(0.45, `${mid}00`); shade.addColorStop(0.8, '#00000073'); shade.addColorStop(1, '#000000c8');
  g.fillStyle = shade; g.fillRect(x - r, y - r, 2 * r, 2 * r); g.restore();
  if (id === 'Saturn') rings(true);
}

export function PlanetsView({ when, chosen, layers, at, onAt, onChoose, onEarth }: { when: Date; chosen: BodyId | null; layers: PlanetLayers; at: Orrery; onAt: (o: Orrery) => void; onChoose: (id: BodyId | null) => void; /** Come so close to the Earth that it is the map again. */ onEarth: () => void }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => { const o = new ResizeObserver(([e]) => setSize({ w: Math.round(e!.contentRect.width), h: Math.round(e!.contentRect.height) })); o.observe(box.current!); return () => o.disconnect(); }, []);
  // A planet's way changes over centuries: worked out once for the year.
  const year = when.getUTCFullYear(), ways = useMemo(() => PLANETS.map((id) => ({ id, points: orbit(id, new Date(Date.UTC(year, 6, 1))) })), [year]);
  const stars = useMemo(() => Array.from({ length: 260 }, (_, i) => { const a = Math.sin(i * 127.1) * 43758.5453, b = Math.sin(i * 311.7) * 24634.6345; return [a - Math.floor(a), b - Math.floor(b), 0.15 + 0.5 * ((i * 37) % 10) / 10] as const; }), []);
  const base = Math.min(size.w / 2.15, size.h / (2.35 * TILT)), k = base * at.zoom;
  const grown = clamp(at.zoom ** 0.55, 1, 9);
  const spots = useMemo(() => (['Sun', ...PLANETS] as BodyId[]).map((id) => { const p = placeIn(id, when, layers.real); return { id, ...p }; }), [when, layers.real]);
  const screen = (p: { x: number; y: number }): [number, number] => [size.w / 2 + (p.x - at.x) * k, size.h / 2 + 8 + (p.y - at.y) * k];
  useEffect(() => {
    const el = canvas.current, { w, h } = size;
    if (!el || !w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (el.width !== w * dpr) el.width = w * dpr;
    if (el.height !== h * dpr) el.height = h * dpr;
    const g = el.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#07080c'; g.fillRect(0, 0, w, h);
    for (const [x, y, a] of stars) { g.fillStyle = `rgb(220 228 255 / ${a})`; g.fillRect(x * w, y * h, 1.2, 1.2); }
    if (layers.orbits) for (const o of ways) {
      g.beginPath();
      o.points.forEach((p, i) => { const flat = Math.hypot(p.x, p.y), r = outTo(flat, layers.real), [x, y] = screen({ x: (p.x / flat) * r, y: -(p.y / flat) * r * TILT }); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.closePath(); g.strokeStyle = o.id === chosen ? 'rgb(255 255 255 / 0.75)' : 'rgb(190 200 225 / 0.2)'; g.lineWidth = o.id === chosen ? 1.3 : 1; g.stroke();
    }
    const [sx, sy] = screen({ x: 0, y: 0 });
    for (const s of [...spots].sort((a, b) => a.y - b.y)) {
      const [x, y] = screen(s), r = SIZE[s.id]! * grown;
      if (x < -r * 4 || y < -r * 4 || x > w + r * 4 || y > h + r * 4) continue;
      if (s.id === 'Sun') { const glow = g.createRadialGradient(x, y, 0, x, y, r * 2); glow.addColorStop(0, '#fff6d2'); glow.addColorStop(0.35, '#ffd968'); glow.addColorStop(0.6, 'rgb(245 158 40 / 0.5)'); glow.addColorStop(1, 'rgb(245 140 30 / 0)'); g.fillStyle = glow; g.beginPath(); g.arc(x, y, r * 2, 0, 7); g.fill(); }
      else drawPlanet(g, s.id, x, y, r, Math.atan2(sy - y, sx - x), s.id === 'Saturn' ? clamp(Math.abs(ringTilt(when)), 0.06, 0.45) : 0);
      if (s.id === 'Jupiter' && grown > 2.4) for (const m of moonsOfJupiter(when)) { const mx = x + m.x * 2 * r, my = y - m.y * 2 * r; if (m.behind && Math.hypot(mx - x, my - y) < r) continue; g.fillStyle = '#e9e4da'; g.beginPath(); g.arc(mx, my, Math.max(1.6, r * 0.035), 0, 7); g.fill(); if (layers.names) { g.font = "450 11px 'Inter Variable', Inter, sans-serif"; g.textAlign = 'center'; g.fillStyle = 'rgb(222 226 236 / 0.8)'; g.fillText(m.name, mx, my + 16); } }
      if (layers.names || s.id === chosen) { g.font = `${s.id === chosen ? 650 : 450} 12.500px 'Inter Variable', Inter, sans-serif`; g.textAlign = 'center'; g.fillStyle = s.id === chosen ? '#fff' : 'rgb(222 226 236 / 0.82)'; if (s.id !== 'Sun') g.fillText(s.id, x, y + r + 19); }
    }
  }, [size, at, spots, ways, layers, chosen, when]); // eslint-disable-line react-hooks/exhaustive-deps

  const near = (x: number, y: number): BodyId | null => spots.map((s) => { const p = screen(s); return { id: s.id, d: Math.hypot(p[0] - x, p[1] - y) - SIZE[s.id]! * grown }; }).filter((c) => c.d < 12).sort((a, b) => a.d - b.d)[0]?.id ?? null;
  const closer = (by: number, x = size.w / 2, y = size.h / 2) => {
    const zoom = clamp(at.zoom * by, 0.6, layers.real ? 400 : 40), px = at.x + (x - size.w / 2) / k, py = at.y + (y - size.h / 2 - 8) / k, f = 1 - at.zoom / zoom;
    const next = { x: at.x + (px - at.x) * f, y: at.y + (py - at.y) * f, zoom };
    const earth = spots.find((s) => s.id === 'Earth')!;
    // Coming in on the Earth ends where the map begins.
    if (by > 1 && zoom >= 22 && !layers.real && Math.hypot(earth.x - next.x, earth.y - next.y) * base * zoom < Math.min(size.w, size.h) / 3) { onEarth(); return; }
    onAt(next);
  };
  const live = useRef(closer);
  live.current = closer;
  useEffect(() => { const el = canvas.current!; const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); live.current(Math.exp(-clamp(e.deltaY, -120, 120) * 0.0024), e.clientX - r.left, e.clientY - r.top); }; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel); }, []);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  return (
    <div ref={box} className="maps-space">
      <canvas ref={canvas} tabIndex={0} role="application" aria-label="The Sun and its planets. Arrow keys move, plus and minus come closer."
        onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, moved: false }; }}
        onPointerMove={(e) => { const d = drag.current; if (!d) { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.cursor = near(e.clientX - r.left, e.clientY - r.top) ? 'pointer' : 'grab'; return; } const dx = e.clientX - d.x, dy = e.clientY - d.y; if (!d.moved && Math.hypot(dx, dy) < 4) return; drag.current = { x: e.clientX, y: e.clientY, moved: true }; onAt({ ...at, x: clamp(at.x - dx / k, -1.4, 1.4), y: clamp(at.y - dy / k, -1.4, 1.4) }); }}
        onPointerUp={(e) => { const d = drag.current; drag.current = null; if (!d || d.moved) return; const r = e.currentTarget.getBoundingClientRect(); onChoose(near(e.clientX - r.left, e.clientY - r.top)); }}
        onPointerCancel={() => { drag.current = null; }}
        onKeyDown={(e) => { const by = 60 / k, s = e.key; if (e.ctrlKey || e.metaKey) return; if (s === '+' || s === '=') { e.preventDefault(); closer(1.3); return; } if (s === '-') { e.preventDefault(); closer(1 / 1.3); return; } const m = s === 'ArrowLeft' ? { x: at.x - by } : s === 'ArrowRight' ? { x: at.x + by } : s === 'ArrowUp' ? { y: at.y - by } : s === 'ArrowDown' ? { y: at.y + by } : null; if (m) { e.preventDefault(); onAt({ ...at, ...m }); } }} />
      {/* The same planets for who can't see or press the picture. */}
      <ul className="maps-spoken" aria-label="Planets">{(['Sun', ...PLANETS] as BodyId[]).map((id) => <li key={id}><button type="button" aria-pressed={id === chosen} onClick={() => onChoose(id)}>{id}</button></li>)}</ul>
    </div>
  );
}
