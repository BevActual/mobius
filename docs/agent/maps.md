# Maps

A map is `maps/<folder>/<map>.json`:

```json
{
  "version": 1,
  "home": { "name": "Los Angeles", "lat": 34.0522, "lon": -118.2437 },
  "places": [
    { "id": "p1", "name": "Fig & Olive", "lat": 34.0612, "lon": -118.2501, "note": "Lunch with Rosa", "color": "red" }
  ],
  "lines": [{ "id": "l1", "name": "Walk by the river", "points": [[34.05, -118.24], [34.06, -118.25]] }],
  "sheets": [{ "id": "s1", "workbook": "River", "sheet": "Samples", "lat": "Latitude", "lon": "Longitude", "name": "Site", "color": "Nitrate (mg/L)" }]
}
```

- **Positions are decimal degrees**: `lat` from -90 to 90, `lon` from -180 to 180, west and south negative. Get them from `maps.find`,
  never from memory. If it finds nothing, say so and leave the place out.
- `color` of a place: `red` (the usual), `orange`, `yellow`, `green`, `blue`, `violet`, `grey`. `note` is one short line.
- `home` is where the person said they are. The sky is shown from there. Change it only when they ask.
- `lines` are drawn through their points, each `[lat, lon]`. They say how far it is, and are not a route anyone checked.
- `sheets` shows a sheet's rows as points and never copies them. `lat` and `lon` are the names in the sheet's first row (or `city` alone,
  a column of cities' names), `name` what a point is called, `color` a column of numbers that colors it. Leave out what the sheet doesn't have.
- Streets, planets and stars are not in the file. Mobius shows them by itself.
- Keep every `id`. A new thing gets a new one.
