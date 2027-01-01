/** The preview's Paint app: one picture of two layers drawn when first asked for, and pictures kept in memory while it is open. */
import type { PaintDoc, PaintHeard, PaintLayerData } from '@mobius/shared';
import { readAnimation } from '../apps/paint/paint-animation';

const PICTURES = new Map<string, { doc: PaintDoc; modified: number }>();
const png = (c: HTMLCanvasElement) => c.toDataURL('image/png').replace(/^data:[^,]*,/, '');
function layer(name: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, more: Partial<PaintLayerData> = {}): PaintLayerData {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  return { name, x: 0, y: 0, opacity: 1, visible: true, blend: 'src-over', data: png(c), ...more };
}
/** "Harbour study": a warm wash on paper with loose ink lines over it. */
function sample(): void {
  if (PICTURES.size) return;
  const w = 1600, h = 1000;
  const wash = layer('Wash', w, h, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#f3c98b'); sky.addColorStop(0.55, '#e88a5c'); sky.addColorStop(1, '#5b6f8f');
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255, 240, 200, 0.9)'; g.beginPath(); g.arc(w * 0.68, h * 0.42, 90, 0, Math.PI * 2); g.fill();
  });
  const ink = layer('Ink', w, h, (g) => {
    g.strokeStyle = '#1f2430'; g.lineCap = 'round'; g.lineJoin = 'round';
    g.lineWidth = 6; g.beginPath(); g.moveTo(0, h * 0.7);
    for (let x = 0; x <= w; x += 40) g.lineTo(x, h * 0.7 + Math.sin(x / 90) * 10);
    g.stroke();
    g.lineWidth = 4;
    for (const [x, tall] of [[300, 260], [380, 200], [1150, 300]] as const) { g.beginPath(); g.moveTo(x, h * 0.7); g.lineTo(x, h * 0.7 - tall); g.stroke(); }
    g.lineWidth = 3; g.beginPath(); g.moveTo(240, h * 0.7 - 40); g.quadraticCurveTo(340, h * 0.7 + 30, 460, h * 0.7 - 40); g.stroke();
  }, { blend: 'multiply' });
  PICTURES.set('Harbour study', { doc: { width: w, height: h, layers: [ink, wash] }, modified: Date.now() - 86_400_000 });
}
const fresh = (name: string) => { let chosen = name.trim() || 'Untitled picture'; for (let n = 2; PICTURES.has(chosen); n++) chosen = `${name.trim()} ${n}`; return chosen; };

/** A 16-bit one-channel WAV as the app hears it, near enough for the preview: its shape, with a beat every half second. */
function heardHere(data: string): PaintHeard {
  const b = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), v = new DataView(b.buffer), rate = v.getUint32(24, true), n = (b.length - 44) / 2, per = Math.floor(rate / 60);
  const heights = Array.from({ length: Math.floor(n / per) }, (_, i) => { let most = 0; for (let j = i * per; j < (i + 1) * per; j++) most = Math.max(most, Math.abs(v.getInt16(44 + j * 2, true))); return Math.round((most / 32768) * 100); });
  const beats = Array.from({ length: Math.ceil((n / rate) * 2) }, (_, i) => i / 2);
  return { seconds: n / rate, rate: 60, heights, beats, bars: beats.filter((_, i) => i % 4 === 0), voice: false };
}
/** How long an animation is, as the app's own list says it. */
function secondsOf(doc: PaintDoc): { animation?: number; sound?: boolean } {
  const how = readAnimation(doc.animation);
  return how ? { animation: Math.max(1, how.settings.length ?? 0, ...doc.layers.map((l) => (l.cel ? l.cel.at + l.cel.hold - 1 : 0))) / how.settings.fps, ...(doc.sounds?.length ? { sound: true } : {}) } : {};
}

export const PREVIEW_PAINT: Record<string, (...args: never[]) => unknown> = {
  'paint.list': () => { sample(); return [...PICTURES].sort((a, b) => b[1].modified - a[1].modified).map(([name, p]) => ({ name, modified: p.modified, width: p.doc.width, height: p.doc.height, ...secondsOf(p.doc) })); },
  'paint.freshName': ((name: string) => ({ name: fresh(name) })) as never,
  'paint.read': ((name: string) => { sample(); const p = PICTURES.get(name); return p ? { name, width: p.doc.width, height: p.doc.height, modified: p.modified, layers: p.doc.layers, ...(p.doc.source ? { source: p.doc.source } : {}), ...(p.doc.savedTo ? { savedTo: p.doc.savedTo } : {}), ...(p.doc.sounds ? { sounds: p.doc.sounds.map(({ data, ...x }) => ({ ...x, bytes: data?.length ?? 0 })) } : {}), ...(p.doc.animation ? { animation: p.doc.animation } : {}) } : { ok: false, message: 'that picture is not there' }; }) as never,
  'paint.hear': ((_file: string, data: string) => { const h = heardHere(data); return h; }) as never,
  'paint.sound': ((name: string, id: string) => { const d = PICTURES.get(name)?.doc.sounds?.find((x) => x.id === id)?.data; return d ? { ...heardHere(d), data: d } : { ok: false, message: 'that sound is not there' }; }) as never,
  'paint.soundData': ((name: string, id: string) => { const d = PICTURES.get(name)?.doc.sounds?.find((x) => x.id === id)?.data; return d ? { data: d } : { ok: false, message: 'that sound is not there' }; }) as never,
  'paint.thumbnail': ((name: string) => { const p = PICTURES.get(name); return p ? { data: p.doc.thumbnail ?? p.doc.merged ?? p.doc.layers[p.doc.layers.length - 1]!.data } : { ok: false, message: 'that picture is not there' }; }) as never,
  'paint.save': ((name: string, doc: PaintDoc) => { const was = PICTURES.get(name)?.doc.sounds; if (doc.sounds) doc = { ...doc, sounds: doc.sounds.map((x) => (x.data ? x : { ...x, data: was?.find((y) => y.id === x.id)?.data ?? '' })) }; const modified = Date.now(); PICTURES.set(name, { doc, modified }); return { name, modified }; }) as never,
  'paint.rename': ((name: string, to: string) => { const p = PICTURES.get(name); if (!p) return { ok: false, message: 'that picture is not there' }; PICTURES.delete(name); PICTURES.set(to, p); return { name: to }; }) as never,
  'paint.delete': ((name: string) => { PICTURES.delete(name); return { ok: true }; }) as never,
  'paint.recover': ((name: string) => ({ ok: false, message: `${name} cannot come back in the preview` })) as never,
  'paint.export': ((file: string) => ({ path: `Canvas/${file}` })) as never,
  'paint.saveBack': ((source: string, previous: string | null) => ({ path: previous ?? source.replace(/(\.[^./]+)?$/, '-edit.png') })) as never,
};
