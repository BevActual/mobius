# CAD: a part's file

A part is `cad/<folder>/<name>.json`: solid shapes, sizes in millimetres, applied in order. The first shape that adds
starts the part; each `add` joins to it, each `cut` takes away from it, and `keep` keeps only where they overlap.

```json
{
  "version": 1,
  "shapes": [
    { "id": "s1", "name": "Plate", "kind": "box", "size": [60, 40, 5], "at": [0, 0, 0], "op": "add", "colour": "#7c8cff" },
    { "id": "s2", "name": "Hole", "kind": "cylinder", "r": 3, "h": 5, "at": [-22, -12, 0], "op": "cut" },
    { "id": "s3", "name": "Post", "kind": "cylinder", "r": 6, "r2": 4, "h": 20, "at": [0, 0, 5] },
    { "id": "s4", "name": "Knob", "kind": "sphere", "r": 5, "at": [0, 0, 25], "turn": [0, 0, 0] }
  ]
}
```

- **at** is where the shape's base centre sits: x right, y back, z up. Every shape is made standing on z = 0 and
  centred on x and y, then turned, then moved to `at`. **turn** is degrees about x, then y, then z.
- **Kinds:** `box` (`size` [width x, depth y, height z]), `cylinder` (`r`, `h`; `r2` the top's radius, 0 for a cone),
  `sphere` (`r`; it sits on its base), `torus` (`r` to the middle of the ring, `tube` its thickness's radius),
  `prism` (`points` [[x, y]…] an outline, counter-clockwise, pulled up `h`; `down: true` pulls it down its own z instead, as a shape drawn on a face and cut into the part), `turned` (`points` [[r, z]…] an outline
  spun round the z axis: a vase, a knob, a bottle). An outline may keep `constraints` (edge e runs point e to e+1):
  {kind:"length",edge,value}, horizontal/vertical {edge}, equal/parallel/perpendicular {edges:[a,b]}, fix {point,at},
  radius {edge,value} (an arc), tangent {point} (the edges meeting there run smoothly). Change `points` so they still
  hold, or drop the rules you break. `bulges` (one a point, as DXF: tan of a quarter of the turn, + anticlockwise) makes
  edge e an exact arc: 1 a half circle bowing out of a counter-clockwise outline; 0 or left out is straight.
- `gear`: real involute teeth. `teeth`, `m` (its module: two gears mesh when it is the same), `h`, `slant` in degrees for
  helical teeth (`double: true` slants them both ways), `inside: true` for a ring gear with `r` its rim's radius. Two
  gears mesh with their middles (teeth1 + teeth2) * m / 2 apart, a ring and the gear inside it (ring - gear) * m / 2;
  a tooth of one must face a gap of the other (a tooth stands at 0 degrees; turn one by 180 / teeth when both have one
  there). Meshing outer gears slant opposite ways; a ring and the gear in it the same way.
- **op**: `add` (the default, left out), `cut` or `keep`. A cut only takes away from what comes before it.
- **round** (box and cylinder): rounds every edge by that many mm. A box with `edges` "upright" rounds only its four upright
  corners, up to half its width: a plate or a case that lies flat.
- **Drawings**: the person makes them from the part (CAD > Make a drawing…): front, top, right and corner views with
  sizes, saved beside the part as `<name> drawing.dxf` or `.svg`. Change the part, not the drawing file.
  `drawing` beside `shapes` holds its tolerances: `{"sizes":{"d20":"H7","width":"±0.1","height":"+0.2/-0"},"general":"m",
  "surface":"3.2"}`. Size keys are `width` (x), `depth` (y), `height` (z) and `d` with a round hole's diameter in mm.
  A tolerance is an ISO 286 fit (H for holes; d, f, g, h, k, m, n, p for shafts; grades 6 to 11, to 500 mm), ± a number, or
  over/under. `general` is ISO 2768-1 for sizes not marked (f, m, c or v), `surface` the roughness Ra in micrometers. Mark
  only the sizes that must fit something: every tight tolerance costs money.
- **Parameters**: `params` [{`name`, `expr`}] beside `shapes` holds named sizes and sums (`{"name":"wall","expr":"2"}`,
  `{"name":"width","expr":"depth * 1.5"}`; + − * / ^, brackets, sqrt/min/max/round, sin/cos/tan in degrees, 2in/3cm).
  A shape's `exprs` {"size.0":"width","h":"wall * 2","at.2":…} keeps the sum each size was made from (keys size.0-2, r,
  r2, h, tube, round, d, t, at.0-2, turn.0-2); the number in the field must equal it. A length or radius rule may
  keep one too, as `expr` ({kind:"length",edge:0,value:30,expr:"width"}); the window moves the outline to fit when the
  parameter changes. To change a design, change the parameter and every size made from it, or ask the person to.
- **Finishes** work on everything above them in the list (no `at`, `op` or copies): `fillet` {`r`} rounds edges,
  `chamfer` {`d`} bevels them, both with `edges` "top", "bottom" or "upright" (left out: all); `shell` {`t`} hollows
  it to walls `t` thick, `open` "bottom" (left out: the top). Put a shell above any rounding: hollowing a rounded body
  fails. They need CAD's exact kernel; without it they are listed as left out.
- **Assemblies**: a machine, or anything of several pieces, has `components` [{`id`, `name`, `finish`, `colour`}] beside
  `shapes`, and each shape says which it is `in`. Each component is a solid of its own: a cut, a keep or a finish works only on the
  shapes of its own component, so holes that line up are cut in each. Leave a little room between pieces (0.05 mm for a sliding fit).
  Finishes: `plastic`, `steel`, `polished`, `cast` (aluminum), `black`, `brass`, `rubber`, `paint`; `colour` only to change it.
  `like` another component's id: the same shapes again, put `at` and `turn`ed about the part's middle (three planets
  of one gear: turn 0, 120, 240). `runs` {`turns`, `about` [x, y], `orbits`}: how often it turns round its own upright axis for one turn
  of the machine, and round the middle. `apart` [x, y, z]: how far it goes when taken apart (left out: worked out).
- **section** {`x`, `y`, `z`} shows the part cut away, right of x, in front of y and above z (only in the view; it is made
  whole). A component with `whole: true` is not cut: shafts, gears, balls and bolts.
- `fit: true` on a component: there only to see that the rest fits, as a circuit board in its case. It is drawn, but not
  printed, weighed or counted.
- **Copies**, made after the shape is placed, all doing its `op`: `repeat` {`count`, `step` [x, y, z]} in a row;
  `around` {`count`, `angle`} round the z axis (360 spreads them evenly round the circle, less spreads them from 0 to
  the angle); `mirror` ["x"] also makes it mirrored across x = 0, ["y"] across y = 0, both for four. Four holes in the
  corners of a plate: one cylinder that cuts, at [-25, -15, 0], with `mirror` ["x", "y"].
- A DXF drawing the person brought in becomes `prism` shapes: one per closed outline, named after the file, arcs as `bulges`; outlines inside others are `cut` prisms (`<name> hole N`) 2 mm taller, starting 1 mm lower. Change `h` on all of them together to change the thickness.
- `mesh` shapes are STL or 3MF files the person brought in (`file`, its link in the part's files; `size` as it came;
  `scale`, 1 as it came). Place, turn, scale, cut with or delete them, but never make one up.
- `step` shapes are solids from a STEP file the person brought in (`file`, `size`; `solid` its number in the file from 0,
  left out: all of them), exact as the file has them. Treat them as `mesh` shapes; to scale one is not possible. A file
  of several solids comes in as one component each, named as in the file. They need CAD's exact kernel.
- **Stress check** (CAD > Check > Stress check): `stress` beside `shapes` sets it up, and `cad.check` then also gives the
  highest stress, how many times the load it would take to bend it for good (`times_to_spare`) and how far it moves:
  {`of` a component's id (in an assembly; one solid at a time), `material` {`name`, `e`, `nu`, `yields`} in MPa (steel
  210000, 0.3, 235; aluminum 6061 69000, 0.33, 276; PLA 3500, 0.36, 50), `held` [{`at`, `way`}] and `loads` [{`at`, `way`,
  `force` [x, y, z] in newtons}]}. `at` is a point on a face and `way` the direction that face looks, out of the part; the
  whole face is held or pushed. Set it up only from what the person said or agreed to: say which faces, load and
  material you took. It is an estimate for a steady load: say so, and never call a part safe where someone could get hurt.
