/** The sky over a place at an hour, as one would see it standing there: drag to look round, scroll to look closer. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Spot } from './maps-format';
import { unbroken } from './maps-geo';
import { FACTS, fromSky, IN_THE_SKY, lens, moon, starVector, toSky, turned, turnOf, whereInSky, type BodyId, type Look, type V3 } from './maps-sky';

export interface SkyData { stars: [number, number, number, number, string?][]; constellations: { name: string; means: string; rank: number; at: [number, number]; lines: [number, number][][] }[]; milky: [number, number][][][] }
let loaded: Promise<SkyData> | null = null;
export const skyData = (): Promise<SkyData> => (loaded ??= import('./data/sky.json').then((m) => m.default as unknown as SkyData));
/** Something in the sky that can be chosen: a body, a star with a name, or a constellation. */
export type SkyThing = { is: 'body'; id: BodyId } | { is: 'star'; name: string } | { is: 'constellation'; name: string };
export const sameThing = (a: SkyThing | null, b: SkyThing | null): boolean => !!a && !!b && a.is === b.is && ('id' in a ? a.id === (b as { id?: string }).id : a.name === (b as { name?: string }).name);
export interface SkyLayers { lines: boolean; names: boolean; milky: boolean; ground: boolean }

/** A star's color from how blue or red it is (B-V), kept pale as the eye sees it. */
const tint = (bv: number): string => (bv < 0 ? '#cfdcff' : bv < 0.4 ? '#eef2ff' : bv < 0.8 ? '#fffaf0' : bv < 1.2 ? '#ffe9c9' : '#ffd6ae');
/** How a body is drawn: its size in the picture, on a floor so the small ones can be found. */
const DOT: Partial<Record<BodyId, number>> = { Venus: 4.6, Jupiter: 4.4, Mars: 3.4, Saturn: 3.6, Mercury: 2.8, Uranus: 2, Neptune: 1.8 };
let soft: HTMLCanvasElement | null = null;
/** One patch of soft light. */
function glow(): HTMLCanvasElement {
  if (soft) return soft;
  soft = document.createElement('canvas'); soft.width = soft.height = 64;
  const g = soft.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgb(168 184 228)'); r.addColorStop(0.5, 'rgb(168 184 228 / 0.45)'); r.addColorStop(1, 'rgb(168 184 228 / 0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return soft;
}
/** The Milky Way as patches two and a half degrees apart, each as bright as how many of its outlines it is in. */
export function milkyWay(levels: readonly (readonly (readonly [number, number][])[])[]): { v: V3; light: number }[] {
  // Both its edges go all the way round: closed along the same pole, what is between them is what is left.
  const flat = levels.map((rings) => rings.map((r) => unbroken(r, -90))), out: { v: V3; light: number }[] = [];
  const within = (rings: readonly (readonly [number, number])[][], ra: number, dec: number): boolean => { let odd = false; for (const r of rings) for (const x of [ra - 360, ra, ra + 360]) for (let i = 0, j = r.length - 1; i < r.length; j = i, i += 1) { const a = r[i]!, b = r[j]!; if (a[1] > dec !== b[1] > dec && x < ((b[0] - a[0]) * (dec - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd; } return odd; };
  for (let dec = -88; dec <= 88; dec += 2.5) { const step = 2.5 / Math.cos((dec * Math.PI) / 180); for (let ra = -180; ra < 180; ra += step) { let light = 0; for (const rings of flat) if (within(rings, ra, dec)) light += 1; if (light) out.push({ v: starVector(ra, dec), light }); } }
  return out;
}
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i]! - v) * t)).join(' ')})`;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function SkyView({ at, when, chosen, layers, look, onLook, onChoose }: { at: Spot; when: Date; chosen: SkyThing | null; layers: SkyLayers; look: Look; onLook: (l: Look) => void; onChoose: (t: SkyThing | null) => void }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), [size, setSize] = useState({ w: 0, h: 0 }), [data, setData] = useState<SkyData | null>(null);
  useEffect(() => { let on = true; void skyData().then((d) => { if (on) setData(d); }); return () => { on = false; }; }, []);
  useEffect(() => { const o = new ResizeObserver(([e]) => setSize({ w: Math.round(e!.contentRect.width), h: Math.round(e!.contentRect.height) })); o.observe(box.current!); return () => o.disconnect(); }, []);
  const still = useMemo(() => data && {
    stars: data.stars.map((s) => ({ v: starVector(s[0], s[1]), mag: s[2], color: tint(s[3]), name: s[4] })),
    constellations: data.constellations.map((c) => ({ ...c, v: starVector(...c.at), lines: c.lines.map((l) => l.map((p) => starVector(...p))) })),
    milky: milkyWay(data.milky),
  }, [data]);
  /** Where each thing was last drawn, for pressing it. */
  const drawn = useRef<{ x: number; y: number; r: number; thing: SkyThing }[]>([]);
  const now = useMemo(() => {
    const turn = turnOf(at, when), bodies = IN_THE_SKY.map((id) => ({ id, ...whereInSky(id, at, when) }));
    return { turn, bodies, sun: bodies[0]!.alt, moon: moon(when) };
  }, [at, when]);

  useEffect(() => {
    const el = canvas.current, { w, h } = size;
    if (!el || !w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (el.width !== w * dpr) el.width = w * dpr;
    if (el.height !== h * dpr) el.height = h * dpr;
    const g = el.getContext('2d')!, l = lens(look, w, h), marks: typeof drawn.current = [];
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Night, dusk and day, by how high the Sun is: stars go out as it comes up.
    const day = clamp((now.sun + 6) / 10, 0, 1), dusk = clamp((now.sun + 16) / 12, 0, 1), dark = 1 - clamp((now.sun + 14) / 13, 0, 1);
    const top = mix([5, 9, 24], [66, 128, 196], day), low = mix(dusk > 0 ? [24 + 60 * dusk, 36 + 34 * dusk, 74 + 16 * dusk] : [24, 36, 74], [168, 205, 232], day);
    const horizon = l.to(fromSky({ az: look.az, alt: 0 })) ?? [w / 2, h], zenith = l.to(fromSky({ az: look.az, alt: Math.min(89, look.alt + look.fov / 2) })) ?? [w / 2, 0];
    const wash = g.createLinearGradient(0, Math.min(zenith[1], h), 0, clamp(horizon[1], 1, h * 2));
    wash.addColorStop(0, top); wash.addColorStop(1, low);
    g.fillStyle = wash; g.fillRect(0, 0, w, h);
    const to = (v: V3) => l.to(turned(now.turn, v));
    const path = (points: V3[], close: boolean) => { let pen = false, last: [number, number] | null = null; g.beginPath(); for (const v of points) { const p = to(v); if (!p || (last && Math.hypot(p[0] - last[0], p[1] - last[1]) > w * 1.5)) { pen = false; last = p; continue; } if (pen) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); pen = true; last = p; } if (close) g.closePath(); };
    const text = (words: string, x: number, y: number, color: string, font: string, spaced = 0, align: CanvasTextAlign = 'left') => { g.font = font; g.fillStyle = color; g.textAlign = align; g.letterSpacing = `${spaced}px`; g.fillText(words, x, y); g.letterSpacing = '0px'; };
    const FONT = "'Inter Variable', Inter, sans-serif";
    if (still) {
      if (layers.milky && dark > 0.05) {
        // Soft light laid side by side: its outlines go all round the sky, behind one's back too, so they can't be filled as they are.
        const wide = (l.size * Math.PI) / 180 * 7.5;
        g.globalCompositeOperation = 'lighter';
        for (const m of still.milky) { const p = to(m.v); if (!p || p[0] < -wide || p[1] < -wide || p[0] > w + wide || p[1] > h + wide) continue; g.globalAlpha = 0.034 * m.light * dark; g.drawImage(glow(), p[0] - wide / 2, p[1] - wide / 2, wide, wide); }
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      }
      if (layers.lines && dark > 0.02) { g.lineWidth = 1; for (const c of still.constellations) { const mine = chosen?.is === 'constellation' && chosen.name === c.name; g.strokeStyle = `rgb(150 178 240 / ${(mine ? 0.95 : 0.3) * dark})`; for (const line of c.lines) { path(line, false); g.stroke(); } } }
      const faintest = 5.3 + clamp((70 - look.fov) / 30, -0.5, 1.6), bigger = clamp(Math.sqrt(70 / look.fov), 0.9, 1.8), words: (() => void)[] = [];
      for (const s of still.stars) {
        if (s.mag > faintest) break;
        const p = to(s.v);
        if (!p || p[0] < -5 || p[1] < -5 || p[0] > w + 5 || p[1] > h + 5) continue;
        const r = Math.max(0.55, (3.9 - 0.6 * s.mag) * bigger), seen = clamp(dark * 1.25 - Math.max(0, s.mag) * (1 - dark) * 0.5, 0, 1);
        if (seen <= 0) continue;
        g.globalAlpha = seen * clamp(1.15 - s.mag * 0.12, 0.35, 1); g.fillStyle = s.color;
        g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill();
        g.globalAlpha = 1;
        if (s.name) { const mine = chosen?.is === 'star' && chosen.name === s.name; marks.push({ x: p[0], y: p[1], r: 10, thing: { is: 'star', name: s.name } }); if (mine) { g.strokeStyle = '#fff'; g.lineWidth = 1.2; g.beginPath(); g.arc(p[0], p[1], 11, 0, 7); g.stroke(); } if (mine || (layers.names && s.mag < 1.65 + clamp((60 - look.fov) / 14, 0, 3))) words.push(() => text(s.name!, p[0] + r + 6, p[1] + 4, `rgb(226 232 247 / ${mine ? 1 : 0.85 * dark})`, `${mine ? 600 : 450} 12px ${FONT}`)); }
      }
      for (const w2 of words) w2();
      if (layers.names && dark > 0.1) for (const c of still.constellations) {
        const mine = chosen?.is === 'constellation' && chosen.name === c.name;
        if (!mine && c.rank > (look.fov > 80 ? 1 : look.fov > 45 ? 2 : 3)) continue;
        const p = to(c.v); if (!p) continue;
        marks.push({ x: p[0], y: p[1], r: 24, thing: { is: 'constellation', name: c.name } });
        text(c.name, p[0], p[1], `rgb(150 178 240 / ${(mine ? 1 : 0.72) * dark})`, `${mine ? 600 : 450} 12px ${FONT}`, 1.6, 'center');
      }
    }
    for (const b of now.bodies) {
      const v = fromSky(b), p = l.to(v);
      if (!p || p[0] < -80 || p[1] < -80 || p[0] > w + 80 || p[1] > h + 80) continue;
      const mine = chosen?.is === 'body' && chosen.id === b.id, faint = b.id === 'Uranus' || b.id === 'Neptune';
      // The Sun and the Moon are half a degree wide. That is drawn as it is once one looks closely, and larger before.
      const r = b.id === 'Sun' || b.id === 'Moon' ? Math.max(b.id === 'Sun' ? 15 : 12, (l.size * Math.PI) / 360 / 2) : DOT[b.id]! * clamp(Math.sqrt(70 / look.fov), 1, 1.8);
      if (b.id === 'Sun') { const glow = g.createRadialGradient(p[0], p[1], r * 0.6, p[0], p[1], r * 7); glow.addColorStop(0, 'rgb(255 236 180 / 0.85)'); glow.addColorStop(0.25, 'rgb(255 214 130 / 0.3)'); glow.addColorStop(1, 'rgb(255 200 110 / 0)'); g.fillStyle = glow; g.beginPath(); g.arc(p[0], p[1], r * 7, 0, 7); g.fill(); g.fillStyle = '#fff6dc'; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); }
      else if (b.id === 'Moon') {
        // Its lit side faces the Sun, wherever that is.
        const s = l.to(fromSky(now.bodies[0]!)), a = s ? Math.atan2(s[1] - p[1], s[0] - p[0]) : Math.PI / 2;
        g.save(); g.translate(p[0], p[1]); g.rotate(a);
        g.fillStyle = mix([44, 50, 68], [150, 190, 222], day); g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
        const lit = now.moon.lit; g.fillStyle = '#f4f1e6'; g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); g.ellipse(0, 0, Math.abs(1 - 2 * lit) * r, r, 0, Math.PI / 2, -Math.PI / 2, lit < 0.5); g.fill(); g.restore();
      } else { g.globalAlpha = faint ? dark : clamp(dark + 0.25, 0, 1); g.fillStyle = FACTS[b.id].colors[0]; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); g.globalAlpha = 1; }
      if (faint && !mine && (dark < 0.5 || look.fov > 60)) continue;
      marks.push({ x: p[0], y: p[1], r: Math.max(14, r), thing: { is: 'body', id: b.id } });
      if (mine) { g.strokeStyle = 'rgb(255 255 255 / 0.9)'; g.lineWidth = 1.4; g.beginPath(); g.arc(p[0], p[1], r + 7, 0, 7); g.stroke(); }
      if (layers.names || mine) text(b.id, p[0] + r + (mine ? 13 : 7), p[1] + 4, day > 0.5 ? '#ffffff' : '#ffe9b8', `600 12.500px ${FONT}`);
    }
    // The ground, with a soft edge and the ways round it.
    if (layers.ground) {
      const edge: [number, number][] = [];
      for (let d = -120; d <= 120; d += 3) { const p = l.to(fromSky({ az: look.az + d, alt: 0.5 + 0.7 * Math.sin((look.az + d) * 0.21) + 0.5 * Math.sin((look.az + d) * 0.093 + 1) })); if (p) edge.push(p); }
      const down = l.to(fromSky({ az: look.az, alt: -1 })), up = l.to(fromSky({ az: look.az, alt: 1 }));
      if (edge.length > 2 && down && up) {
        g.fillStyle = mix([4, 6, 12], [74, 92, 84], day);
        g.beginPath(); edge.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
        // Looking down past the edge the ground is all round, so it is closed far outside the picture.
        const last = edge.at(-1)!, first = edge[0]!, far = 4 * (w + h);
        g.lineTo(last[0] + far, last[1] + (last[1] > first[1] ? 0 : 0)); g.lineTo(last[0] + far, far); g.lineTo(first[0] - far, far); g.lineTo(first[0] - far, first[1]); g.closePath(); g.fill();
      }
      for (const [name, az] of [['North', 0], ['Northeast', 45], ['East', 90], ['Southeast', 135], ['South', 180], ['Southwest', 225], ['West', 270], ['Northwest', 315]] as const) { const p = l.to(fromSky({ az, alt: -2.6 })); if (p) text(name, p[0], p[1] + 8, `rgb(220 226 240 / ${az % 90 ? 0.55 : 0.85})`, `${az % 90 ? 450 : 600} 12px ${FONT}`, 0, 'center'); }
    }
    drawn.current = marks;
  }, [size, look, now, still, layers, chosen]);

  const drag = useRef<{ x: number; y: number; moved: boolean; id: number } | null>(null);
  const turnBy = (dx: number, dy: number) => { const l = lens(look, size.w, size.h), px = 180 / Math.PI / l.size; onLook({ ...look, az: (look.az - (dx * px) / Math.max(0.25, Math.cos((look.alt * Math.PI) / 180)) + 360) % 360, alt: clamp(look.alt + dy * px, -15, 89) }); };
  const near = (x: number, y: number) => drawn.current.map((m) => ({ m, d: Math.hypot(m.x - x, m.y - y) - m.r })).filter((c) => c.d < 6).sort((a, b) => (a.m.thing.is === 'constellation' ? 50 : 0) + a.d - ((b.m.thing.is === 'constellation' ? 50 : 0) + b.d))[0]?.m.thing ?? null;
  const live = useRef({ look, onLook });
  live.current = { look, onLook };
  useEffect(() => {
    const el = canvas.current!;
    const wheel = (e: WheelEvent) => { e.preventDefault(); const { look: k, onLook: go } = live.current; go({ ...k, fov: clamp(k.fov * Math.exp(clamp(e.deltaY, -120, 120) * 0.0022), 4, 130) }); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  return (
    <div ref={box} className="maps-space">
      <canvas ref={canvas} tabIndex={0} role="application" aria-label={`The sky, facing ${Math.round(look.az)}°. Arrow keys look round, plus and minus look closer.`}
        onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId }; }}
        onPointerMove={(e) => { const d = drag.current; if (!d) { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.cursor = near(e.clientX - r.left, e.clientY - r.top) ? 'pointer' : 'grab'; return; } const dx = e.clientX - d.x, dy = e.clientY - d.y; if (!d.moved && Math.hypot(dx, dy) < 4) return; d.moved = true; d.x = e.clientX; d.y = e.clientY; turnBy(dx, dy); }}
        onPointerUp={(e) => { const d = drag.current; drag.current = null; if (!d || d.moved) return; const r = e.currentTarget.getBoundingClientRect(); onChoose(near(e.clientX - r.left, e.clientY - r.top)); }}
        onPointerCancel={() => { drag.current = null; }}
        onKeyDown={(e) => { const by = look.fov / 8, k = e.key; const to = k === 'ArrowLeft' ? { az: (look.az - by + 360) % 360 } : k === 'ArrowRight' ? { az: (look.az + by) % 360 } : k === 'ArrowUp' ? { alt: Math.min(89, look.alt + by) } : k === 'ArrowDown' ? { alt: Math.max(-15, look.alt - by) } : k === '+' || k === '=' ? { fov: Math.max(4, look.fov / 1.25) } : k === '-' ? { fov: Math.min(130, look.fov * 1.25) } : null; if (to && !e.ctrlKey && !e.metaKey) { e.preventDefault(); onLook({ ...look, ...to }); } }} />
    </div>
  );
}
/** Where a thing stands now, to turn to it. */
export function placeOf(thing: SkyThing, data: SkyData | null, at: Spot, when: Date): { az: number; alt: number } | null {
  if (thing.is === 'body') return thing.id === 'Earth' ? null : whereInSky(thing.id, at, when);
  const p = thing.is === 'star' ? data?.stars.find((s) => s[4] === thing.name) : data?.constellations.find((c) => c.name === thing.name)?.at;
  return p ? toSky(turned(turnOf(at, when), starVector(p[0], p[1]))) : null;
}
