# Rooms: a home's file

A home is `rooms/<folder>/<name>.json`: levels, walls, doors and windows in the walls, and room names, in metres. The
plan is x east (right) and y north (up the page); z is up from a level's floor. Write the whole file back with
`files.write`; keep the `id` of everything you leave alone.

```json
{
  "version": 1,
  "levels": [
    {"id":"l1","name":"Ground floor","z":0,"height":2.7}
  ],
  "walls": [
    {"id":"w1","level":"l1","a":[0,0],"b":[6,0],"thickness":0.15},
    {"id":"w2","level":"l1","a":[6,0],"b":[6,4],"thickness":0.15},
    {"id":"w3","level":"l1","a":[6,4],"b":[0,4],"thickness":0.15},
    {"id":"w4","level":"l1","a":[0,4],"b":[0,0],"thickness":0.15},
    {"id":"w5","level":"l1","a":[4,0],"b":[4,4],"thickness":0.1}
  ],
  "openings": [
    {"id":"o1","wall":"w1","kind":"door","at":1.2,"width":0.9,"height":2.1,"sill":0},
    {"id":"o2","wall":"w5","kind":"door","at":2,"width":0.8,"height":2.1,"sill":0,"swing":1},
    {"id":"o3","wall":"w3","kind":"window","at":3,"width":1.2,"height":1.2,"sill":0.9}
  ],
  "rooms": [
    {"id":"r1","level":"l1","name":"Living room","at":[2,2],"floor":"#b98a5a"},
    {"id":"r2","level":"l1","name":"Study","at":[5,2],"floor":"#8c8f9a"}
  ],
  "furniture": [
    {"id":"f1","level":"l1","kind":"sofa","at":[2,3.48],"w":2,"d":0.9,"h":0.85,"turn":0},
    {"id":"f2","level":"l1","kind":"desk","at":[5,0.425],"w":1.4,"d":0.7,"h":0.75,"turn":180,"colour":"#6f4e37"}
  ],
  "stairs": [
    {"id":"s1","level":"l1","shape":"straight","at":[0.525,2],"turn":0,"width":0.9,"step":0.25}
  ],
  "roof": {"kind":"gable","pitch":35,"overhang":0.4,"colour":"#4e5359"}
}
```

- **Walls** are the middle lines of walls, from `a` to `b`, with a `thickness` (0.1 inside, 0.2 to 0.3 outside) and
  their own `height` only when it differs from the level's. Walls meet where an end touches another wall's end or its
  side: put ends exactly on the point (same numbers) so rooms close. A wall across a room splits it in two.
- **Rooms are not drawn**: Mobius finds them where walls close round, with their floor area. A room's name and floor
  colour are kept by a point `at` inside it. Name every room you make, with its point well inside it.
- **Openings** sit in a wall: `at` is from the wall's `a` end to the middle of the opening, in metres along it. A door
  is usually 0.8 to 0.9 wide and 2.1 high with `sill` 0; a window about 1.2 wide and 1.2 high with `sill` 0.9. A
  door's `swing`: missing opens to the wall's left (seen from `a` to `b`) hinged at the start, 1 to the other side, 2
  hinged at the far end, 3 both.
- **Levels**: `z` is the floor's height above the ground and `height` floor to ceiling; a first floor is about 3 m up.
  Walls name their level.
- **Stairs** (optional list) go from their `level` to the next one up; Mobius works out how many steps that takes and
  cuts the hole in the floor above. `shape` is straight, l (a quarter turn at a landing), u (back beside itself) or
  spiral. `at` is the middle of the floor they take up, `width` the width of a step and `step` its depth. `turn` is
  degrees anticlockwise: at 0 they start up the page (north), 90 west, 180 south, 270 east. An l, u or spiral turns
  left going up, or right with `"mirror":true`. For a 3 m rise with the usual sizes, a straight one takes up
  0.9 × 3.75 m, an l 2.65 × 2.65 m, a u 1.9 × 2.65 m and a spiral 1.92 × 1.92 m: keep that floor clear, with 0.9 m
  free at the first step and where they arrive. Draw the upper level's walls round the same place.
- **Roof** (optional, one for the whole home): it is laid over the outer walls by itself, whatever their outline, and a
  lower part beside a taller one gets a roof that leans on it. `kind` is gable, hip, shed (one slope; `turn` 1 to 3
  turns its low side from the south to the east, north or west) or flat. `pitch` is in degrees (30 to 45 is usual, 5 to
  15 for a shed), `overhang` in metres. Colours: Slate `#4e5359`, Clay `#8e4632`, Brown `#6d3a2e`, Zinc `#9aa3a8`,
  Cedar `#9a7450`. Leave `roof` out for an apartment.
- Floors: Oak `#b98a5a`, Walnut `#6f4e37`, Tiles `#d9d6cf`, Slate `#5c6066`, Carpet `#8c8f9a`, Concrete `#a7a7a2`.
- Usual sizes: bedroom 3 × 3.5 to 4 × 4, bathroom 2 × 2.5, kitchen 3 × 3.5, living room 4 × 5, hall 1.2 wide.
- **Furniture** (optional list): `kind` is one of sofa, armchair, table, chair, tv-unit, shelves, rug, bed,
  double-bed, wardrobe, desk, counter, fridge, cooker, bath, shower, toilet, basin, round-table, coffee-table, stool,
  nightstand, island, plant, floor-lamp, pendant, picture. A pendant hangs from the ceiling over its middle, a picture
  hangs with its back on a wall, and lamps light their room in the evening. `at` is its middle; `w` side to
  side, `d` back to front, `h` high (leave out a size to get the usual one). `turn` is degrees anticlockwise: at 0
  its back is to the north (it faces south), 90 back to the west, 180 back to the south, 270 back to the east. Against
  a wall, put its back on the wall's face: middle = wall line + thickness/2 + d/2 into the room. `colour` is optional.
