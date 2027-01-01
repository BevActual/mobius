/** The one field that finds anything here: kept places, a position, a city, what the streets name, a planet or a star. Only Enter asks OpenStreetMap. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Contact } from '@mobius/shared';
import type { MapDoc } from './maps-format';
import { cityWhere, findCities, readSpot, simple, spotWords, type City } from './maps-geo';
import { MAP_ICONS } from './maps-icons';
import { PLANETS, type BodyId } from './maps-sky';
import { type SkyData, type SkyThing } from './SkyView';
import type { Pressed } from './EarthView';

export type Hit = { is: 'place'; id: string; name: string; where: string } | { is: 'spot'; spot: Pressed & { name: string; where: string }; zoom?: number } | { is: 'sky'; thing: SkyThing; name: string; where: string } | { is: 'look'; words: string; name: string; where: string };
const nameOf = (h: Hit) => (h.is === 'spot' ? h.spot.name : h.name), whereOf = (h: Hit) => (h.is === 'spot' ? h.spot.where : h.where);
/** How near a city is shown: a big one from further off. */
export const cityZoom = (c: City): number => (c.people > 5e6 ? 10 : c.people > 5e5 ? 11 : 12.5);

export function MapsSearch({ map, cities, sky, space, named, onHit, focus }: { map: MapDoc; cities: readonly City[]; sky: SkyData | null; /** Looking at planets or stars: they come first. */ space: boolean; named: (w: string) => (Pressed & { name: string })[]; onHit: (h: Hit) => void; focus: number }) {
  const [text, setText] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0), [people, setPeople] = useState<Contact[]>([]), [found, setFound] = useState<{ words: string; hits: Hit[]; problem?: string } | null>(null), [looking, setLooking] = useState(false);
  const field = useRef<HTMLInputElement>(null), asked = useRef(0), typed = text.trim();
  useEffect(() => { if (focus) { field.current?.focus(); field.current?.select(); } }, [focus]);
  useEffect(() => {
    if (typed.length < 2 || space) { setPeople([]); return undefined; }
    let still = true;
    const t = setTimeout(() => void window.mobius.contacts?.search(typed, 8).then((r) => { if (still) setPeople(Array.isArray(r) ? r.filter((p) => p.addresses.length) : []); }).catch(() => undefined), 120);
    return () => { still = false; clearTimeout(t); };
  }, [typed, space]);
  const hits = useMemo((): Hit[] => {
    if (typed.length < 2) return [];
    if (found?.words === typed) return found.hits;
    const w = simple(typed), out: Hit[] = [], starts = (s: string) => simple(s).split(' ').some((_, i, all) => all.slice(i).join(' ').startsWith(w)) && w !== '';
    const spot = readSpot(typed);
    if (spot) out.push({ is: 'spot', spot: { ...spot, name: spotWords(spot), where: 'A position' }, zoom: 14 });
    for (const p of map.places) if (starts(p.name)) out.push({ is: 'place', id: p.id, name: p.name, where: 'On your map' });
    const up: Hit[] = [];
    for (const id of ['Sun', 'Moon', ...PLANETS.filter((p) => p !== 'Earth')] as BodyId[]) if (starts(id)) up.push({ is: 'sky', thing: { is: 'body', id }, name: id, where: id === 'Sun' ? 'Our star' : id === 'Moon' ? 'The Moon' : 'Planet' });
    for (const s of sky?.stars ?? []) if (s[4] && starts(s[4])) up.push({ is: 'sky', thing: { is: 'star', name: s[4] }, name: s[4], where: 'Star' });
    for (const c of sky?.constellations ?? []) if (starts(c.name) || starts(c.means)) up.push({ is: 'sky', thing: { is: 'constellation', name: c.name }, name: c.name, where: `Constellation, ${c.means}` });
    const down: Hit[] = [
      ...people.slice(0, 3).flatMap((p): Hit[] => p.addresses.slice(0, 2).map((a) => ({ is: 'look', words: a.value.replace(/\s*\n\s*/g, ', '), name: p.name, where: `Contacts: ${a.value.replace(/\s*\n\s*/g, ', ')}` }))),
      ...findCities(cities, typed, space ? 3 : 5).map((c): Hit => ({ is: 'spot', spot: { lat: c.lat, lon: c.lon, name: c.name, kind: 'city', where: cityWhere(c) }, zoom: cityZoom(c) })),
      ...named(typed).map((n): Hit => ({ is: 'spot', spot: { ...n, where: `${n.kind ? `${n.kind[0]!.toUpperCase()}${n.kind.slice(1)}, in` : 'In'} view` }, zoom: 16.500 })),
    ];
    out.push(...(space ? [...up.slice(0, 7), ...down] : [...down, ...up.slice(0, 3)]));
    if (!spot) out.push({ is: 'look', words: typed, name: `Look up “${typed}”`, where: 'Sent to OpenStreetMap when you choose this' });
    return out.slice(0, 11);
  }, [typed, found, map.places, sky, people, cities, space, named]);
  // What Enter does: the first that starts with what was typed, else look it up. In space nothing is looked up unless chosen.
  useEffect(() => { const w = simple(typed), first = hits.findIndex((h) => h.is !== 'look' && simple(nameOf(h)).startsWith(w)); setAt(Math.max(0, first >= 0 || found?.words === typed || space ? first : hits.findIndex((h) => h.is === 'look' && h.words === typed))); }, [hits]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = async (h: Hit | undefined) => {
    if (!h) return;
    if (h.is !== 'look') { onHit(h); setOpen(false); setText(nameOf(h)); field.current?.blur(); return; }
    const mine = ++asked.current;
    setLooking(true);
    const r = await window.mobius.maps?.find(h.words);
    if (mine !== asked.current) return;
    setLooking(false);
    const places = r?.ok ? r.places.map((p): Hit => ({ is: 'spot', spot: { lat: p.lat, lon: p.lon, name: p.name, kind: p.kind, where: p.where }, zoom: ['country', 'state', 'region'].includes(p.kind) ? 5 : ['city', 'town', 'administrative'].includes(p.kind) ? 11 : 16.500 })) : [];
    if (places.length === 1) { onHit(places[0]!); setOpen(false); setText(nameOf(places[0]!)); field.current?.blur(); return; }
    setText(h.words);
    setFound({ words: h.words, hits: places, ...(places.length ? {} : { problem: r?.ok ? 'OpenStreetMap knows no such place. A street with its city works best.' : (r?.message ?? 'Maps is not available.') }) });
  };
  const shown = open && typed.length > 1 && (hits.length > 0 || !!found?.problem);
  return (
    <div className="maps-search glass-over" role="search">
      {MAP_ICONS.find}
      <input ref={field} type="text" role="combobox" aria-label={space ? 'Search a planet, moon or star' : 'Search a place'} aria-expanded={shown} aria-controls="maps-hits" aria-autocomplete="list" aria-activedescendant={shown && hits[at] ? `maps-hit-${at}` : undefined} placeholder={space ? 'Search a planet, moon or star' : 'Search a place'} value={text} spellCheck={false}
        onChange={(e) => { asked.current += 1; setLooking(false); setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setAt((n) => (hits.length ? (n + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length : 0)); } else if (e.key === 'Enter') { e.preventDefault(); void choose(hits[at]); } else if (e.key === 'Escape') { e.stopPropagation(); if (text) { setText(''); setFound(null); } else field.current?.blur(); } }} />
      {looking ? <i className="maps-looking" role="status" aria-label="Looking it up" /> : text && <button type="button" className="maps-x" aria-label="Clear the search" onPointerDown={(e) => e.preventDefault()} onClick={() => { setText(''); setFound(null); field.current?.focus(); }}>{MAP_ICONS.close}</button>}
      {shown && <div className="maps-hits">
        {found?.words === typed && found.problem && <p role="alert">{found.problem}</p>}
        <ul id="maps-hits" role="listbox" aria-label="Found">
          {hits.map((h, i) => <li key={`${h.is}:${nameOf(h)}:${i}`} id={`maps-hit-${i}`} role="option" aria-selected={i === at} onPointerDown={(e) => e.preventDefault()} onPointerMove={() => setAt(i)} onClick={() => void choose(h)}><b>{nameOf(h)}</b><span>{whereOf(h)}</span></li>)}
        </ul>
        {found?.words === typed && hits.length > 0 && <p className="maps-credit">© OpenStreetMap contributors</p>}
      </div>}
    </div>
  );
}
