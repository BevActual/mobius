/** The rest of today from Calendar, for its places: which events say where they are, and what that is on the map. */
import { useEffect, useMemo, useState } from 'react';
import type { CalendarEvent } from '@mobius/shared';
import type { MapDoc, Spot } from './maps-format';
import { findCities, isPlain, readSpot, simple, type City } from './maps-geo';

const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** A call isn't somewhere to go. */
const ONLINE = /https?:|zoom|teams|google meet|webex|\bcall\b|\bphone\b|\bonline\b/i;
/** Today's events that are somewhere and aren't over, the next first. */
export function comingUp(events: readonly CalendarEvent[], now: Date): CalendarEvent[] {
  return events.filter((e) => !e.allDay && e.location.trim() && !ONLINE.test(e.location) && +new Date(e.end) > +now && dayOf(new Date(e.start)) === dayOf(now)).sort((a, b) => +new Date(a.start) - +new Date(b.start));
}
/** Where words are, from what is already here: a kept place, a position or a city. Nothing is asked of the web. */
export function knownSpot(words: string, map: MapDoc, cities: readonly City[]): (Spot & { name: string }) | null {
  const w = simple(words), kept = map.places.find((p) => simple(p.name) === w) ?? map.places.find((p) => simple(p.name).length > 3 && w.startsWith(simple(p.name)));
  if (kept) return { lat: kept.lat, lon: kept.lon, name: kept.name };
  const spot = readSpot(words); if (spot) return { ...spot, name: words };
  const city = findCities(cities, words, 1).find((c) => isPlain(c, words));
  return city && /^[^\d]+$/.test(words) ? { lat: city.lat, lon: city.lon, name: city.name } : null;
}
export function useDay(): { coming: CalendarEvent[]; now: Date } {
  const [events, setEvents] = useState<CalendarEvent[]>([]), [now, setNow] = useState(() => new Date()), day = dayOf(now);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => {
    let still = true;
    const read = () => void window.mobius.calendar?.events(day, day).then((r) => { if (still && Array.isArray(r)) setEvents(r); }).catch(() => undefined);
    read();
    const off = window.mobius.calendar?.onChanged?.(read);
    return () => { still = false; off?.(); };
  }, [day]);
  return { coming: useMemo(() => comingUp(events, now), [events, now]), now };
}
