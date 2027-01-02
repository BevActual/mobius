# 3D: a scene's file

A scene is `scene/<folder>/<name>.json`: objects, lights and cameras, in metres, z up, the floor at z = 0 (as Blender).
Write the whole file back with `files.write`; keep the `id` of every object you leave alone.

```json
{
  "version": 1,
  "world": { "colour": "#30343c", "strength": 1 },
  "camera": "cam",
  "objects": [
    { "id": "floor", "name": "Floor", "kind": "plane", "at": [0, 0, 0], "turn": [0, 0, 0], "scale": [5, 5, 1], "material": { "colour": "#2a2a2e", "metal": 0, "rough": 0.9 } },
    { "id": "ball", "name": "Ball", "kind": "sphere", "at": [0, 0, 0.5], "turn": [0, 0, 0], "scale": [0.5, 0.5, 0.5], "smooth": true, "material": { "colour": "#d4a017", "metal": 1, "rough": 0.25 } },
    { "id": "sun", "name": "Sun", "kind": "light", "at": [3, -3, 6], "turn": [40, 0, 35], "scale": [1, 1, 1], "light": { "type": "sun", "power": 3, "colour": "#fff4e0" } },
    { "id": "cam", "name": "Camera", "kind": "camera", "at": [6, -6, 4], "turn": [65, 0, 45], "scale": [1, 1, 1], "camera": { "lens": 50 } }
  ]
}
```

- **Kinds and sizes at scale 1, centred on `at`:** `cube` 2 m across (so `at` z 1 stands it on the floor), `sphere`
  radius 1, `cylinder` radius 1 and 2 m tall, `cone` the same with a point on top, `torus` ring radius 1 and tube
  0.25, `plane` 2 × 2 m lying flat. `scale` [x, y, z] stretches each way: a table top 2 × 1 m and 5 cm thick is a
  cube with scale [1, 0.5, 0.025].
- **Words** are one object of kind `text`: `"letters": {"text": "Bakery", "style": "serif", "height": 0.5, "depth": 0.1,
  "round": 0.01}`, metres; `height` is a capital's, `round` how wide its rounded edges are. `style` is `sans`, `serif`,
  `heavy`, `script` (handwritten) or `mono`; `\n` starts another line. They stand upright on `at`, centred, read from
  the front (from -y); turn z 90 to read them from +x. Cut them out of a wall, or join them to a sign, as any shape.
- **Lines** are one object of kind `line`, smooth through its points: `"line": {"form": "pipe", "thick": 0.05, "points":
  [[0, 0, 0], [0.5, 0, 0.4], {"at": [1, 0, 0.4], "sharp": true}]}`, points in metres from `at` (a point may be an object
  with `sharp` for a sharp turn and `wide`, how many times as thick the line is there; `"closed": true` brings it round).
  `form`: `pipe` (round, `thick` across: pipes, cables, handles, branches, tails), `ribbon` (`width` wide, `thick` thin: straps,
  roads, rails), `turned` (the line turned round the object's z, a wall `thick`: x is how far out, z how high; vases,
  bowls, glasses, bottles, lamp feet, columns; begin at x 0 for a floor) and `flat` (the outline from above, always closed, `thick`
  deep upwards: leaves, signs, floors with curved sides). Prefer these to many small cylinders.
- **turn** is degrees about x, then y, then z. Lights and cameras look down their own -z: turn [0, 0, 0] looks
  straight down; [90, 0, 0] looks along +y; then z turns that round (z 90 looks along -x).
- **material**: `colour`, `metal` 0 to 1, `rough` 0 (mirror) to 1 (chalk), `emit` 0 to 10 for things that glow.
  `glass` 0 to 1 (clear, tinted by `colour`; `rough` 0 for clear glass, 0.3 for frosted) and `coat` 0 to 1 (a clear
  shiny lacquer over it, as car paint has). Glass needs thickness: a sphere or a thin cube, not a plane.
  `smooth: true` shades round shapes smooth. `texture` puts a picture from the scene's files over it (the reference
  `attach` gave, e.g. `"Still life files/wood.png"`), tinted by `colour` (use `#ffffff` for its own colours).
