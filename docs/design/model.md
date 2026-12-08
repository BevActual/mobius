# Model

Andrew asked for Model on 2026-12-08 ("We should add publish motion and model"). This is the short plan the app is built
from. The survey that proposed it is `docs/design/creative-apps.md`.

## What it is

3D parts for making things: brackets, boxes, enclosures, knobs, stands, things to 3D print or send to a workshop. You
build a part from solid shapes that add to it or cut into it, each one still there to change later (a hole moved, a box
made taller). It competes with Tinkercad and the simple end of Fusion and Shapr3D. It is not for characters, scenes or
rendering (Blender's ground), and not full engineering CAD (drawings, tolerances, assemblies of hundreds of parts).

It is an app, not part of Design or Canvas: those are 2D, and a 3D part needs its own view, units and exports.

## The kernel: Manifold

The spike (2026-12-08) tried three Rust kernels on the cuts people actually make: a hole right through a plate, a box cut
flush with a face, a ball cut out of a corner, a ball joined to a box, thirty cuts in a row.

| Kernel | Licence | Result |
| --- | --- | --- |
| truck 0.6 (B-rep, what the survey named) | Apache-2.0 | Box-on-box works. Every cut with a curved shape or a flush face failed. |
| monstertruck 0.4.3 (truck's fork) | Apache-2.0 | Flush box cuts work. Every curved cut failed, even its own example's. |
| boolmesh 0.2.3 (pure Rust, Manifold's method) | MPL-2.0 | Everything worked. 30 cuts in 0.4 s. |
| **Manifold 3.5 (`manifold3d` 0.4.2)** | Apache-2.0 / MIT | **Everything worked, volumes right. 30 cuts in 0.04 s.** |

Manifold is the library OpenSCAD now uses, and its output is always a closed, printable solid. It is C++ built by cargo
through CMake (23 s cold, without its TBB threads), which the Windows build already has from the Chromium engine. The
B-rep kernels stay a later option for STEP export, once their booleans hold up.

Manifold works on meshes, so curves are made of many flat faces (fine enough to print; set per part). STEP export and
true fillets wait; rounded edges come from Manifold's own rounding (part 2).

## The file

A part is one JSON file in `workspace/cad/<folder>/<name>.json`. Sizes are millimetres; `at` is where the shape's base
centre sits; `turn` is degrees about x, y and z. Shapes apply in order: `add` joins, `cut` takes away, `keep` keeps only
the overlap.

```json
{
  "version": 1,
  "shapes": [
    { "id": "s1", "name": "Plate", "kind": "box", "size": [60, 40, 5], "at": [0, 0, 0], "op": "add", "colour": "#7c8cff" },
    { "id": "s2", "name": "Hole", "kind": "cylinder", "r": 3, "h": 5, "at": [-22, -12, 0], "op": "cut" },
    { "id": "s3", "name": "Post", "kind": "cylinder", "r": 6, "r2": 4, "h": 20, "at": [0, 0, 5], "turn": [0, 0, 0], "op": "add" }
  ]
}
```

Kinds: `box` (`size` [w, d, h]), `cylinder` (`r`, optional `r2` for a cone, `h`), `sphere` (`r`), `torus` (`r`, `tube`),
`prism` (`points` [[x, y]…] and `h`: a drawn outline pulled up), `turned` (`points` [[r, z]…]: an outline spun round z).

The app's internal id is `cad` (folder, bridge and file names), because `models` already means AI models in Mobius; it
shows as **Model**.

## How it works

- The window sends the file to the host (`cad.mesh`); Rust builds each shape with Manifold, applies them in order and
  returns the triangles, the volume, the size and any shape that could not be made. Fast enough to run on every change.
- The window draws the result with its own small WebGL view (no three.js): shaded, with a floor grid, orbit, pan and
  zoom, and Front, Top, Right and 3D views. The chosen shape shows as a see-through outline (red when it cuts).
- Exports: STL and 3MF for printing, OBJ for other apps, into the part's files folder.

## Parts

1. **The app.** Shapes (box, cylinder, cone, sphere, torus), add, cut and keep; the inspector for sizes, place and turn;
   pick by clicking; drag on the floor to move; the view; STL, 3MF and OBJ export; agent guide; e2e.
2. **Drawn shapes.** A sketch on a face or the floor (lines and arcs, snapped), pulled up (prism) or spun (turned);
   rounded edges; mirror and repeat (in a row or round a circle).
3. **Mobius in Model.** "A box 80 by 50 by 30 with 2 mm walls and a lid" as shapes to keep or discard; measure; check
   for printing (walls too thin, overhangs, the part fits the printer bed).
4. **Out into the world.** Bring in STL and 3MF; a part in Docs and Slides as a picture that turns; send to a slicer.

## What was built

- **Part 1:** as planned. The view is our own WebGL (flat shading with sharp edges drawn, a millimetre floor grid);
  shapes are picked by their turned boxes, which is close enough for choosing and dragging.
- **Part 2:** drawn and turned shapes from outlines on the floor (straight lines, 0.5 mm snap, starting shapes), any
  winding taken anticlockwise by the host; `round` for boxes and cylinders (the hull of corner balls or end rings, so
  rounding stays exact in Manifold, which has no fillets); copies in a row, round a circle and mirrored, made by the
  host after the shape is placed. Sketching on a face and arcs wait: the floor plus place and turn covers them for now.
- **Part 3:** Model with Mobius (the words, the shapes in order, the size and the chosen shape, with the agent guide),
  Measure between two points on the surface (a ray against the triangles, snapped to near corners), and Check for
  printing from what the host works out while building: separate pieces (Manifold's decompose), the area facing down
  more steeply than 45° above the floor, and the area flat on the floor. Thin walls are not checked yet.
- **Part 4:** Bring in STL (binary or text) and 3MF as `mesh` shapes kept in the part's files: corners in the same
  place are made one so Manifold takes it as a closed solid; it stands centred on the floor like every shape, and
  scales. Save a picture of the view as a PNG beside the part, for Docs and Slides. A part that turns inside Docs,
  and sending straight to a slicer, wait: export covers the slicer.
