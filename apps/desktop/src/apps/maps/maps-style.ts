/**
 * How the Earth and its streets are drawn: calm ground, roads by how much they carry, and names. Up to zoom 5 it is the countries
 * that come with Mobius; from there on the streets take over (OpenStreetMap in OpenMapTiles' layers, docs/design/maps.md).
 */
import type { ExpressionSpecification, FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

export const STREETS = 'streets';
/** From this zoom on the streets are fetched. Below it nothing is asked of the web. */
export const STREETS_FROM = 5;
interface Colors { /** Round the Earth. */ space: string; sea: string; land: string; edge: string; ground: string; built: string; green: string; wood: string; sand: string; ice: string; site: string; building: string; road: string; small: string; main: string; mainEdge: string; roadEdge: string; rail: string; border: string; ink: string; soft: string; halo: string; seaInk: string; greenInk: string; spot: string; route: string; night: string }
const LIGHT: Colors = { space: '#eef0f2', sea: '#cfe2ee', land: '#f6f4ee', edge: '#d5d3cb', ground: '#f3f1eb', built: '#eeebe4', green: '#d3e6c8', wood: '#cfe0c4', sand: '#f3e9cf', ice: '#f8fbfd', site: '#ebe7ee', building: '#e4dfd6', road: '#ffffff', small: '#ffffff', main: '#fbe5b0', mainEdge: '#ecd08a', roadEdge: '#e0dcd3', rail: '#cbc7bf', border: '#a9a59c', ink: '#33322f', soft: '#6e6b64', halo: '#ffffff', seaInk: '#4c7c9c', greenInk: '#4a7a43', spot: '#6a7280', route: '#1f6fe5', night: '#0a1430' };
const DARK: Colors = { space: '#0c0d10', sea: '#17242f', land: '#2a2c30', edge: '#46494f', ground: '#25272a', built: '#2a2c30', green: '#26352a', wood: '#243228', sand: '#37342b', ice: '#39414a', site: '#2f2d35', building: '#33363b', road: '#44484f', small: '#3b3f45', main: '#625740', mainEdge: '#453d2c', roadEdge: '#1e2022', rail: '#4d5157', border: '#7b7f87', ink: '#eceef1', soft: '#a9aeb6', halo: '#1b1d20', seaInk: '#7ea9c6', greenInk: '#8db985', spot: '#b3bac5', route: '#5b9cff', night: '#000000' };
export const mapColors = (dark: boolean): Colors => (dark ? DARK : LIGHT);

/** A line's width as it grows: pairs of zoom and pixels. */
const grow = (...stops: number[]): ExpressionSpecification => ['interpolate', ['exponential', 1.5], ['zoom'], ...stops] as unknown as ExpressionSpecification;
/** The name to show: in the person's language, else in letters they can likely read, else as it is written there. */
export const nameIn = (lang: string): ExpressionSpecification => ['coalesce', ['get', `name:${lang}`], ['get', `name_${lang}`], ['get', 'name:latin'], ['get', 'name']] as unknown as ExpressionSpecification;
const FONT = ['Inter Variable', 'Inter', 'Segoe UI', 'sans-serif'];
const is = (key: string, ...of: string[]): FilterSpecification => ['in', ['get', key], ['literal', of]] as unknown as FilterSpecification;
const all = (...f: FilterSpecification[]): FilterSpecification => ['all', ...f] as unknown as FilterSpecification;

const WIDE = ['motorway', 'trunk'], MAIN = ['primary', 'secondary'], SIDE = ['tertiary', 'minor', 'service', 'busway', 'raceway'], FOOT = ['path', 'track', 'pedestrian'];

/** `reach` is whether streets can be had: without them the countries stay at every zoom, coarse as they are. */
export function mapStyle(dark: boolean, lang: string, reach: boolean): StyleSpecification {
  const c = mapColors(dark), name = nameIn(lang), until = reach ? STREETS_FROM + 1.5 : 24;
  const street = (id: string, layer: string, rest: Omit<LayerSpecification, 'id' | 'source' | 'source-layer'>): LayerSpecification => ({ id, source: STREETS, 'source-layer': layer, minzoom: STREETS_FROM, ...rest }) as LayerSpecification;
  const text = (size: ExpressionSpecification | number, extra: Record<string, unknown> = {}) => ({ 'text-field': name, 'text-font': FONT, 'text-size': size, 'text-max-width': 8, ...extra });
  const paint = (color: string, halo = 1.4) => ({ 'text-color': color, 'text-halo-color': c.halo, 'text-halo-width': halo, 'text-halo-blur': 0.4 });
  const road = (id: string, classes: string[], color: string, width: ExpressionSpecification, from: number, extra: FilterSpecification[] = [], dash?: number[]) => street(id, 'transportation', {
    type: 'line', minzoom: from, filter: all(is('class', ...classes), ...extra), layout: { 'line-cap': dash ? 'butt' : 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width, ...(dash ? { 'line-dasharray': dash } : {}) },
  } as never);
  const tunnel = ['==', ['get', 'brunnel'], 'tunnel'] as unknown as FilterSpecification, open = ['!=', ['get', 'brunnel'], 'tunnel'] as unknown as FilterSpecification;
  return {
    version: 8,
    projection: { type: 'globe' },
    sources: {
      earth: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, tolerance: 0.2, attribution: 'Natural Earth' },
      'country-names': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      cities: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      night: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      [STREETS]: { type: 'vector', tiles: [`${STREETS}://{z}/{x}/{y}`], minzoom: STREETS_FROM, maxzoom: 14, attribution: '© OpenStreetMap contributors' },
      lines: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      points: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [
      // Out at sea the ground is the sea; close in, the streets' own water is drawn on the ground.
      { id: 'ground', type: 'background', paint: { 'background-color': reach ? ['step', ['zoom'], c.sea, STREETS_FROM + 1, c.ground] : c.sea } },
      { id: 'land', type: 'fill', source: 'earth', maxzoom: until, paint: { 'fill-color': c.land, 'fill-antialias': true } },
      { id: 'land-edge', type: 'line', source: 'earth', maxzoom: until, paint: { 'line-color': c.edge, 'line-width': grow(1, 0.5, 6, 1) } },
      street('green', 'landcover', { type: 'fill', filter: is('class', 'grass', 'wood', 'farmland', 'wetland'), paint: { 'fill-color': ['match', ['get', 'class'], 'wood', c.wood, 'grass', c.green, 'wetland', c.green, c.ground], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.3, 11, 0.8] } } as never),
      street('sand', 'landcover', { type: 'fill', filter: is('class', 'sand', 'ice', 'rock'), paint: { 'fill-color': ['match', ['get', 'class'], 'sand', c.sand, 'ice', c.ice, c.built] } } as never),
      street('built', 'landuse', { type: 'fill', filter: is('class', 'residential', 'suburb', 'commercial', 'retail', 'industrial', 'railway'), paint: { 'fill-color': c.built } } as never),
      street('sites', 'landuse', { type: 'fill', minzoom: 12, filter: is('class', 'school', 'university', 'hospital', 'college', 'stadium', 'cemetery', 'pitch', 'playground', 'track', 'zoo', 'theme_park'), paint: { 'fill-color': ['match', ['get', 'class'], ['cemetery', 'pitch', 'playground', 'track', 'zoo', 'theme_park'], c.green, c.site] } } as never),
      street('parks', 'park', { type: 'fill', paint: { 'fill-color': c.green, 'fill-opacity': 0.6 } } as never),
      street('water', 'water', { type: 'fill', filter: ['!=', ['get', 'brunnel'], 'tunnel'] as never, paint: { 'fill-color': c.sea } } as never),
      street('rivers', 'waterway', { type: 'line', minzoom: 8, filter: open, paint: { 'line-color': c.sea, 'line-width': grow(8, 0.6, 14, 2.5, 18, 8) } } as never),
      street('runways', 'aeroway', { type: 'line', minzoom: 11, filter: is('class', 'runway', 'taxiway'), paint: { 'line-color': c.road, 'line-width': grow(11, 1, 15, 14) } } as never),
      road('tunnels', [...WIDE, ...MAIN, ...SIDE], c.roadEdge, grow(12, 1, 18, 14), 13, [tunnel], [1.2, 1]),
      road('paths', FOOT, dark ? '#5a5e66' : '#d8cfbf', grow(14, 0.8, 18, 3), 14, [open], [2, 1.4]),
      road('small-edge', SIDE, c.roadEdge, grow(12, 0.6, 14, 3.4, 18, 23), 12, [open]),
      road('main-edge', [...WIDE, ...MAIN], c.mainEdge, grow(7, 0.6, 12, 3.6, 14, 6.6, 18, 31), 7, [open]),
      road('small', SIDE, c.small, grow(12, 0.4, 14, 2.4, 18, 21), 12, [open]),
      road('main', MAIN, dark ? '#534b3b' : '#fdf0cc', grow(9, 0.5, 12, 2.4, 14, 5, 18, 28), 9, [open]),
      road('wide', WIDE, c.main, grow(5, 0.5, 9, 1.6, 12, 3.4, 14, 5.6, 18, 29), 5, [open]),
      road('rails', ['rail', 'transit'], c.rail, grow(10, 0.5, 14, 1.4, 18, 3), 10, [open]),
      street('buildings', 'building', { type: 'fill', minzoom: 13, paint: { 'fill-color': c.building, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, 1], 'fill-outline-color': dark ? '#3f434a' : '#d8d2c7' } } as never),
      street('borders', 'boundary', { type: 'line', filter: ['all', ['<=', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]] as never, paint: { 'line-color': c.border, 'line-width': ['match', ['get', 'admin_level'], 2, 1.3, 0.7], 'line-dasharray': [3, 1.5], 'line-opacity': ['match', ['get', 'admin_level'], 2, 0.9, 0.5] } } as never),
      { id: 'night', type: 'fill', source: 'night', paint: { 'fill-color': c.night, 'fill-opacity': dark ? 0.32 : 0.13, 'fill-antialias': false } },

      { id: 'lines-edge', type: 'line', source: 'lines', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.halo, 'line-width': grow(2, 3, 14, 8, 18, 11) } },
      { id: 'lines', type: 'line', source: 'lines', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['match', ['get', 'is'], 'way', c.route, c.ink], 'line-width': grow(2, 1.6, 14, 4.5, 18, 7), 'line-opacity': ['match', ['get', 'is'], 'way', 1, 0.85] } },

      street('street-names', 'transportation_name', { type: 'symbol', minzoom: 13, layout: { ...text(grow(13, 10, 18, 15)), 'symbol-placement': 'line', 'text-rotation-alignment': 'map', 'symbol-spacing': 320 }, paint: paint(c.soft, 1.6) } as never),
      street('water-names', 'water_name', { type: 'symbol', filter: ['==', ['geometry-type'], 'Point'] as never, layout: text(['interpolate', ['linear'], ['zoom'], 5, 11, 14, 14], { 'text-letter-spacing': 0.06 }), paint: paint(c.seaInk, 0) } as never),
      street('spots', 'poi', { type: 'symbol', minzoom: 14.5, filter: ['any', ['<=', ['get', 'rank'], 6], ['>=', ['zoom'], 16.5]] as never, layout: { ...text(11.5, { 'text-anchor': 'top', 'text-offset': [0, 0.55], 'text-optional': false }), 'icon-image': 'mobius-spot', 'icon-allow-overlap': false }, paint: paint(c.spot) } as never),
      street('park-names', 'park', { type: 'symbol', minzoom: 11, filter: ['==', ['geometry-type'], 'Point'] as never, layout: text(12), paint: paint(c.greenInk) } as never),
      street('airports', 'aerodrome_label', { type: 'symbol', minzoom: 9, layout: text(12), paint: paint(c.soft) } as never),
      street('peaks', 'mountain_peak', { type: 'symbol', minzoom: 10, layout: text(11), paint: paint(c.soft) } as never),
      street('house-numbers', 'housenumber', { type: 'symbol', minzoom: 17, layout: { 'text-field': ['get', 'housenumber'], 'text-font': FONT, 'text-size': 10.5 }, paint: paint(c.soft, 1) } as never),
      street('quarters', 'place', { type: 'symbol', minzoom: 11, filter: is('class', 'suburb', 'quarter', 'neighbourhood', 'hamlet', 'village'), layout: text(['interpolate', ['linear'], ['zoom'], 11, 11, 16, 14], { 'text-letter-spacing': 0.04 }), paint: paint(c.soft) } as never),
      street('towns', 'place', { type: 'symbol', minzoom: reach ? 6 : 24, filter: is('class', 'city', 'town'), layout: { ...text(['interpolate', ['linear'], ['zoom'], 6, ['match', ['get', 'class'], 'city', 13, 11], 12, ['match', ['get', 'class'], 'city', 20, 15]] as never), 'symbol-sort-key': ['coalesce', ['get', 'rank'], 50] }, paint: paint(c.ink, 1.6) } as never),

      { id: 'countries', type: 'symbol', source: 'country-names', minzoom: 1.6, maxzoom: 6, layout: { ...text(['interpolate', ['linear'], ['zoom'], 1.6, 10, 5, 14]), 'text-field': ['get', 'name'], 'text-letter-spacing': 0.06, 'symbol-sort-key': ['-', 0, ['get', 'size']] }, paint: paint(c.soft, 1.2) },
      { id: 'cities', type: 'symbol', source: 'cities', minzoom: 2.4, maxzoom: reach ? 6 : 24, filter: ['<=', ['get', 'rank'], ['+', ['-', ['zoom'], 2.2], ['get', 'capital']]], layout: { ...text(['interpolate', ['linear'], ['zoom'], 3, 11, 6, 13]), 'text-field': ['get', 'name'], 'icon-image': 'mobius-spot', 'text-anchor': 'left', 'text-offset': [0.6, 0], 'symbol-sort-key': ['get', 'order'] }, paint: paint(c.ink) },

      { id: 'points', type: 'circle', source: 'points', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 3.5, 6, 6, 14, 8], 'circle-color': ['get', 'color'], 'circle-stroke-color': dark ? '#15171a' : '#ffffff', 'circle-stroke-width': 1.5 } },
      { id: 'point-chosen', type: 'circle', source: 'points', filter: ['==', ['get', 'key'], ''], paint: { 'circle-radius': 11, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': c.ink, 'circle-stroke-width': 2 } },
    ],
  };
}
/** What can be pressed in the streets: names of things, topmost first. */
export const PRESSED: readonly string[] = ['spots', 'park-names', 'airports', 'peaks', 'water-names', 'towns', 'quarters', 'cities', 'countries', 'street-names'];
