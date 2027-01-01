/**
 * Maps (docs/design/maps.md): one app from the street to the stars. The Earth and its cities, the planets and the sky come with
 * Mobius and are worked out here; only streets are fetched, and a name is looked up only when asked for. Where the person is
 * is what they said, never taken. What they keep is a plain file (docs/agent/maps.md); looking round needs none.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CalendarEvent, WorkbookInfo } from '@mobius/shared';
import { useUndoKeys } from '../../common/basics/undo-keys';
import { NotesSidebar, type SidebarWords } from '../../common/library/NotesSidebar';
import type { NotesState } from '../../common/library/useNotes';
import type { HubTarget } from '../../common/work/search-hub';
import { AppMenu, Button, Dialog, ONE_BAR, OneBarTools, Popover, Segmented, ToolbarControls, ToolbarUndoFrom, useOneBar, type BarTool, type MenuEntry } from '../../ui';
import { EarthView, type DrawnLine, type EarthApi, type MapPoint, type Pressed, type View } from './EarthView';
import { newId, near, type Place, type Spot } from './maps-format';
import { along, area, areaWords, cityOfClock, distanceWords, findCities, isPlain, metres, readCities, readSpot, spotWords, type City } from './maps-geo';
import { MAP_ICONS } from './maps-icons';
import { knownSpot, useDay } from './maps-day';
import { columnsFor, NO_NUMBER, ramp, stepOf } from './maps-sheet';
import { whereInSky, type BodyId, type Look } from './maps-sky';
import { STREETS_FROM } from './maps-style';
import { BetweenCard, Card, DayCard, HereCard, PlaceCard, PlanetCard, SheetCard, SkyCard, wayText, WayPart } from './MapsCards';
import { cityZoom, MapsSearch, type Hit } from './MapsSearch';
import { hourWords, MapsTime, tonight, useRunning } from './MapsTime';
import { placeIn, PlanetsView, WHOLE, type Orrery, type PlanetLayers } from './PlanetsView';
import { placeOf, skyData, SkyView, type SkyData, type SkyLayers, type SkyThing } from './SkyView';
import { useMap } from './useMap';
import { useSheets } from './useSheets';
import { useWay } from './useWay';
import './maps.css';

const MAPS_WORDS: SidebarWords = { app: 'Maps', group: 'folder', groups: 'Folders', item: 'map', items: 'maps', defaultGroup: 'Maps', about: 'A map is the places you kept, in a plain file. Looking round needs none.' };
export function MapsSidebar({ maps, ...rest }: { maps: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  return <NotesSidebar notes={maps} words={MAPS_WORDS} {...rest} />;
}

type Space = 'planets' | 'sky' | null;
interface Kept { space: Space; view: View; look: Look; home: (Spot & { name: string }) | null; day: boolean; planets: PlanetLayers; sky: SkyLayers }
const KEY = 'mobius.maps';
const FIRST: Kept = { space: null, view: { lat: 30, lon: -40, zoom: 2.2 }, look: { az: 180, alt: 32, fov: 85 }, home: null, day: false, planets: { orbits: true, names: true, real: false }, sky: { lines: true, names: true, milky: true, ground: true } };
const read = (): Kept & { fresh: boolean } => { try { const k = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Kept> | null; return { ...FIRST, ...k, fresh: !k?.view }; } catch { return { ...FIRST, fresh: true }; } };
const STREET = 11;
type Open = { is: 'place'; id: string } | { is: 'pressed'; spot: Pressed & { where?: string } } | { is: 'point'; key: string } | { is: 'here' } | { is: 'measure' } | null;

function useDark(): boolean {
  const now = () => { const t = document.documentElement.dataset['theme']; return t === 'dark' || t === 'cool' || (t !== 'light' && t !== 'mid' && window.matchMedia('(prefers-color-scheme: dark)').matches); };
  const [dark, setDark] = useState(now);
  useEffect(() => { const see = () => setDark(now()), media = window.matchMedia('(prefers-color-scheme: dark)'), watch = new MutationObserver(see); media.addEventListener('change', see); watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); return () => { media.removeEventListener('change', see); watch.disconnect(); }; }, []);
  return dark;
}

export function MapsView({ maps: notes, onOpen, onAsk }: { maps: NotesState; onOpen: (t: HubTarget, label?: string) => void; onAsk?: (prompt: string) => void }) {
  const { map, problem, change, undo, redo, canUndo, canRedo, note, setNote } = useMap(notes);
  const [kept] = useState(read), dark = useDark(), one = useOneBar();
  const [space, setSpace] = useState<Space>(kept.space), [view, setView] = useState(kept.view), [look, setLook] = useState(kept.look), [saidHome, setSaidHome] = useState(kept.home), [dayNight, setDayNight] = useState(kept.day), [planetLayers, setPlanetLayers] = useState(kept.planets), [skyLayers, setSkyLayers] = useState(kept.sky);
  const [cities, setCities] = useState<City[]>([]), [sky, setSky] = useState<SkyData | null>(null), [open, setOpen] = useState<Open>(null), [focus, setFocus] = useState(0), [reached, setReached] = useState(true);
  const [line, setLine] = useState<Spot[]>([]), [pair, setPair] = useState<BodyId[]>([]), [measuring, setMeasuring] = useState(false), [wayTo, setWayTo] = useState<(Spot & { name: string }) | null>(null);
  const [orrery, setOrrery] = useState<Orrery>(WHOLE), [planet, setPlanet] = useState<BodyId | null>(null), [thing, setThing] = useState<SkyThing | null>(null);
  const [set, setWhen] = useState<Date | null>(null), [playing, setPlaying] = useState(false), [sheets, setSheets] = useState<WorkbookInfo[] | null>(null), [sheetProblem, setSheetProblem] = useState<string | null>(null);
  const earth = useRef<EarthApi>(null), { coming, now } = useDay(), when = set ?? now, home = map.home ?? saidHome;
  useUndoKeys('.maps-view', undo, redo);
  useEffect(() => { let still = true; void window.mobius.maps?.cities().then((t) => { if (still) setCities(readCities(t)); }).catch(() => undefined); void skyData().then((d) => { if (still) setSky(d); }); return () => { still = false; }; }, []);
  useEffect(() => { const t = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify({ space, view, look, home: saidHome, day: dayNight, planets: planetLayers, sky: skyLayers } satisfies Kept)); } catch { /* Private or full: it opens at the start again. */ } }, 300); return () => clearTimeout(t); }, [space, view, look, saidHome, dayNight, planetLayers, skyLayers]);
  // Another map is opened with nothing chosen; the first one is made by what is chosen.
  const was = useRef(notes.page?.path);
  useEffect(() => { const p = notes.page?.path; if (was.current && was.current !== p) { setOpen(null); setWayTo(null); } was.current = p; }, [notes.page?.path]);

  const guess = useMemo(() => cityOfClock(cities), [cities]), from = home ?? guess, at: Spot = from ?? { lat: 34.05, lon: -118.24 };
  const here = useMemo((): Spot => ({ lat: at.lat, lon: at.lon }), [at.lat, at.lon]);
  // The first look is at the person's side of the Earth.
  const placed = useRef(!kept.fresh);
  useEffect(() => { if (!placed.current && from) { placed.current = true; earth.current?.fly({ lat: Math.max(-35, Math.min(45, from.lat)), lon: from.lon, zoom: 2.2 }, true); } }, [from]);
  const goSpace = (to: Space) => {
    setMeasuring(false); setLine([]); setPair([]); setOpen(null); setPlaying(false);
    // By day the sky shows only the Sun, so it opens on this evening.
    if (to && !set) setWhen(tonight(whereInSky('Sun', here, new Date()).alt > -6));
    if (!to && !dayNight) setWhen(null);
    setSpace(to);
  };
  useRunning(playing, space === 'planets', (ms) => setWhen((w) => new Date(+(w ?? new Date()) + ms)));

  // --- Today's places
  const [eventKey, setEventKey] = useState<string | null>(null), [putAway, setPutAway] = useState(false), [foundFor, setFoundFor] = useState<Record<string, Spot & { name: string }>>({}), [finding, setFinding] = useState(false), [eventProblem, setEventProblem] = useState<string | null>(null);
  const keyOf = (e: CalendarEvent) => `${e.id}${e.start}`, event = coming.find((e) => keyOf(e) === eventKey) ?? coming[0] ?? null;
  const eventSpot = useMemo(() => (event ? (foundFor[event.location] ?? knownSpot(event.location, map, cities)) : null), [event, foundFor, map, cities]);
  const showDay = !space && !open && !wayTo && !putAway && !measuring && !!event;
  const goal = wayTo ?? (showDay && home && eventSpot && metres(home, eventSpot) < 30_000 ? eventSpot : null), way = useWay(goal ? home : null, goal);
  const find = async (words: string): Promise<(Spot & { name: string }) | string> => { const r = await window.mobius.maps?.find(words); return !r ? 'Maps is not available.' : !r.ok ? r.message : r.places[0] ?? 'OpenStreetMap doesn’t know that place.'; };
  const findEvent = async () => { if (!event) return; setFinding(true); setEventProblem(null); const r = await find(event.location.replace(/\s*\n\s*/g, ', ')); setFinding(false); if (typeof r === 'string') { setEventProblem(r); return; } setFoundFor((f) => ({ ...f, [event.location]: { lat: r.lat, lon: r.lon, name: r.name } })); earth.current?.fit(home ? [home, r] : [r]); };
  useEffect(() => { if (way?.is === 'found') earth.current?.fit(way.walk.points); }, [way]);

  // --- What is on the map
  const shown = useSheets(map.sheets, cities), chosenRow = open?.is === 'point' ? shown.flatMap((s) => s.rows.map((r) => ({ s, r }))).find((x) => x.r.key === open.key) ?? null : null;
  const points = useMemo((): MapPoint[] => shown.flatMap((s) => { const colors = ramp(dark); return s.rows.map((r) => ({ key: r.key, name: r.name, lat: r.lat, lon: r.lon, color: !s.layer.color ? colors[2]! : r.value === null || !s.scale ? NO_NUMBER : colors[stepOf(s.scale, r.value)]! })); }), [shown, dark]), dots = useMemo((): MapPoint[] => (line.length ? [...points, ...line.map((p, i) => ({ lat: p.lat, lon: p.lon, key: `m${i}`, name: '', color: dark ? '#eceef1' : '#33322f' }))] : points), [points, line, dark]);
  const lines = useMemo((): DrawnLine[] => [...map.lines.map((l) => ({ id: l.id, is: 'line' as const, points: l.points.map(([lat, lon]) => ({ lat, lon })) })), ...(line.length > 1 ? [{ id: 'measure', is: 'line' as const, points: line }] : []), ...(way?.is === 'found' ? [{ id: 'way', is: 'way' as const, points: way.walk.points }] : [])], [map.lines, line, way]);
  const visible = useMemo((): Place[] => [...map.places, ...(goal && !map.places.some((p) => metres(p, goal) < 20) ? [{ id: 'goal', name: goal.name, lat: goal.lat, lon: goal.lon }] : open?.is === 'pressed' ? [{ id: 'goal', name: open.spot.name ?? '', lat: open.spot.lat, lon: open.spot.lon, color: 'grey' as const }] : [])], [map.places, goal, open]);
  const nightAt = useMemo(() => (dayNight ? when : null), [dayNight, Math.floor(+when / 60_000)]); // eslint-disable-line react-hooks/exhaustive-deps
  const keepPlace = (p: Spot & { name?: string }) => { const id = newId('p'); change((m) => ({ ...m, places: [...m.places, { id, name: p.name || 'A place', lat: near(p.lat), lon: near(p.lon) }] })); setWayTo(null); setOpen({ is: 'place', id }); };
  const setHome = (h: (Spot & { name: string }) | null) => { setSaidHome(h); if (map.home) change((m) => ({ ...m, home: h ?? undefined })); };
  const sayHere = async (words: string): Promise<string | null> => {
    const spot = readSpot(words), kept2 = map.places.find((p) => p.name.toLowerCase() === words.toLowerCase()), city = findCities(cities, words, 1).find((c) => isPlain(c, words) && !/\d/.test(words));
    const r = spot ? { ...spot, name: 'Home' } : kept2 ?? city ?? (await find(words));
    if (typeof r === 'string') return r;
    setHome({ lat: near(r.lat), lon: near(r.lon), name: r.name });
    earth.current?.fly({ lat: r.lat, lon: r.lon, zoom: city && r === city ? cityZoom(city) : 15 });
    return null;
  };
  const press = useCallback((p: Pressed) => { if (measuring) { setLine((l) => [...l, p]); return; } setWayTo(null); setPutAway(true); setOpen((o) => (o && !p.name ? null : { is: 'pressed', spot: p })); }, [measuring]);
  const goBody = (id: BodyId) => { setPlanet(id); const p = placeIn(id, when, planetLayers.real); setOrrery({ ...p, zoom: planetLayers.real ? 40 : 7 }); };
  const turnTo = (t: SkyThing) => { const s = placeOf(t, sky, here, when); setThing(t); if (s) setLook((l) => ({ az: s.az, alt: Math.max(5, Math.min(80, s.alt)), fov: Math.min(l.fov, 70) })); };
  const hit = (h: Hit) => {
    if (h.is === 'sky') { if (space === 'planets' && h.thing.is === 'body' && h.thing.id !== 'Moon') goBody(h.thing.id); else { goSpace('sky'); const s = placeOf(h.thing, sky, here, set ?? tonight(true) ?? now); setThing(h.thing); if (s) setLook((l) => ({ ...l, az: s.az, alt: Math.max(5, Math.min(80, s.alt)), fov: Math.min(l.fov, 70) })); } return; }
    if (h.is === 'look') return;
    goSpace(null); setWayTo(null); setPutAway(true);
    const p = h.is === 'place' ? map.places.find((x) => x.id === h.id) : h.spot;
    if (!p) return;
    setOpen(h.is === 'place' ? { is: 'place', id: h.id } : { is: 'pressed', spot: h.spot });
    earth.current?.fly({ lat: p.lat, lon: p.lon, zoom: h.is === 'spot' && h.zoom ? h.zoom : 15 });
  };
  const locate = () => { if (space) { goSpace(null); } if (home && open?.is !== 'here' && metres(home, view) > 300) { earth.current?.fly({ lat: home.lat, lon: home.lon, zoom: 15 }); setOpen(null); } else { setWayTo(null); setOpen(open?.is === 'here' ? null : { is: 'here' }); } };
  const measure = () => { const on = !measuring; setMeasuring(on); setLine([]); setPair([]); setWayTo(null); setPlanet(null); setOpen(on ? { is: 'measure' } : null); };
  const pickSheet = async () => { setSheetProblem(null); const all = await window.mobius.sheets?.list(); setSheets(Array.isArray(all) ? all : []); };
  const addSheet = async (workbook: string, sheet: string) => {
    const r = await window.mobius.sheets?.read(workbook, sheet), cols = r && 'values' in r ? columnsFor(r.values) : null;
    if (!cols) { setSheetProblem(r && 'message' in r ? r.message : `${workbook} doesn’t say where its rows are. Its first row needs Latitude and Longitude, or City.`); return; }
    setSheets(null);
    change((m) => ({ ...m, sheets: [...m.sheets.filter((s) => s.workbook !== workbook || s.sheet !== sheet), { id: newId('s'), workbook, sheet, ...cols }] }));
    if (space) goSpace(null);
    setOpen(null); setWayTo(null); setPutAway(true); fitNext.current = workbook;
  };
  const fitNext = useRef<string | null>(null);
  useEffect(() => { const s = shown.find((x) => x.layer.workbook === fitNext.current); if (s?.rows.length) { fitNext.current = null; earth.current?.fit(s.rows); } }, [shown]);
  const [streets, setStreets] = useState(0);
  const countStreets = () => void window.mobius.maps?.kept().then(setStreets).catch(() => undefined);
  useEffect(countStreets, []);

  // --- The bar
  const street = view.zoom >= STREET, level = space ?? (street ? 'street' : 'earth');
  const levels = <Segmented<'street' | 'earth' | 'planets' | 'sky'> className="glass-over maps-levels" label="How far out" value={level} choices={[{ value: 'street', label: 'Street' }, { value: 'earth', label: 'Earth' }, { value: 'planets', label: 'Planets' }, { value: 'sky', label: 'Sky' }]}
    onChange={(to) => { if (to === 'planets' || to === 'sky') { goSpace(to); return; } if (space) goSpace(null); if (to === 'street' && !street) { const c = view.zoom > 6 ? view : at; earth.current?.fly({ lat: c.lat, lon: c.lon, zoom: 14.500 }); } else if (to === 'earth' && street) earth.current?.fly({ zoom: 2.2 }); }} />;
  const time = <MapsTime when={when} set={set !== null} onSet={setWhen} playing={playing} onPlay={setPlaying} planets={space === 'planets'} />;
  const flip = <T extends object>(put: (f: (v: T) => T) => void, k: keyof T) => () => put((v) => ({ ...v, [k]: !v[k] }));
  const layers: MenuEntry[] = space === 'planets' ? [{ label: 'Names', checked: planetLayers.names, run: flip(setPlanetLayers, 'names') }, { label: 'The ways they go', checked: planetLayers.orbits, run: flip(setPlanetLayers, 'orbits') }, { label: 'True distances', checked: planetLayers.real, detail: 'The inner planets draw close to the Sun', run: () => { setPlanetLayers((l) => ({ ...l, real: !l.real })); setOrrery(WHOLE); } }]
    : space === 'sky' ? [{ label: 'Names', checked: skyLayers.names, run: flip(setSkyLayers, 'names') }, { label: 'Constellation lines', checked: skyLayers.lines, run: flip(setSkyLayers, 'lines') }, { label: 'Milky Way', checked: skyLayers.milky, run: flip(setSkyLayers, 'milky') }, { label: 'Ground', checked: skyLayers.ground, detail: 'Off, you see what is below the horizon too', run: flip(setSkyLayers, 'ground') }]
      : [{ label: 'Day and night', checked: dayNight, run: () => { if (dayNight) setWhen(null); setDayNight(!dayNight); } }, { label: 'A sheet’s places…', run: () => void pickSheet() }];
  const tools: BarTool[] = [
    ...(space === 'planets' ? [] : [{ label: 'Where you are', icon: MAP_ICONS.here, pressed: open?.is === 'here', run: space === 'sky' ? () => { goSpace(null); setOpen({ is: 'here' }); } : locate }]),
    ...(space || dayNight ? [{ label: 'Time', icon: MAP_ICONS.clock, panel: () => time }] : []),
    ...(space === 'sky' ? [] : [{ label: 'Measure', icon: MAP_ICONS.ruler, pressed: measuring, run: measure }]),
    { label: 'Layers', icon: MAP_ICONS.layers, menu: layers },
  ];
  const menu: MenuEntry[] = [
    { label: 'Find a place', run: () => setFocus((n) => n + 1) }, { label: 'Where you are…', run: () => { goSpace(null); setOpen({ is: 'here' }); } }, ...(coming.length ? [{ label: 'Your day', run: () => { goSpace(null); setWayTo(null); setPutAway(false); } }] : []), { label: 'A sheet’s places…', run: () => void pickSheet() },
    { label: `Let go of kept streets${streets > 1e5 ? ` (${Math.round(streets / 1e6) || 1} MB)` : ''}`, separated: true, disabled: !streets, run: () => void window.mobius.maps?.forget().then((r) => { setNote(r.ok ? 'The kept streets are gone. They are fetched again when you look.' : r.message); countStreets(); }) },
  ];
  const search = <MapsSearch key={space ?? 'earth'} map={map} cities={cities} sky={sky} space={!!space} named={(w) => earth.current?.named(w) ?? []} onHit={hit} focus={focus} />;

  // --- The one card
  const place = open?.is === 'place' ? map.places.find((p) => p.id === open.id) : undefined, away = (s: Spot) => (home ? `${distanceWords(metres(home, s))} from ${home.name}` : null);
  const walkable = (s: Spot & { name?: string }) => home && metres(home, s) < 8000 && metres(home, s) > 30 && <Button onClick={() => { setWayTo({ lat: s.lat, lon: s.lon, name: s.name || 'There' }); }}>On foot</Button>;
  const card = space === 'planets' ? (measuring ? <BetweenCard pair={pair} when={when} onClose={measure} /> : planet && <PlanetCard id={planet} when={when} onFly={() => goBody(planet)} onEarth={() => goSpace(null)} onSky={() => { goSpace('sky'); turnTo({ is: 'body', id: planet }); }} onClose={() => { setPlanet(null); setOrrery(WHOLE); }} />)
    : space === 'sky' ? <SkyCard thing={thing} stands={thing && placeOf(thing, sky, here, when)} means={thing?.is === 'constellation' ? sky?.constellations.find((c) => c.name === thing.name)?.means ?? null : null} at={here} place={from?.name ?? 'Los Angeles'} when={when} look={look} onChoose={turnTo} onPlanets={(id) => { goSpace('planets'); goBody(id); }} onClose={() => setThing(null)} />
      : measuring ? <Card label="Measuring" onClose={measure} title={line.length > 1 ? distanceWords(along(line)) : 'Measure'} line={line.length > 2 ? `${areaWords(area(line))} inside, if you close it` : line.length > 1 ? 'Press again to go on' : line.length ? 'Press where it goes' : 'Press where it starts'}>{line.length > 0 && <div className="maps-row"><Button onClick={() => setLine((l) => l.slice(0, -1))}>Take the last back</Button>{line.length > 1 && <Button onClick={() => { change((m) => ({ ...m, lines: [...m.lines, { id: newId('l'), name: distanceWords(along(line)), points: line.map((p): [number, number] => [near(p.lat), near(p.lon)]) }] })); measure(); }}>Keep the line</Button>}</div>}</Card>
        : open?.is === 'here' ? <HereCard home={home} guess={guess?.name ?? null} onSet={sayHere} onForget={() => setHome(null)} onClose={() => setOpen(null)} />
          : wayTo ? <Card label="On foot" title={wayTo.name} line={home ? `From ${home.name}` : ''} onClose={() => setWayTo(null)}><WayPart way={way} now={now} />{way?.is === 'found' && <div className="maps-row"><Button onClick={() => void navigator.clipboard.writeText(wayText(way.walk)).then(() => setNote('The steps are copied.'))}>Copy the steps</Button></div>}</Card>
            : place ? <PlaceCard key={place.id} place={place} away={away(place)} onClose={() => setOpen(null)} onRemove={() => { change((m) => ({ ...m, places: m.places.filter((p) => p.id !== place.id) })); setOpen(null); setNote('Removed. Undo brings it back.'); }} onChange={(p) => change((m) => ({ ...m, places: m.places.map((x) => (x.id === place.id ? { ...x, ...p } : x)) }))}>{walkable(place) && <div className="maps-row">{walkable(place)}</div>}</PlaceCard>
              : open?.is === 'pressed' ? <Card label={open.spot.name ?? 'This spot'} title={open.spot.name ?? spotWords(open.spot)} line={[open.spot.where || (open.spot.kind ? open.spot.kind[0]!.toUpperCase() + open.spot.kind.slice(1) : ''), away(open.spot)].filter(Boolean).join('. ')} onClose={() => setOpen(null)}><div className="maps-row"><Button kind="primary" onClick={() => keepPlace(open.spot)}>Keep</Button>{walkable(open.spot)}<Button onClick={() => { setHome({ lat: near(open.spot.lat), lon: near(open.spot.lon), name: open.spot.name ?? 'Home' }); setOpen(null); }}>I’m here</Button></div></Card>
                : showDay && event ? <DayCard event={event} others={coming.filter((e) => e !== event)} spot={eventSpot} home={!!home} way={way} now={now} looking={finding} problem={eventProblem} onShow={() => void findEvent()} onHere={() => setOpen({ is: 'here' })} onEvent={(e) => { setEventKey(keyOf(e)); setEventProblem(null); }} onClose={() => setPutAway(true)}
                  onSend={onAsk ? (w) => { const who = event.attendees![0]!; onAsk(`Write a short email to ${who.name || who.email} (${who.email}) about ${event.title} at ${new Date(event.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}: I’m walking there, about ${w.minutes} minutes from ${home?.name ?? 'here'}. Show it to me before it goes.`); } : null} />
                  : shown.length > 0 ? shown.map((s) => <SheetCard key={s.layer.id} shown={s} dark={dark} point={chosenRow?.s === s ? chosenRow.r : null} onClosePoint={() => setOpen(null)} onShow={() => earth.current?.fit(s.rows)} onOpen={() => onOpen({ app: 'sheets', workbook: s.layer.workbook, sheet: s.layer.sheet }, s.layer.workbook)} onRemove={() => { change((m) => ({ ...m, sheets: m.sheets.filter((x) => x.id !== s.layer.id) })); setOpen(null); }} onColor={(color) => change((m) => ({ ...m, sheets: m.sheets.map((x) => { if (x.id !== s.layer.id) return x; const { color: _was, ...rest } = x; return color ? { ...rest, color } : rest; }) }))} />) : null;

  return (
    <section className="maps-view" aria-label="Maps" data-space={space ?? undefined} data-dark={space || dark ? '' : undefined} {...(space ? { 'data-under': 'dark', 'data-to-edge': '' } : {})} onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { if (measuring) measure(); else if (open || wayTo) { setOpen(null); setWayTo(null); } else { setThing(null); setPlanet(null); } } }}>
      <ToolbarUndoFrom undo={undo} redo={redo} canUndo={canUndo} canRedo={canRedo} />
      {one ? <><OneBarTools app="maps" fixed={tools} name={menu} /><ToolbarControls label="Search" tab={ONE_BAR}><div className="one-bar-field maps-bar" data-least={200}>{search}</div></ToolbarControls></> : <><ToolbarControls label="Search" place="view">{search}</ToolbarControls><AppMenu label="Maps" entries={[...layers, ...menu]} /></>}
      <div className="maps-under" hidden={!!space}>
        <EarthView ref={earth} dark={dark} start={kept.view} places={visible} home={home ?? undefined} chosen={open?.is === 'place' ? open.id : null} lines={lines} points={dots} chosenPoint={open?.is === 'point' ? open.key : null} cities={cities} day={nightAt} drawing={measuring}
          onView={setView} onPress={press} onPlace={(id) => { if (measuring || id === 'goal') return; setWayTo(null); setPutAway(true); setOpen(id === 'home' ? { is: 'here' } : { is: 'place', id }); }} onPoint={(key) => { setWayTo(null); setPutAway(true); setOpen({ is: 'point', key }); }} onMove={(id, to) => { if (id === 'goal') { setOpen({ is: 'pressed', spot: to }); setWayTo(null); return; } change((m) => ({ ...m, places: m.places.map((p) => (p.id === id ? { ...p, lat: near(to.lat), lon: near(to.lon) } : p)) })); }} onOut={() => goSpace('planets')} onReach={setReached} />
      </div>
      {space === 'planets' && <PlanetsView when={when} chosen={planet} layers={planetLayers} at={orrery} onAt={setOrrery} onEarth={() => goSpace(null)} onChoose={(id) => { if (measuring) { if (id) setPair((p) => (p.length === 1 && p[0] !== id ? [p[0]!, id] : [id])); } else setPlanet(id); }} />}
      {space === 'sky' && <SkyView at={here} when={when} chosen={thing} layers={skyLayers} look={look} onLook={setLook} onChoose={setThing} />}
      <div className="maps-cards">{problem ? <Card label="This map" title="This map can’t be read" line={problem} /> : card}</div>
      <div className="maps-foot">{levels}</div>
      <div className="maps-corner">
        {(space || dayNight) && <Popover label="Time" className="maps-time-pop" side="top" align="end" trigger={<button type="button" className="glass-over maps-hour"><b>{hourWords(when).split(', ').slice(0, -1).join(', ')},</b> {hourWords(when).split(', ').pop()}</button>}>{time}</Popover>}
        {!space && <p className="maps-credit">{view.zoom >= STREETS_FROM ? (reached ? <>OpenFreeMap © OpenMapTiles <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></> : 'The streets can’t be reached right now. What you looked at before still shows.') : 'Natural Earth'}</p>}
      </div>
      {note && <p className="maps-said" role="status">{note}</p>}
      <Dialog open={sheets !== null} onOpenChange={(o) => { if (!o) setSheets(null); }} title="Show a sheet’s places" description="Its first row needs Latitude and Longitude, or City. The sheet stays as it is, and the map follows it.">
        {sheetProblem && <p className="maps-small" role="alert">{sheetProblem}</p>}
        <ul className="maps-pick">{(sheets ?? []).flatMap((w) => w.sheets.map((s) => <li key={`${w.name}/${s}`}><button type="button" onClick={() => void addSheet(w.name, s)}><b>{w.name}</b><span>{w.sheets.length > 1 ? s : ''}</span></button></li>))}</ul>
        {sheets?.length === 0 && <p className="maps-small">No sheets yet.</p>}
      </Dialog>
    </section>
  );
}
