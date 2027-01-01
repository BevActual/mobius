/** The Earth and its streets, drawn by MapLibre (BSD-3-Clause). It asks the host for each part of the map, so nothing here reaches the web by itself. */
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { addProtocol, Map as MapLibre, Marker, setWorkerUrl, type GeoJSONSource, type MapGeoJSONFeature } from 'maplibre-gl';
import type { Feature, FeatureCollection } from 'geojson';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Place, Spot } from './maps-format';
import { bow, countriesOf, metres, middle, unbroken, type City } from './maps-geo';
import { night } from './maps-sky';
import { mapColors, mapStyle, PRESSED, STREETS, STREETS_FROM } from './maps-style';
import { reach, tileBytes } from './maps-tiles';

setWorkerUrl(workerUrl);
addProtocol(STREETS, async ({ url }) => {
  const [z, x, y] = url.replace(`${STREETS}://`, '').split('/').map(Number) as [number, number, number];
  return { data: (await tileBytes(z, x, y)).buffer };
});

export interface View extends Spot { zoom: number; bearing?: number; pitch?: number }
/** What is under a press: a place the streets name, or only a spot. */
export interface Pressed extends Spot { name?: string; kind?: string; key?: string }
export interface MapPoint extends Spot { key: string; name: string; color: string }
export interface DrawnLine { id: string; points: readonly Spot[]; is: 'line' | 'way' }
export interface EarthApi {
  fly(to: Partial<View>, quick?: boolean): void;
  /** Shows all of these, leaving room for the card at the left. */
  fit(spots: readonly Spot[]): void;
  zoom(by: number): void;
  view(): View;
  /** Things the shown streets name, by their name or their kind. */
  named(words: string): (Pressed & { name: string })[];
}

const PIN = '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 31S2.500 18.800 2.500 11.500a9.500 9.500 0 0 1 19 0C21.500 18.800 12 31 12 31z"/><circle cx="12" cy="11.500" r="3.600"/></svg>';
const kindOf = (f: MapGeoJSONFeature): string => String(f.properties['subclass'] ?? f.properties['class'] ?? '').replace(/_/g, ' ');
const spotOf = (f: MapGeoJSONFeature): Spot | null => (f.geometry.type === 'Point' ? { lon: f.geometry.coordinates[0]!, lat: f.geometry.coordinates[1]! } : null);
const titleOf = (f: MapGeoJSONFeature, lang: string): string => String(f.properties[`name:${lang}`] ?? f.properties[`name_${lang}`] ?? f.properties['name:latin'] ?? f.properties['name'] ?? '');

