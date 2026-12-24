# A CAD and a Blender competitor

Andrew, 2026-12-08: "we want a cad and blender competitor". This is the plan for it. It builds on Model
(`docs/design/model.md`), which today is Tinkercad-level: solid shapes that add, cut or keep, drawn and turned outlines,
rounded edges, copies, measure, a print check, STL/3MF/OBJ out and STL/3MF in.

## Two jobs, two apps

CAD and Blender look alike (a 3D view) but are different work:

| | CAD (Fusion, SolidWorks, Onshape, Shapr3D) | Blender |
| --- | --- | --- |
| What you make | Parts and assemblies to manufacture | Scenes, characters, animations, renders |
| Geometry | Exact solids (B-rep): true circles, faces you can pick | Meshes: vertices, edges, faces, sculpted detail |
| How | Sketches with dimensions and constraints, then features in a timeline you can edit | Direct editing, modifiers, sculpting, materials, keyframes |
| Out | STEP, drawings with dimensions, STL/3MF to print | Rendered pictures and films, glTF/FBX/OBJ for games and the web |

So the proposal is:

- **Model becomes the CAD app.** The shapes it has now stay as the quick way in; the CAD parts below are added to it.
- **A new app, Scene, is the Blender competitor**, sharing Model's 3D view code. Working name; id `scene`.

The other way is one app with a Part mode and a Scene mode. It saves an app, but the toolbars, panels, file kinds and
people differ almost everywhere, so each mode would be its own app inside one name.

## Model as CAD

The app is now called **CAD** (Andrew, 2026-12-08, so it no longer clashes with AI "models"); its id is `cad`, the same
as its folder and bridge namespace. "Model" stays as a search word.

### The kernel

Real CAD needs a B-rep kernel: exact faces and edges for fillets, chamfers, shells, picking a face to sketch on, and
STEP files. Model uses Manifold (meshes), which stays for printing, mesh shapes and speed.

| Kernel | Licence | Where it stands |
| --- | --- | --- |
| **Open CASCADE (OCCT 7.9)** | LGPL-2.1 with the Open CASCADE exception | The kernel FreeCAD, KiCad's 3D and CadQuery use. Fillets, shells, sweeps, lofts, STEP/IGES both ways. C++, about 50 MB as DLLs. |
| truck / monstertruck | Apache-2.0 | Failed curved booleans in Model's spike (2026-12-08). |
| Fornjot | 0BSD | Early; not usable for real parts yet. |
| Our own | | Years of work. |