- **Toolpaths** (CAD > Drawing > Toolpaths): `mill` beside `shapes` sets up milling the part out of a block, from above
  (z up), on a three-axis machine: `{"material":"Aluminum","machine":"grbl","cutters":[{"d":6,"flutes":2},{"d":2}],
  "stock":{"side":10,"top":0}}`. `material`: Aluminum, Brass, Steel, Stainless steel, Wood, Plywood or MDF, Acrylic,
  Plastic, Foam. `machine`: `grbl` (hobby; a file for each tool), `linuxcnc` (Mach3 too) or `fanuc` (Haas too). `cutters`
  are flat end mills, `d` in mm; a cutter's `rpm`, `feed` (mm/min) and `deep` (mm each pass) are worked out where left
  out. Also `zero` (`middle`; else the block's front left corner; always its top), `tabs: false`, `slopes` (steps on
  sloped faces, 0.5), `drills` (the widest hole drilled, 13), `spindle` (its fastest) and in an assembly `of`, the
  component cut. `cad.check` then also gives `mill`: the block, minutes, each step and `notes` on what cannot be reached
  (tell the person these). `cad.export` with kind `gcode` saves the files. Speeds are starting values: say so.
- **Parts list** (CAD > Parts list…) counts components that are `like` one another, or share a name (a number or "copy"
  at its end left aside), a finish and a volume: give the same thing the same name and the right finish.
- Optional: `name`, `colour` (`#rrggbb`, the part's colour shows the first shape's), `hidden: true` (left out of the
  part), `sides` (flat sides on curves; normally chosen from the size).
- A hole through a plate is a cylinder exactly as tall as the plate, at the same height; no need to make it longer.
- Keep ids (`s1`, `s2`…) of shapes you leave alone; new shapes get new ids. Up to 300 shapes.
- After writing or changing a part, run `cad.check` on it: it builds the part as CAD does and gives its size, volume,
  pieces, the shapes left out and why, and how it would print. Fix what it finds. `cad.export` saves it as STL, 3MF,
  OBJ or STEP beside the part when the person wants a file for a printer or another CAD app. An assembly is checked piece
  by piece (`components`, each with its own `printing`), and STL and 3MF have each piece by itself, turned the way it
  prints best: an STL for each, or one 3MF with them side by side. OBJ and STEP keep it put together.