export function EarthView({ ref, dark, start, places, home, chosen, lines, points, chosenPoint, cities, day, drawing, onView, onPress, onPlace, onPoint, onMove, onOut, onReach }: {
  ref: Ref<EarthApi>; dark: boolean; start: View; places: readonly Place[]; home: (Spot & { name: string }) | undefined; chosen: string | null; lines: readonly DrawnLine[]; points: readonly MapPoint[]; chosenPoint: string | null; cities: readonly City[];
  /** The hour whose night is shown, or null for none. */ day: Date | null; /** A press adds to a line being measured. */ drawing: boolean;
  onView: (v: View) => void; onPress: (p: Pressed) => void; onPlace: (id: string) => void; onPoint: (key: string) => void; onMove: (id: string, to: Spot) => void; /** Zoomed out past the whole Earth. */ onOut: () => void; onReach: (reached: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null), map = useRef<MapLibre | null>(null), pins = useRef(new Map<string, { marker: Marker; at: string }>()), earth = useRef<FeatureCollection | null>(null), named = useRef<FeatureCollection | null>(null);
  const [ready, setReady] = useState(0), [reached, setReached] = useState(true), [failed, setFailed] = useState(false);
  const lang = (navigator.language.split('-')[0] ?? 'en').toLowerCase();
  const now = useRef({ drawing, onView, onPress, onPlace, onPoint, onMove, onOut, onReach });
  now.current = { drawing, onView, onPress, onPlace, onPoint, onMove, onOut, onReach };
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  useEffect(() => {
    let m: MapLibre, out = 0, outAt = 0;
    try {
      m = new MapLibre({ container: box.current!, style: mapStyle(dark, lang, true), center: [start.lon, start.lat], zoom: start.zoom, bearing: start.bearing ?? 0, pitch: start.pitch ?? 0, minZoom: 0.6, maxZoom: 20, maxPitch: 60, attributionControl: false, renderWorldCopies: false, fadeDuration: calm() ? 0 : 200 });
    } catch { setFailed(true); return undefined; }
    map.current = m;
    const canvas = m.getCanvas();
    canvas.setAttribute('aria-label', 'Map. Arrow keys move it, plus and minus zoom.');
    m.on('styleimagemissing', (e: { id: string }) => {
      if (e.id !== 'mobius-spot' || m.hasImage(e.id)) return;
      const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = c.height = 20;
      g.beginPath(); g.arc(10, 10, 5.500, 0, 7); g.fillStyle = '#8a92a0'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
      m.addImage(e.id, g.getImageData(0, 0, 20, 20), { pixelRatio: 2 });
    });
    m.on('style.load', () => setReady((n) => n + 1));
    m.on('error', () => { /* A part that could not be had: said once, below the map. */ });
    const tell = () => { const c = m.getCenter(); now.current.onView({ lat: c.lat, lon: ((c.lng + 540) % 360) - 180, zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch() }); };
    m.on('moveend', tell);
    m.on('zoomend', tell);
    m.on('click', (e) => {
      const spot = { lat: e.lngLat.lat, lon: ((e.lngLat.lng + 540) % 360) - 180 };
      if (now.current.drawing) { now.current.onPress(spot); return; }
      const round: [[number, number], [number, number]] = [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]];
      const point = m.queryRenderedFeatures(round, { layers: ['points'] })[0];
      if (point) { now.current.onPoint(String(point.properties['key'])); return; }
      const f = m.queryRenderedFeatures(round, { layers: PRESSED.filter((l) => m.getLayer(l)) }).sort((a, b) => PRESSED.indexOf(a.layer.id) - PRESSED.indexOf(b.layer.id))[0];
      const name = f ? titleOf(f, lang) : '';
      now.current.onPress(f && name ? { ...(spotOf(f) ?? spot), name, kind: f.source === 'cities' ? 'city' : f.source === 'country-names' ? 'country' : f.layer.id === 'street-names' ? 'street' : kindOf(f) } : spot);
    });
    m.on('mousemove', (e) => { canvas.style.cursor = now.current.drawing ? 'crosshair' : m.queryRenderedFeatures(e.point, { layers: ['points', 'spots', 'cities', 'towns'].filter((l) => m.getLayer(l)) }).length ? 'pointer' : ''; });
    // Going on outward from the whole Earth leads to the planets.
    const wheel = (e: WheelEvent) => {
      if (e.deltaY <= 0 || m.getZoom() > 0.75) { out = 0; return; }
      const t = performance.now();
      if (t - outAt > 600) out = 0;
      outAt = t; out += e.deltaY;
      if (out > 500) { out = 0; now.current.onOut(); }
    };
    canvas.addEventListener('wheel', wheel, { passive: true });
    const size = new ResizeObserver(() => m.resize());
    size.observe(box.current!);
    // The first part that arrives says whether the streets can be reached, and so does each after it.
    const hear = (ok: boolean) => { setReached(ok); now.current.onReach(ok); };
    reach.add(hear);
    return () => { reach.delete(hear); size.disconnect(); canvas.removeEventListener('wheel', wheel); for (const p of pins.current.values()) p.marker.remove(); pins.current.clear(); m.remove(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } map.current?.setStyle(mapStyle(dark, lang, reached), { diff: true }); setReady((n) => n + 1); }, [dark, reached, lang]);
  // Back on the internet: what is missing is asked for again.
  useEffect(() => {
    if (reached) return undefined;
    const again = () => {
      const m = map.current, z = m ? Math.min(14, Math.floor(m.getZoom())) : 0;
      if (!m || z < STREETS_FROM) return;
      const c = m.getCenter().wrap(), n = 2 ** z, y = Math.sin((c.lat * Math.PI) / 180);
      tileBytes(z, Math.floor(((c.lng + 180) / 360) * n), Math.floor((0.5 - Math.log((1 + y) / (1 - y)) / (4 * Math.PI)) * n)).then(() => m.refreshTiles(STREETS), () => undefined);
    };
    window.addEventListener('online', again);
    const t = setInterval(again, 15_000);
    return () => { window.removeEventListener('online', again); clearInterval(t); };
  }, [reached]);

  const put = (id: string, data: FeatureCollection) => (map.current?.getSource(id) as GeoJSONSource | undefined)?.setData(data);
  const set = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features });
  useEffect(() => {
    if (!ready) return undefined;
    let still = true;
    void (async () => {
      if (!earth.current) {
        const all = countriesOf((await import('../../common/earth/earth.json')).default);
        earth.current = all;
        named.current = set(all.features.map((f) => { const g = f.geometry as { type: string; coordinates: never }, m = middle((g.type === 'Polygon' ? [g.coordinates] : (g.coordinates as never[])).map((p: [number, number][][]) => p[0]!)); return { type: 'Feature', properties: { ...f.properties, size: m.size }, geometry: { type: 'Point', coordinates: m.at } }; }));
      }
      if (still) { put('earth', earth.current); put('country-names', named.current!); }
    })();
    return () => { still = false; };
  }, [ready]);
  useEffect(() => { if (ready) put('cities', set(cities.filter((c) => c.rank < 8).map((c, i) => ({ type: 'Feature', properties: { name: c.name, rank: c.rank, capital: c.capital ? 1.5 : 0, order: i }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } })))); }, [ready, cities]);
  useEffect(() => { if (ready) put('night', day ? set([{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [unbroken(night(day))] } }]) : set([])); }, [ready, day]);
  useEffect(() => { if (ready) put('lines', set(lines.map((l) => ({ type: 'Feature', properties: { id: l.id, is: l.is }, geometry: { type: 'LineString', coordinates: l.points.flatMap((p, i) => (i ? bow(l.points[i - 1]!, p).slice(1) : [[p.lon, p.lat]])) } })))); }, [ready, lines]);
  useEffect(() => { if (ready) put('points', set(points.map((p) => ({ type: 'Feature', properties: { key: p.key, name: p.name, color: p.color }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })))); }, [ready, points]);
  useEffect(() => { if (ready && map.current?.getLayer('point-chosen')) map.current.setFilter('point-chosen', ['==', ['get', 'key'], chosenPoint ?? '']); }, [ready, chosenPoint]);

  // The person's own places are real buttons over the map, so they can be reached with Tab and dragged.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const all = [...places.map((p) => ({ ...p, is: 'place' })), ...(home ? [{ ...home, id: 'home', color: 'blue', is: 'home' }] : [])];
    const left = new Set(pins.current.keys());
    for (const p of all) {
      const key = `${p.is}:${p.id}`, at = `${p.lat},${p.lon}`, had = pins.current.get(key);
      left.delete(key);
      let marker = had?.marker;
      if (!marker) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = p.is === 'home' ? 'maps-here' : 'maps-pin';
        el.innerHTML = p.is === 'home' ? '<i></i>' : `${PIN}<span></span>`;
        el.addEventListener('click', (e) => { e.stopPropagation(); now.current.onPlace(p.id); });
        const made = new Marker({ element: el, anchor: p.is === 'home' ? 'center' : 'bottom', draggable: p.is !== 'home' }).setLngLat([p.lon, p.lat]).addTo(m);
        made.on('dragend', () => { const to = made.getLngLat(); now.current.onMove(p.id, { lat: to.lat, lon: ((to.lng + 540) % 360) - 180 }); });
        marker = made;
      } else if (had!.at !== at) marker.setLngLat([p.lon, p.lat]);
      const el = marker.getElement();
      el.dataset['color'] = p.color ?? 'red';
      el.toggleAttribute('data-chosen', chosen === p.id);
      el.setAttribute('aria-label', p.is === 'home' ? `${p.name}, where you are` : p.name);
      const label = el.querySelector('span'); if (label) label.textContent = p.name;
      pins.current.set(key, { marker, at });
    }
    for (const key of left) { pins.current.get(key)!.marker.remove(); pins.current.delete(key); }
  }, [places, home, chosen, ready]);

  useImperativeHandle(ref, (): EarthApi => ({
    fly: (to, quick) => { const m = map.current; if (!m) return; const c = m.getCenter(); const o = { center: [to.lon ?? c.lng, to.lat ?? c.lat] as [number, number], zoom: to.zoom ?? m.getZoom(), bearing: to.bearing ?? m.getBearing(), pitch: to.pitch ?? m.getPitch() }; if (quick || calm()) m.jumpTo(o); else m.flyTo({ ...o, maxDuration: 2600 }); },
    fit: (spots) => {
      const m = map.current, one = spots[0];
      if (!m || !one) return;
      if (spots.every((s) => metres(s, one) < 30)) { m.flyTo({ center: [one.lon, one.lat], zoom: Math.max(m.getZoom(), 15), maxDuration: 2600 }); return; }
      const lat = spots.map((s) => s.lat), lon = spots.map((s) => s.lon), wide = m.getContainer().clientWidth;
      m.fitBounds([[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], { padding: { top: 90, bottom: 90, right: 70, left: wide > 900 ? 380 : 70 }, maxZoom: 16, ...(calm() ? { duration: 0 } : { maxDuration: 2200 }) });
    },
    zoom: (by) => map.current?.zoomTo(map.current.getZoom() + by),
    view: () => { const c = map.current?.getCenter(); return c ? { lat: c.lat, lon: ((c.lng + 540) % 360) - 180, zoom: map.current!.getZoom() } : start; },
    named: (typed) => {
      const m = map.current, w = typed.trim().toLowerCase();
      if (!m || w.length < 2 || !m.getLayer('spots') || m.getZoom() < 12) return [];
      const one = w.replace(/s$/, ''), c = m.getCenter(), seen = new Set<string>();
      return (['poi', 'park', 'place', 'transportation_name'] as const).flatMap((sourceLayer) => m.querySourceFeatures(STREETS, { sourceLayer })).flatMap((f) => {
        const name = titleOf(f as MapGeoJSONFeature, lang), kind = kindOf(f as MapGeoJSONFeature), g = f.geometry;
        const at = g.type === 'Point' ? g.coordinates : g.type === 'LineString' ? g.coordinates[g.coordinates.length >> 1]! : g.type === 'MultiLineString' ? g.coordinates[0]![0]! : null;
        if (!name || !at || !(name.toLowerCase().includes(w) || kind === one || kind.split(' ').includes(one)) || seen.has(name)) return [];
        seen.add(name);
        return [{ name, kind: kind || 'street', lon: at[0]!, lat: at[1]! }];
      }).sort((a, b) => metres(a, { lat: c.lat, lon: c.lng }) - metres(b, { lat: c.lat, lon: c.lng })).slice(0, 6);
    },
  }), [start, lang]);

  return <div className="maps-earth" style={{ background: mapColors(dark).space }}>
    <div ref={box} className="maps-canvas" />
    {failed && <p className="maps-failed" role="alert">The map can’t be drawn here. It needs WebGL, which this computer’s graphics don’t offer right now.</p>}
  </div>;
}