OCCT it is (Andrew, 2026-12-08): shipped as its own DLLs beside Mobius (as the Chromium engine is) so the LGPL is met
by dynamic linking: Mobius stays MIT, OCCT's source is offered as the LGPL asks, and anyone can swap the DLLs. Rust
reaches it through a small C shim of our own (`extern "C"` functions over OCCT's C++), built into its own DLL.

Everything above the kernel is ours, as in every other app: the window, sketcher, constraint solver, feature timeline,
parameters, drawings and file format. The shim keeps OCCT behind one narrow set of calls (make a solid, boolean, fillet,
shell, read/write STEP, mesh a shape), so a kernel of our own in Rust can replace it one call at a time later, starting
with the easy ones (prisms and plane booleans), with OCCT as the check for each.

### The OCCT spike (2026-12-08)

OCCT 7.8.1 built from source as shared libraries (Release, no Draw, no visualisation, no Tcl/Tk): about 4,600 C++ files,
14 minutes on 4 cores. A part with fillets, shells and STEP needs 26 libraries, 60 MB on Linux (STEP pulls in the
document and view libraries, so the GL import library must be there to link; Windows always has it). One test part,
all in 88 ms:

| Step | Result |
| --- | --- |
| Box 60 × 40 × 20 | 48,000 mm³, exact |
| Hole r 4 flush through it (the cut truck failed) | 46,994.7 mm³ = 48,000 − π·4²·20, exact |
| Fillet r 2 on every edge, the hole's too | Done, 46,545.4 mm³ |
| Write STEP, read it back | Same volume; 1,484 entities |
| Mesh at 0.1 mm | 1,458 triangles |
| Shell 1.5 mm, open at the top | Valid on the box and on the box with the hole; **not** valid after the fillets |

The shell after fillets fails as FreeCAD's Thickness does (OCCT cannot offset the corner blends of a fillet). Shell
first and round after works and is valid, so Model's timeline does that: a shell placed after rounding is built before
it, and Model says so. Next: the `mobius-occt` crate (shim DLL + Rust calls), a Windows CI job that builds and caches
OCCT (CMake and Ninja, as the Chromium engine's job has), and Model's first B-rep feature.

### In a program of its own (2026-12-23)

The kernel is a large C++ library, and a part can bring it down or keep it busy for ever. So it runs in `mobius-cad`, a
small program installed beside Mobius that starts the first time a part needs the kernel and ends with Mobius.
`crates/mobius-occt` looks the same to the rest of Mobius: its calls go over a pipe, and the solids stay in that program
under a number.

- **A crash** loses the solids it held. The part (each component of an assembly) is built again; the shape it stops on twice is left out and named in the
  part's problems, and the rest is there. Saved files are not touched by any of this.
- **A step that takes ten minutes** is stopped the same way.
- **Two parts** can be built at the same time, as before.
- **Speed** (Linux, optimised, with Open CASCADE): a hollowed, rounded tray builds in 37 ms, 35 ms before; a plate with 64
  holes and rounded edges (54,000 triangles) in 2.13 s, 2.06 s before.
- **A new kernel call** is an entry in `wire::Op`, its line in `engine::answer`, and its method in `lib.rs`.

### What it adds, in parts

1. **Sketches.** On the floor, a plane or any flat face: lines, arcs, circles, rectangles, slots, splines; dimensions
   and constraints (equal, parallel, tangent, coincident, horizontal) solved live, fully-defined shown in black as in
   SolidWorks. A constraint solver of our own in Rust (FreeCAD's planegcs is LGPL too; ours keeps the sketcher MIT).
2. **Features in a timeline.** Extrude (join, cut, intersect, to a face), revolve, sweep, loft, fillet, chamfer, shell,
   draft, hole (counterbore, countersink, threads by standard), patterns and mirror. Each one stays editable; roll the
   timeline back to change an early sketch and the rest rebuilds, as Fusion.
3. **Parameters.** Named values and equations (`wall = 2 mm`, `width = depth * 1.5`) used in any dimension.
4. **Assemblies.** Several parts with joints (rigid, revolute, slider), interference check, exploded views, a parts list.
5. **Drawings.** Front, top, side and section views of a part with dimensions, saved as PDF and DXF.
6. **Files.** STEP and IGES in and out; STL/3MF/OBJ stay. DXF in for sketches.
7. **Mobius in CAD.** "A box 80 by 50 by 30 with 2 mm walls, a snap-fit lid and M3 bosses in the corners" built as a
   real timeline to keep or discard; "make the wall 3 mm" changes the parameter; a design check for thin walls, holes
   too close to an edge and overhangs.

Toolpaths for three-axis milling are our own (`cad_mill.rs`: OpenCAMLib is LGPL). Later: sheet metal, surface modelling.

## Scene, the Blender competitor

Its own app beside Model (Andrew, 2026-12-08). Drawn in WebGL by the window (no WebAssembly there), heavy work in
Rust. A scene is JSON in `scene/<folder>/<name>.json`, as every Mobius app keeps its files, so Mobius reads and changes
it; glTF (`.glb`) goes in and out so any 3D tool opens what it makes.

1. **The app and the view.** Objects, a scene list, move/rotate/scale with handles and keys (G, R, S, X/Y/Z as Blender),
   frames of the view, real-time PBR shading with an environment light, lights and cameras. glTF, OBJ and STL in and out.
2. **Mesh editing.** Vertex, edge and face modes; extrude, inset, bevel, loop cut, knife, merge, bridge; proportional
   editing; modifiers (subdivision surface, mirror, array, solidify, bevel, boolean).
3. **Sculpting.** Brushes (draw, clay, smooth, grab, crease, inflate) with dynamic detail, symmetry, masks.
4. **Materials and textures.** PBR materials (colour, metal, roughness, normal, emission) with a node editor, UV
   unwrapping, texture painting (Paint's brushes on the model).
5. **Animation.** Keyframes and a timeline with curves, armatures with automatic weights, shape keys; Motion's easing.
6. **Rendering.** Real-time for previews; a path tracer on the GPU (Rust, `wgpu`) for final pictures and films, with
   denoising; films go to Video.
7. **Mobius in Scene.** "A low-poly pine forest on a hill at sunset", "rig this character", "make it look like brushed
   steel" as changes to keep or discard; models made from a picture or words when an image-to-3D model is set up.

Later: physics and particles, geometry nodes, hair, video tracking.

## Between the two

A Model part goes into a Scene as a mesh (and back as a mesh shape). A Scene render goes into Slides, Docs or Video.
Both share the 3D view, the orbit/pan/zoom keys and the picture export.

## Order

One part at a time, a PR each, Model's CAD first (the kernel and sketches unlock the rest), alternating with Scene
once its part 1 is in. The first two PRs are the OCCT spike (build it on Windows CI, a fillet and a STEP file round
trip) and Scene part 1.

## Licences

OCCT: LGPL-2.1 + exception, dynamic only (Andrew's yes, 2026-12-08). glTF: open standard. `wgpu`: MIT/Apache-2.0. Blender's
own code is GPL and is not used; Blender's file format (`.blend`) is not read (it is undocumented); glTF and FBX
exports from Blender are what Scene reads.

Sources: [OCCT licence](https://dev.opencascade.org/doc/overview/html/occt_public_license.html),
[opencascade-rs](https://github.com/mkovaxx/opencascade-rs), [Fornjot](https://github.com/hannobraun/fornjot).
