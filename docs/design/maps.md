# Maps

Approved by Andrew on December 31, 2026, as drawn: one app from the street to the stars, not a second one called Space.

## How it is made

- **One view, four distances.** `MapsApp.tsx` holds which is shown and the one card. `EarthView.tsx` is MapLibre on a globe; `PlanetsView.tsx` and
  `SkyView.tsx` draw on a canvas of their own. The map stays alive under the other two, so coming back is at once.
- **The Earth comes with Mobius** (Natural Earth, 750 KB, loaded when Maps opens) up to zoom 5. From there the streets take over, and only then
  is anything asked of the web.
- **Streets go through the host** (`crates/mobius-host/src/apps/maps`), since the window can't reach the web. It keeps them, asks with Mobius's own name, and
  waits five seconds after no answer.
- **The sky** is turned by one matrix for the hour and the place, from Astronomy Engine, and stars by their fixed places. Tests check it against known
  sunsets, full moons and distances.
- **The way on foot** (`maps-walk.ts`) makes a graph of the zoom 14 tiles between two places and looks for the shortest walk. Lines that
  cross on one level meet; a bridge doesn't meet what is under it. No service is asked. It stops at 8 km.

## Rules

1. Where the person is is said, never taken.
2. Nothing typed is sent while it is typed. Looking up is a choice: **Look up**, Enter, **Find on the map**.
3. Looking round needs no file. The first thing kept makes one.
4. A sheet on the map is shown, not copied.
5. Say "about" where it is a guess.

## Where the streets and the search come from

| What | From | What its terms allow |
| --- | --- | --- |
| Streets | OpenFreeMap | Free, no key, no limit on viewing; keeping what was viewed is fine, collecting by program is not, beyond 3,000 tiles |
| Looking up | OpenStreetMap's Nominatim | At most one request a second from the whole app's users together, only on the person's own ask, with answers kept |

**Open:** Nominatim's rule is for the app as a whole. It fits a few people, not many. Before many use Mobius, looking up needs a service of its own or one
that is paid for. That is Andrew's call.

## Not built

- Ways by car, bike or bus: no source is free for that and fit for many people. The graph here has no one-way streets, turns or traffic.
- Photographs from above, for the same reason.
- Moons other than ours and Jupiter's four; comets and satellites, which need fresh data.