- **light**: `type` `point` (power in watts, about 1000 for a room lamp), `sun` (strength, about 3 for daylight; only
  its turn matters), `spot` (watts, a 45° cone) or `area` (a soft box: watts, about 300; it shines the way it looks,
  down at turn [0, 0, 0]). `size` is how large the light is, in metres (a sun's in degrees): the larger, the softer its
  shadows.
- **surface** on a material makes it a real stuff rather than one color, with no picture needed: `"surface": {"kind": "wood",
  "colour": "#70431f", "size": 0.05, "depth": 0.25, "along": "x"}`. Kinds: `wood`, `planks` (floor boards), `marble`, `stone`,
  `concrete`, `brick`, `tiles`, `cloth`, `leather`, `brushed` (metal), `worn` (rusty metal), `ripples` (water, dimpled glass),
  `checks`. The material's `colour` is the brick, board or tile; the surface's is the mortar, the dark grain, the veins, the
  rust. `size` is one of it in real metres (a brick 0.22, a board 0.14, a tile 0.15, a thread 0.004), `depth` 0 to 1 how
  deep it is felt, `along` the object's axis its grain runs. Set `metal` and `rough` too: polished marble 0.12, brick 0.85,
  brushed metal `metal` 1 and 0.32. Prefer a surface to a plain color for floors, walls, furniture and cloth.
- **made** on a material is a lifelike one made by rule, with bumps and shine, at its real size; the whole material is then
  `"material": {"made": {"from": "Mossy rock", "seed": 12}}`. Use it where things are looked at closely: walls, ground,
  rocks, boards, cloth. `from` is a start: `Brick`, `Rock`, `Mossy rock`, `Layered rock`, `Gravel`, `Soil`, `Old boards`,
  `Pine floor`, `Plaster`, `Rust`, `Chipped paint`, `Steel`, `Denim`, `Knitted wool`, `Linen`, `Fallen leaves`, `Dry mud`,
  `Puddles`. Then only what differs: `metres` (it repeats after so many), `felt` (1; how strong its bumps are), `colours`
  (four), `values` by name, each 0 to 1 unless in metres:
  ground: `stones` (to 2), `largest stone` (m), `sharp`, `dry cracks`, `crumbs`, `uneven`; colors deep soil, top soil, stones, other stones.
  rock: `broken`, `size of the pieces` (m), `layers`, `cracks`, `rough`; rock, lighter, edges, veins.
  wood: `board width` (m), `rings` (m), `knots`, `weathered`, `gaps` (m), `boards differ`, `grain felt`, `polish`; wood, grain, other boards, weathered.
  brick: `joints` (m), `joints set back` (m), `worn`, `bricks differ`, `rough`, `burnt`, `mortar smeared`; brick, other bricks, burnt, mortar.
  plaster: `trowel marks`, `size of the strokes` (m), `grain`, `cracks`, `fallen off`, `stains`, `uneven`; plaster, other plaster, stains, underneath.
  metal: `painted` (0 or 1), `chipped`, `rust`, `scratches`, `dents`, `brushed`, `polish`; metal, paint, dark rust, bright rust.
  cloth: `thread` (m), `weave` (0 plain, 1 twill, 2 basket, 3 knitted), `loose`, `fuzz`, `wrinkles`, `threads differ`, `worn`; threads up, threads across, worn, unused.
  `over` is what lies on it, lowest first: `[{"kind": "moss", "much": 0.4, "size": 0.4, "deep": 0.03, "colour": "#5c6128"}]`,
  kinds `dirt`, `moss`, `wet` (water), `edges` (worn), `snow`, `leaves`. The person can change all of it in the material maker.
  For what no start comes near, give `nodes` too, wired by you (`from` stays, as what it began as): each `{"id": "a", "kind":
  "clouds", "x": 0, "y": 0, "values": {"Size": 0.3}, "colours": [], "wires": {"<input>": ["<node id>", "<its output>"]}}` (`"off": true` switches one off: its wire goes past it), and one
  of kind `material` at the end (inputs `all`, `colour`, `height`, `rough`, `metal`; value `How high` in m). Kinds, outputs after the arrow:
  patterns `clouds` (Size, Detail, Ridges, Stretched) → v; `cells` (Size, Uneven) → edge, middle, own; `bricks` (Long, Tall, Joint,
  Shifted, Rounded) → body, own, along; `stones` (Size, How many, Sharp) → height, own; `stripes` (Width, Soft, Run 0 to 2) → v, own;
  `marks` (Length, Thick, How many, Every way) → v. Changes: `math` (a, b; Do 0 add, 1 take away, 2 times, 3 larger, 4 smaller) → v;
  `levels` (a; Darkest at, Lightest at) → v; `bend` (a, by; How far) → v; `soften` (a; How wide) → v; `hollows` (a; How wide, Strong) → low, high.
  Colors: `ramp` (a; First ends, Last begins; four colors by value) → v; `mix` (a, b, much; Do 0 mix, 1 times, 2 lighten) → v; `shift` (a; Lighter,
  Stronger, Warmer) → v. Materials, → all, colour, height, rough, metal: the seven rules above; the six layers (a, much); `blend` (a, b, much);
  `join` (colour, height, rough, metal; How high) → all. Space them 240 apart in x, in the order they are wired.
  Several can stand in a group: `{"id": "g", "kind": "group", "name": "Mossy", "inside": [...], "front": [{"of": "<id inside>", "id": "much", "name":
  "Moss"}], "wires": {}}`; inside it one of kind `in` and one of kind `out`, each with `ports` `[{"id": "i1", "name": "On", "carries": "material"}]` (or
  `number`, `colour`): wires inside come from `["in", "i1"]` and into `out`'s ports, wires outside go into `i1` and come from `["g", "o1"]`. `front` puts settings on it.
- **soft** 0 to 1 on a material lets light into it: skin 0.2, wax 0.6, marble 0.3, milk 0.8. **relief** 0 to 1 raises the
  bright parts of its picture.
- **camera**: `lens` in mm (50 normal, 24 wide, 85 close). The scene's `camera` is the id pictures are taken through.
  `fstop` (e.g. 2.8) blurs what is out of focus, more the smaller it is; `focus` is how far away is sharp, in metres
  (left out: what is in the middle). `exposure` brightens (1 is twice as bright) or darkens the picture.
  `shutter` 0 to 1 blurs what moves in rendered pictures and films: how much of the time between two frames it is open
  (0.5 as a film camera).
- **world** is the light all round: its colour and `strength` 0 to 2. `"sky": "studio"` puts a photographer's soft
  boxes all round for shiny things to show, before the plain colour (best for metal, glass and products); `"sky":
  "day"` a real sky with the scene's sun in it, blue when it is high and red when it is low.
- **Looks**: Solid and Lit are quick. Rendered follows the light itself: soft shadows, reflections, glass, coats, blur
  and `sky` show there. For a finished picture, light it for Rendered: one large `area` light, a weaker one behind.
- **modifiers** change a shape without changing its corners, top first, as Blender's: `{"type": "mirror", "axes":
  [true, false, false], "merge": true}` (a copy across the object's own x through its middle; model one half),
  `{"type": "array", "count": 5, "offset": [1.5, 0, 0]}` (copies, each 1.5 of its own size on; with `"ring": 2` they stand in a ring of that
  radius instead, its middle straight ahead of the first, +y, all facing it: chairs round a table), `{"type":
  "subdivide", "levels": 2}` (rounder, 0 to 4; add `smooth: true`), `{"type": "solidify", "thickness": 0.02}` (gives
  a plane a thickness in metres), `{"type": "bevel", "width": 0.05, "segments": 3, "angle": 30}` (rounds every edge
  sharper than 30°, 5 cm across in 3 faces: hard-surface pieces stop looking like raw boxes). `"on": false` leaves one out. A cube with `subdivide` 2 makes a soft rounded blob.
- **Modifiers that bend a shape out of the one it has** work in metres and make the corners they need themselves; set
  `smooth: true` with them (edges sharper than 40° stay sharp). `{"type": "bend", "along": "z", "angle": 90, "toward": 0}`
  bends it like a rod held at its low end (`toward` in degrees round its length); `{"type": "twist", "along": "z",
  "angle": 180}`; `{"type": "taper", "along": "z", "end": 0.4, "bulge": 0.2}` (its far end that many times as wide, its
  middle fuller: legs, vases, trunks); `{"type": "ball", "amount": 0.4}` (swollen towards a ball: cushions, pebbles);
  `{"type": "bumps", "height": 0.1, "size": 0.4, "seed": 1}` (hills that high and that far apart: rocks, ground, dents;
  another `seed`, another rock); `{"type": "smooth", "amount": 0.5, "times": 10}`; `{"type": "even", "size": 0.03}` (a new
  skin of pieces that size, parts that overlap made one body: before `smooth` it melts joined shapes together);
  `{"type": "fewer", "keep": 0.2}` (the same shape in a fifth of the triangles; low-poly without `smooth: true`);
  `{"type": "wire", "thick": 0.02}` (its edges as rods: cages, lattices, frames).
- **Joining and cutting** is a modifier too: `{"type": "combine", "op": "cut", "with": [{"kind": "cylinder", "name":
  "Window", "at": [0.5, 0, 0.3], "turn": [90, 0, 0], "scale": [0.4, 0.4, 1]}]}` cuts those shapes out of the object;
  `"join"` makes them one with it, `"overlap"` keeps only what they share. Each part is a shape as in `objects` (its own
  `modifiers` too, no `id`), with its place **in metres from the object's middle**, along the object's own turn; it is
  not stretched by the object's `scale`. (Mobius adds `from`, the scale it was cut at; leave it as it is.) Let a hole's
  shape stick out on both sides, so it goes right through. Use it for doors and windows, mugs, pipes, rings, brackets.
  Put a `bevel` before it in the list, not after: it rounds the shape's own edges, not a round hole's. A `plane` has no inside and cannot be cut or cut with.
- **group**: objects with the same `"group": "Table"` are chosen and moved as one. Group what belongs together (a
  chair's legs, seat and back), with a name a person would use.
- **Animation**: an object's `keys` hold its place, turn and scale at frames, e.g. `"keys": [{"frame": 1, "at": [0, 0,
  1], "turn": [0, 0, 0], "scale": [1, 1, 1]}, {"frame": 48, "at": [3, 0, 1], "turn": [0, 0, 90], "scale": [1, 1,
  1]}]`; between keys it eases in and out (`"ease": "linear"` on a key goes straight to the next). The scene's
  `"animation": {"fps": 24, "start": 1, "end": 120}` sets the run. Cameras and lights can have keys too.
- **Things that fall**: `"falls": {"made": "wood"}` on a shape makes it drop, roll and bounce when the scene plays, from
  where it stands at the first frame, off everything else in the scene. `made` is `steel`, `wood`, `rubber` or `stone`, and
  sets its weight for its size, its bounce and its grip; `kg`, `bounce` (0 to 1) and `grip` (0 to 1) set them by hand.
  `"push": [7, 0, 0]` starts it moving, in metres a second. Do not write keys for it: how it falls is worked out by the
  app. Leave out `falls` on floors, walls and tables. Things that fall must not start inside each other: they would burst
  apart. Rest them exactly on each other, or a millimetre apart, and look at two or three frames with `scene.look`.
- **Cloth and rope**: `"hangs": {"made": "cotton"}` on a shape makes it hang, fold and lie over what is under it when the
  scene plays: a tablecloth, a flag, a curtain, a cape, a cushion. `made` is `silk`, `cotton`, `wool`, `leather` or
  `rubber`. `held` is what holds it: `edge` (its top edge), `corners` (its top corners; all four when it lies level) or
  `touching` (everything within 3 cm of something solid, and it goes along with that: a flag on its post, a cape on
  shoulders); leave it out and nothing does. `"wind": [6, 0, 0]` blows, in metres a second. A closed shape can be blown up:
  `"puff": 1.5` is one and a half times its room, for cushions and balloons. Use a plain `plane` for a sheet: it is made fine
  enough to fold by itself. A `line` with form `pipe` hangs as a rope, `edge` being one end and `corners` both. With `keys`,
  what holds it follows them. Start a tablecloth level, a few centimetres over the table, larger than it. Cloth pushes
  nothing. A sheet lies still after about two seconds, so give the scene that long, and look at a late frame.
- **Hair and fur**: `"hair": {"many": 9000, "long": 0.05, "thick": 0.0012, "curl": 0.1, "tuft": 0.5, "hang": 0.45, "vary": 0.4,
  "flat": 0.35, "colour": "#a8713f"}` on a shape grows it all over: a cat, a rug, a brush, a doll. `long` and `thick` are in
  metres; the rest go from 0 to 1: `curl`, `tuft` (how far strands lean together), `hang` (how much its weight bends it),
  `vary` (uneven), `flat` (0 stands on end, 1 lies along the shape). `"comb": [0, 1, 0]` is the way it lies, seen from the
  shape: a cat's fur lies towards its tail. `"top": true` grows it on the upper side only: grass on a mound, a moss cap.
  `many` is at most 40000 for one shape; fur on a small animal looks full from about 12000. It swings by itself as its shape
  moves. The skin shows between, so give the shape a colour near its hair's.
- **Whole places** (a forest hill, a bay, a snowy valley): never write ground or trees. Give the rules, and Mobius makes the
  land, the still water, the paths and what grows, the same every time: `"places": [{"name": "Lake", "at": [0, 0, 0],
  "chance": 7, "wide": 160, "look": "meadow", "land": {"form": "valley", "high": 18, "rough": 0.35, "worn": 0.4},
  "water": {"level": 2}, "paths": [{"goes": "top", "wide": 1.8}], "grows": ["pines", {"what": "reeds", "thick": 0.7}]}]`.
  `land` makes it one of these. `form` is hill, hills, valley, bay, island or flat; `high` metres; `rough` and `worn` 0 to 1;
  `wide` 16 to 1000. `look` is the season: spring, meadow (summer), autumn, snow
  (winter), or desert. `"village": {"houses": 24, "near": "water"}` adds houses along streets that find their own way (`near`
  path or water, or leave it out; `at` its middle; `apart` metres, `street` how wide, `vary` 0 to 1): never build them. A path `goes` top, across, along, or through points
  `[[x, y], …]` from the place's middle. `grows` is pines, trees, bushes, grass, flowers, reeds and rocks, each a name or with
  `thick` 0 to 1, `apart` metres, `vary`, `clumps` 0 to 1, `lean` and `steep` degrees, `off` metres kept off paths, and
  `near` path or water `within` metres (`"near": null` for everywhere). Another `chance` is another place by the same rules.
  Light it with `world.hour` and the weather (below). To change a place change its rules, a few numbers at a time. `hand` is
  what the person moved, cleared and raised: keep it as it is. To stand something of yours on the land, build it with its foot
  at height 0, and add `{"id": "<one object of it>", "r": <metres round it kept level>, "z": 0}` to `hand.yours`: it is lifted
  onto the ground, its group with it, and stays on it when the land changes. Characters walk on the land by themselves.
- **Many of one thing** (a meadow on a shape there is, a floor of leaves, a crowd of anything): never write the copies. Make the pattern once as a
  group, and list it beside `objects`: `"places": [{"name": "Pines", "on": "<ground id>", "off": {"id": "<path id>", "by": 1},
  "many": 130, "apart": 1.8, "vary": 0.35, "lean": 3, "flat": true, "kinds": [["pine1", "trunk1"], ["pine2", "trunk2"]]}]`.
  `name` is the group's name; `on` the id of the ground (a mesh or a plane); `off` what to keep clear and by how many metres;
  `many` at most how many; `apart` metres between two at least; `vary` 0 to 0.9 how much their size differs; `lean` degrees;
  `flat` fewer on steep ground; `kinds` the ids that make one plant each, picked by chance (leave it out when the whole group
  is one plant); `seed` another number for other places; `paint` is the person's brush: leave it. The pattern stands on its
  lowest point, wherever it is built. Its shape is kept once and drawn in each place, so thousands of them are quick; under
  about 1,000 triangles is still best.
  A hill is a mesh of a grid of corners. Characters walk on the ground of a place by themselves.
- **Time and weather** in `world`: `"hour": 18` (0 to 24) sets the scene's sun and its sky for that time, evening light at 18,
  night from 21; it is turned into a sun, `colour`, `strength` and `sky` once read. `"clouds": 0.5` (0 to 1), `"mist": 0.3`
  (hides what is far away) and `"falls": {"what": "rain", "much": 0.6}` (or snow) go with any hour. For rain, clouds 0.95 and
  mist 0.2. Rain and snow move as the scene plays.
- **People** are characters with a `person` instead of shapes: `"characters": [{"name": "Ada", "at": [0, 0, 0], "turn": [0, 0,
  90], "person": {"sex": 0, "age": 34, "height": 1.68, "weight": 0.45, "muscle": 0.5, "tone": "dark", "eyes": "brown", "mood": "smile",
  "hair": {"style": "bob", "colour": "#2a1a12"}, "wear": [{"what": "tee", "colour": "#c8553d"}, "trousers", "trainers"]}, "moves": [...]}]`.
  Use one for any human; write no objects for it and no `joints`. It stands at `at`, facing -y (`turn` is as an object's). `sex` is 0 (a woman)
  to 1 (a man), `age` 18 to 90, `height` metres, `weight` and `muscle` 0 to 1 (0.5 usual), `tone` `light`, `tan` or `dark`, `eyes`
  `brown`, `blue`, `green` or `grey`, `mood` `smile`, `serious`, `sad`, `surprised` or `asleep` (leave it out for at ease).
  - `hair.style`: `short`, `cropped`, `swept`, `pixie`, `afro`, `bob`, `long`, `ponytail`, `braid`; leave `hair` out for none. `strands` is hair
    grown strand by strand, for a close look or hair that should swing: `"hair": {"style": "strands", "colour": "#4a3020",
    "strands": {"long": 0.24, "curl": 0.15}}`, with the same numbers as hair on a shape. It draws slower: one or two people.
    A haircut by name in place of the numbers is best to begin with: `"strands": "side-part"`, or `shaved`, `cropped`, `swept-up`, `swept-back`, `fringe`,
    `curls`, `bob`, `parted`, `long`, `waves`, `long-back`. By numbers, a head has three more: `way` (`side`, `back`, `up`, `forward`), `sides` (how long
    the sides and back are next to the top, 0 to 1) and `part` (the parting: -1 at the right, 0 in the middle, 1 at the left).
  - `wear`: a top (`tee`, `tee-fitted`, `polo`, `sweater`) and a bottom (`trousers`, `cargo`, `skirt`), or an outfit (`jacket`, `shirt`,
    `denim`, `overalls`, `suit`, `blouse`); with shoes (`loafers`, `dress-shoes`, `trainers`, `ankle-boots`, `flats`) and a hat (`fedora`).
    An outfit's `colour` tints it, any other thing takes the colour as it is. `looks` holds finishes the person chose: keep it.
  - `real` gives a lifelike head in place of the plain one, for anyone seen from near by: `"real": {"faces": [{"face": 14, "share": 1}], "skin": 0.3,
    "freckles": 0.4}`. Each `face` is any whole number and is always the same made-up face; two or three with their `share` are mixed. `skin` is 0
    (lightest) to 1 (darkest), every color between; set `tone` to go with it (`light` under 0.3, `tan` under 0.62, then `dark`). `strands` hair looks
    best on it. Keep a person's `real` as it is when asked for something else.
    Its expression is `"express"`: a look by name (`smile`, `laugh`, `serious`, `angry`, `sad`, `surprised`, `afraid`, `disgusted`, `doubting`, `thinking`, `wink`,
    `kiss`, `asleep`) or its own numbers, 0 to 1, those marked ± from -1: `{"smile": 0.4, "browsUp:l": 0.6, "eyesAcross": -0.5}`. ±`browsUp`, `browsInner`,
    ±`eyesAcross` (its own left is +), ±`eyesUp`, ±`lids` (-1 closed), `squint`, `wrinkle`, ±`puff`, ±`smile`, `wide`, `dimple`, `upperLip`, `lowerLip`, `pucker`, `round`, `press`,
    `rollIn`, ±`mouthAcross`, `open`, ±`jawAcross`, `jawOut`, `chin`, `tongue`; `:l` or `:r` after a name for one side.
    Hair elsewhere grows strand by strand too: `"grows": {"beard": {"much": 0.7, "long": 0.015, "curl": 0.3, "cut": "full"}, "moustache": {"much": 0.6, "long": 0.011},
    "chest": {...}, "arms": {...}, "legs": {...}}`: `much` 0 to 1, `long` in metres, `colour` the head's when left out; a beard's `cut`: `full`, `chin`, `jaw`, `sides`.
    Its skin, each 0 to 1 with 0.5 as most are: `red`, `pores`, `oil` (how it shines), `tired` (dark under the eyes), `moles`; and `stubble`, 0 to 1.
    `makeup` on a real head: `{"lips": {"colour": "#9e2b33", "much": 0.7, "gloss": 0.3}, "lids": {...}, "line": {...}, "cheeks": {...}}`, and polish
    `"nails": {"colour": "#a3182d", "much": 1}`. `marks` are what is on the skin, at a place by name, `size` across in metres, `turn` in degrees:
    `"marks": [{"kind": "scar", "at": "left cheek", "size": 0.04, "turn": 40}, {"kind": "tattoo", "at": "right forearm", "what": "rose", "size": 0.1}]`.
    Kinds: `mole`, `birthmark`, `bruise`, `scar` (`what`: `thin`, `raised`, `stitched`, `burn`) and `tattoo` (`what`: `rose`, `swallow`, `anchor`,
    `compass`, `mandala`, `moon`, `sun`, `mountains`, `wave`, `feather`, `branch`, `heart`, `snake`, `arrow`, and round a limb `lines`, `band`, `knot`;
    or `"words": "Always"`). Places on the face: `forehead`, `nose`, `chin`, and `left` or `right` with `cheek`, `cheekbone`, `temple`, `eyebrow`, `jaw`,
    `side of the lip`. On the body: `chest`, `belly`, `upper back`, `lower back`, `back of the neck`, and `left` or `right` with `chest`, `shoulder`,
    `shoulder blade`, `ribs`, `side of the neck`, `upper arm`, `inner arm`, `forearm`, `inner forearm`, `wrist`, `hand`, `thigh`, `outer thigh`, `shin`,
    `calf`, `ankle`, `foot`. What clothes cover is not seen. Keep `at` as numbers and `lines` where they are: someone placed or drew those by hand.
  - `face` has features from -1 to 1: `noseWide`, `noseLong`, `noseOut`, `noseHump`, `bridgeWide`, `noseCurve`, `noseTip`, `noseTipWide`, `nostrils`,
    `noseHigh`, `mouthWide`, `lips`, `upperLip`, `lowerLip`, `cupidsBow`, `mouthCorners`, `mouthHigh`, `mouthOut`, `laughLines`, `chinLong`, `chinWide`,
    `chinOut`, `chinCleft`, `jaw`, `jawOut`, `jawDrop`, `cheeks`, `cheekBones`, `cheeksHigh`, `cheeksHollow`, `headWide`, `headLong`, `headDeep`,
    `faceFull`, `foreheadHigh`, `foreheadOut`, `temples`, `eyesBig`, `eyesTurn`, `eyesApart`, `eyesOpen`, `eyesHigh`, `eyesInner`, `lidFold`, `eyeBags`,
    `browsHigh`, `browsTilt`, `browsOut`, `ears`, `earsOut`, `earLobes`, `earsHigh`, `earsPointed`. Vary these, age and build so a crowd is not one face.
  - `build` is the same for the body: `shoulders`, `chest`, `chestDeep`, `pecs`, `bust`, `back`, `taper`, `torsoLong`, `waist`, `waistHigh`, `belly`,
    `pregnant`, `hips`, `hipsWide`, `seat`, `upperArmLong`, `foreArmLong`, `deltoids`, `upperArmMuscle`, `upperArmThick`, `foreArmMuscle`, `foreArmThick`,
    `wrists`, `handsBig`, `fingersLong`, `fingersThick`, `thighLong`, `shinLong`, `thighMuscle`, `thighThick`, `knees`, `calfMuscle`, `calfThick`,
    `legsBow`, `ankles`, `feetBig`, `feetWide`, `neckLong`, `neckThick`, `doubleChin`. Start with `weight` and `muscle`; use these for what they
    can't say. Arms, hands, legs, feet, eyes, cheeks and ears can differ by side: `"handsBig:l": 0.4` is the left alone.
  - A lifelike person (one with `real`) talks in an animation with `"says": [{"words": "Hello, my friend.", "start": 10}]` beside `moves`: the mouth
    shapes come from the words, written as they sound in English (write a number or a short form out). `start` is a frame; leave `end` out for an
    ordinary pace; lines must not overlap. `much` (0.1 to 2, 1 usual) is how far the mouth goes. There is no sound. The face changes with
    `"looks": [{"frame": 1, "look": "serious"}, {"frame": 60, "look": "smile"}]`: each is a look by name or sliders as in `express`, and stays until the
    next. It blinks and looks about a little by itself, unless `"lively": false`. Use the move `talk` with it, and make the animation long enough.
- **Characters** are groups with bones, listed beside `objects`: `"characters": [{"name": "Robot", "moves": [{"move": "walk",
  "start": 1, "end": 60}, {"move": "wave", "start": 60, "end": 110}]}]`. `name` is the group's name. Leave `joints` out for a new one: they are
  worked out from its shapes, which must stand upright on the floor facing -y, arms out to the sides a little. Keep the
  `joints` that are there. Never key or move a character's own objects to animate it: they stay as built.
  - `move` is one of `stand`, `walk`, `run`, `sprint`, `sneak`, `jump`, `wave`, `point`, `look`, `talk`, `sit`, `crouch`, `dance`, `pick`,
    `reach`, `push`, `kneel`, `punch`, `sword`, `roll`, `swim`, `fall`, one after another, none overlapping.
    `speed` (1) and `turn` (degrees to its left from the way it was built facing; the walk goes that way) are optional. A
    walk covers about 1.1 of its leg's length a second (half its height), a run about 3. Make `"animation"` long enough for the last.
  - `blend` is the seconds one move takes to become the next (0.3), `"watch": true` turns its head to the scene's
    camera, `"path": [[1, -2], [3, -2.5]]` takes its walks through those places on the floor from where it stands, and
    `"float": true` leaves it at its height rather than standing on the floor (swimming, flying).
  - For anything the moves do not have, hold `poses`: `"poses": [{"frame": 30, "pose": {"spine": [10, 0, 0], "limbs":
    {"upperArmR": [0.3, -0.6, 0.8], "lowerArmR": [0.1, 0.2, 1]}}}]`. `hips`, `spine` and `head` are degrees [bent forward, turned to its
    left, tipped to its left]. Each limb is the way it points, [forward, to its left, up]: `upperArmL`, `lowerArmL`, `handL`,
    `thighL`, `shinL`, `footL`, and the same with `R`. An arm hanging down is [0, 0.2, -1] on the left and [0, -0.2, -1] on
    the right; a limb left out is as built. It eases between poses; one inside a move is come to and left again. `lift` takes it off the
    floor, in leg lengths. See how it looks with `scene.look` and `"frames": [1, 30, 60, 90]`.
- `"cut": true` on a material makes what is see-through in its picture a hole: leaves, a fence, a lace edge.
- `mesh` objects were brought in from glTF (`mesh` {`positions`, `indices`}): move, turn, scale or recolour them, but
  leave their numbers as they are.
- After writing or changing a scene, run `scene.check` on it: it says each object's size and height, which objects the
  camera's picture takes in fully, partly or not at all, and what looks wrong (under the floor, broken meshes, no
  camera or light). Then see it with `scene.look`: once through the camera, and once with `"from": "around"` for four
  sides at once. Fix what it finds and what does not look right (floating or sunken parts, holes that did not go
  through, too dark or too bright), and look again.
