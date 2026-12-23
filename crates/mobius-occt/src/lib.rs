//! CAD's exact solids (docs/design/cad-and-3d.md): Open CASCADE, reached through Mobius's own small shim library
//! (`shim/`, a few plain C calls) that is opened the first time CAD needs it. Open CASCADE is LGPL-2.1: it and the shim
//! ship as their own libraries beside Mobius and are never linked into it, so Mobius stays MIT and builds without them.
//!
//! The calls are kept few on purpose (solids, place, join/cut/keep, round, hollow, STEP, triangles), so a kernel of
//! Mobius's own can take them over one at a time, with this one as the check.
//!
//! Where the library is looked for: `MOBIUS_OCCT` (the library itself, or its folder), then an `occt` folder beside
//! Mobius's program, then beside the program itself.

mod ffi;

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// The shim's file name on this system.
pub const LIBRARY: &str = if cfg!(windows) { "mobius_occt.dll" } else if cfg!(target_os = "macos") { "libmobius_occt.dylib" } else { "libmobius_occt.so" };

/// What CAD says when the kernel is not there.
pub const MISSING: &str = "This needs CAD’s exact kernel (Open CASCADE), which this copy of Mobius does not have yet.";

pub struct Kernel { calls: ffi::Calls }

/// An edge or a face as the kernel describes it, for choosing some by where they are rather than by number.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Piece {
    pub middle: [f64; 3],
    /// An edge: the way it runs at its middle. A face: the way it faces out, zero when it is curved.
    pub way: [f64; 3],
    pub kind: PieceKind,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PieceKind { Straight, Round, Other }
impl From<[f64; 7]> for Piece {
    fn from(c: [f64; 7]) -> Self {
        let kind = match c[6] as i32 { 0 => PieceKind::Straight, 1 => PieceKind::Round, _ => PieceKind::Other };
        Piece { middle: [c[0], c[1], c[2]], way: [c[3], c[4], c[5]], kind }
    }
}

/// A solid the kernel holds; let go when dropped.
pub struct Solid<'k> { k: &'k Kernel, h: ffi::Handle<'k> }

/// The places the shim is looked for, in order.
pub fn candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(p) = std::env::var_os("MOBIUS_OCCT").map(PathBuf::from) {
        out.push(if p.is_dir() { p.join(LIBRARY) } else { p });
    }
    if let Some(dir) = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf)) {
        out.push(dir.join("occt").join(LIBRARY));
        out.push(dir.join(LIBRARY));
    }
    out
}

/// The kernel, opened once; or why it cannot be (no library found, or one that would not open).
pub fn kernel() -> Result<&'static Kernel, String> {
    static KERNEL: OnceLock<Result<Kernel, String>> = OnceLock::new();
    KERNEL
        .get_or_init(|| {
            let found = candidates().into_iter().find(|p| p.is_file()).ok_or_else(|| MISSING.to_owned())?;
            Kernel::open(&found)
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// A 3 × 4 matrix, row by row, that turns about x, then y, then z (degrees), as CAD's shapes turn.
pub fn turn_matrix(rx: f64, ry: f64, rz: f64) -> [f64; 12] {
    let (sx, cx) = rx.to_radians().sin_cos();
    let (sy, cy) = ry.to_radians().sin_cos();
    let (sz, cz) = rz.to_radians().sin_cos();
    // R = Rz · Ry · Rx
    [
        cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx, 0.0,
        sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx, 0.0,
        -sy, cy * sx, cy * cx, 0.0,
    ]
}

impl Kernel {
    /// The shim at `path`, if it opens and is the version this Mobius speaks.
    pub fn open(path: &Path) -> Result<Kernel, String> { Ok(Kernel { calls: ffi::Calls::open(path)? }) }

    fn solid<'a>(&'a self, h: Result<ffi::Handle<'a>, String>) -> Result<Solid<'a>, String> { h.map(move |h| Solid { k: self, h }) }

    /// A box centred on x and y, its base on z 0.
    pub fn cuboid(&self, w: f64, d: f64, h: f64) -> Result<Solid<'_>, String> { self.solid(self.calls.call3(self.calls.boxed, w, d, h)) }
    /// A cylinder standing on z 0; a cone when `r2` (the top's radius) differs.
    pub fn cylinder(&self, r: f64, r2: f64, h: f64) -> Result<Solid<'_>, String> { self.solid(self.calls.call3(self.calls.cylinder, r, r2, h)) }
    pub fn sphere(&self, r: f64) -> Result<Solid<'_>, String> { self.solid(self.calls.sphere(r)) }
    pub fn torus(&self, r: f64, tube: f64) -> Result<Solid<'_>, String> { self.solid(self.calls.torus(r, tube)) }
    /// An outline on z 0 pulled up `h`. `bulges` is empty (all straight) or one a point: edge i (point i to the next)
    /// is an exact arc, tan of a quarter of the angle it turns through, positive anticlockwise (as DXF's bulge).
    pub fn prism(&self, outline: &[[f64; 2]], bulges: &[f64], h: f64) -> Result<Solid<'_>, String> {
        self.solid(self.calls.prism(&outline.iter().flatten().copied().collect::<Vec<_>>(), bulges, h))
    }
    /// An outline of (r, z) points, with bulges as `prism`, turned a whole turn about z.
    pub fn revolve(&self, outline: &[[f64; 2]], bulges: &[f64]) -> Result<Solid<'_>, String> {
        self.solid(self.calls.revolve(&outline.iter().flatten().copied().collect::<Vec<_>>(), bulges))
    }
    /// Solids kept side by side as they are, not joined, with a name each: a machine's components.
    pub fn together<'a>(&'a self, all: &[(&Solid<'a>, &str)]) -> Result<Solid<'a>, String> {
        self.solid(self.calls.together(&all.iter().map(|(s, name)| (&s.h, *name)).collect::<Vec<_>>()))
    }
    pub fn read_step(&self, path: &Path) -> Result<Solid<'_>, String> {
        // OCCT's STEP reader keeps its settings in one place for the whole program: one file is read at a time.
        static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _one = ONE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        self.solid(self.calls.read_step(path))
    }
    /// A STEP file's solid, from its bytes.
    pub fn step_from(&self, bytes: &[u8]) -> Result<Solid<'_>, String> {
        let file = scratch("step")?;
        std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
        let got = self.read_step(&file);
        let _ = std::fs::remove_file(&file);
        got
    }
}

/// A file name of our own in the system's temporary folder.
fn scratch(ext: &str) -> Result<PathBuf, String> {
    static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.subsec_nanos());
    Ok(std::env::temp_dir().join(format!("mobius-occt-{}-{nanos}-{n}.{ext}", std::process::id())))
}

impl<'k> Solid<'k> {
    fn next(&self, h: Result<ffi::Handle<'k>, String>) -> Result<Solid<'k>, String> { h.map(|h| Solid { k: self.k, h }) }

    pub fn transformed(&self, m: &[f64; 12]) -> Result<Solid<'k>, String> { self.next(self.k.calls.transformed(&self.h, m)) }
    pub fn turned(&self, rx: f64, ry: f64, rz: f64) -> Result<Solid<'k>, String> { self.transformed(&turn_matrix(rx, ry, rz)) }
    pub fn moved(&self, x: f64, y: f64, z: f64) -> Result<Solid<'k>, String> {
        self.transformed(&[1.0, 0.0, 0.0, x, 0.0, 1.0, 0.0, y, 0.0, 0.0, 1.0, z])
    }
    /// Mirrored across the plane through the origin facing `n` (a unit vector).
    pub fn mirrored(&self, n: [f64; 3]) -> Result<Solid<'k>, String> {
        let [a, b, c] = n;
        self.transformed(&[1.0 - 2.0 * a * a, -2.0 * a * b, -2.0 * a * c, 0.0, -2.0 * a * b, 1.0 - 2.0 * b * b, -2.0 * b * c, 0.0, -2.0 * a * c, -2.0 * b * c, 1.0 - 2.0 * c * c, 0.0])
    }
    pub fn join(&self, other: &Solid<'k>) -> Result<Solid<'k>, String> { self.next(self.k.calls.boolean(&self.h, &other.h, 0)) }
    pub fn cut(&self, other: &Solid<'k>) -> Result<Solid<'k>, String> { self.next(self.k.calls.boolean(&self.h, &other.h, 1)) }
    pub fn keep(&self, other: &Solid<'k>) -> Result<Solid<'k>, String> { self.next(self.k.calls.boolean(&self.h, &other.h, 2)) }
    /// Edges rounded at `r`: the edges listed (numbered from 0), or all of them when none are.
    pub fn fillet(&self, r: f64, edges: &[i32]) -> Result<Solid<'k>, String> { self.next(self.k.calls.fillet(&self.h, r, edges)) }
    /// Hollowed to walls `thickness` thick, open at the faces listed.
    pub fn shell(&self, thickness: f64, open: &[i32]) -> Result<Solid<'k>, String> { self.next(self.k.calls.shell(&self.h, thickness, open)) }
    /// Edges bevelled back `d`: the listed edges, or every edge when none are listed.
    pub fn chamfer(&self, d: f64, edges: &[i32]) -> Result<Solid<'k>, String> { self.next(self.k.calls.chamfer(&self.h, d, edges)) }
    /// Each edge, numbered as `fillet` and `chamfer` take them: its middle, the way it runs there, and what it is.
    pub fn edges(&self) -> Result<Vec<Piece>, String> { Ok(self.k.calls.described(&self.h, false)?.into_iter().map(Piece::from).collect()) }
    /// Each face, numbered as `shell` takes them: its middle, the way it faces out (zero when curved), and what it is.
    pub fn faces(&self) -> Result<Vec<Piece>, String> { Ok(self.k.calls.described(&self.h, true)?.into_iter().map(Piece::from).collect()) }

    /// The solids in it, in order, each with its name (empty when it has none): what a STEP file holds.
    pub fn solids(&self) -> Result<Vec<(Solid<'k>, String)>, String> {
        (0..self.k.calls.solids(&self.h)?).map(|i| self.k.calls.solid(&self.h, i).map(|(h, name)| (Solid { k: self.k, h }, name))).collect()
    }

    pub fn volume(&self) -> Result<f64, String> { self.k.calls.volume(&self.h) }
    pub fn valid(&self) -> bool { self.k.calls.valid(&self.h) }
    /// How many faces and edges it has.
    pub fn counts(&self) -> Result<(usize, usize), String> { self.k.calls.counts(&self.h) }
    pub fn bounds(&self) -> Result<([f64; 3], [f64; 3]), String> { self.k.calls.bounds(&self.h) }
    pub fn write_step(&self, path: &Path) -> Result<(), String> { self.k.calls.write_step(&self.h, path) }
    /// The solid as a STEP file's bytes (in millimetres).
    pub fn step(&self) -> Result<Vec<u8>, String> {
        let file = scratch("step")?;
        self.write_step(&file)?;
        let bytes = std::fs::read(&file).map_err(|e| e.to_string());
        let _ = std::fs::remove_file(&file);
        bytes
    }
    /// Triangles for drawing, within `tolerance` of the true surface: corners, triangles and each triangle's face.
    /// The solid drawn with no perspective, looking along `look`, `right` the drawing's x (y is up the page): each
    /// line seen or hidden, as points on the page in mm.
    pub fn drawing(&self, look: [f64; 3], right: [f64; 3], tolerance: f64) -> Result<Vec<(bool, Vec<[f64; 2]>)>, String> { self.k.calls.drawing(&self.h, look, right, tolerance) }
    pub fn mesh(&self, tolerance: f64) -> Result<(Vec<f32>, Vec<u32>, Vec<u32>), String> { self.k.calls.mesh(&self.h, tolerance) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turns_as_cad_shapes_turn() {
        // 90° about z takes x to y.
        let m = turn_matrix(0.0, 0.0, 90.0);
        let x = [m[0], m[4], m[8]];
        assert!((x[0]).abs() < 1e-12 && (x[1] - 1.0).abs() < 1e-12 && x[2].abs() < 1e-12);
        // About x first, then z: y goes to z, and stays there.
        let m = turn_matrix(90.0, 0.0, 90.0);
        let y = [m[1], m[5], m[9]];
        assert!(y[0].abs() < 1e-12 && y[1].abs() < 1e-12 && (y[2] - 1.0).abs() < 1e-12);
    }

    #[test]
    fn says_plainly_when_there_is_no_kernel() {
        if std::env::var_os("MOBIUS_OCCT").is_some() { return }
        if candidates().iter().any(|p| p.is_file()) { return }
        assert_eq!(kernel().err().as_deref(), Some(MISSING));
    }

    /// Runs only where the shim is built (MOBIUS_OCCT names it): the spike's part, through the shim.
    #[test]
    fn a_holed_rounded_box_and_its_step() {
        let Ok(k) = kernel() else { return };
        let block = k.cuboid(60.0, 40.0, 20.0).unwrap_or_else(|e| unreachable!("{e}"));
        let hole = k.cylinder(4.0, 4.0, 20.0).and_then(|c| c.moved(-15.0, 0.0, 0.0)).unwrap_or_else(|e| unreachable!("{e}"));
        let holed = block.cut(&hole).unwrap_or_else(|e| unreachable!("{e}"));
        let v = holed.volume().unwrap_or_default();
        assert!((v - (48_000.0 - std::f64::consts::PI * 16.0 * 20.0)).abs() < 0.01, "{v}");
        let (faces, edges) = holed.counts().unwrap_or_default();
        assert_eq!(faces, 7);
        assert!(edges >= 15);
        let round = holed.fillet(2.0, &[]).unwrap_or_else(|e| unreachable!("{e}"));
        assert!(round.valid());
        let rv = round.volume().unwrap_or_default();
        assert!(rv < v && rv > v - 1000.0);
        let step = round.step().unwrap_or_default();
        assert!(String::from_utf8_lossy(&step[..40.min(step.len())]).starts_with("ISO-10303-21"));
        let back = k.step_from(&step).unwrap_or_else(|e| unreachable!("{e}"));
        assert!((back.volume().unwrap_or_default() - rv).abs() < 0.5);
        let (pos, tris, face) = back.mesh(0.1).unwrap_or_default();
        assert!(pos.len() > 100 && tris.len() / 3 == face.len());
        // Shell first and round after: valid, as the spike found.
        let open_top = {
            let (faces, _) = block.counts().unwrap_or_default();
            (0..faces as i32).find(|&f| block.shell(1.5, &[f]).is_ok_and(|s| s.bounds().is_ok_and(|(_, hi)| hi[2] <= 20.0 + 1e-6))).unwrap_or(0)
        };
        let hollow = block.shell(1.5, &[open_top]).unwrap_or_else(|e| unreachable!("{e}"));
        assert!(hollow.valid() && hollow.volume().unwrap_or_default() < 48_000.0 / 2.0);
        // A broken request says why rather than crashing.
        assert!(k.prism(&[[0.0, 0.0], [1.0, 1.0]], &[], 1.0).is_err());
        assert!(k.prism(&[[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]], &[0.5], 1.0).is_err());
        assert!(block.fillet(50.0, &[]).is_err());
    }

    /// Several solids keep their names and places through STEP, and touching ones stay apart.
    #[test]
    fn solids_side_by_side_keep_their_names_in_step() {
        let Ok(k) = kernel() else { return };
        let plate = k.cuboid(40.0, 40.0, 5.0).unwrap_or_else(|e| unreachable!("{e}"));
        let pin = k.cylinder(3.0, 3.0, 20.0).and_then(|c| c.moved(10.0, 0.0, 5.0)).unwrap_or_else(|e| unreachable!("{e}"));
        let both = k.together(&[(&plate, "Base plate"), (&pin, "Pin")]).unwrap_or_else(|e| unreachable!("{e}"));
        assert!((both.volume().unwrap_or_default() - 8000.0 - std::f64::consts::PI * 180.0).abs() < 1e-6);
        let file = both.step().unwrap_or_default();
        // Other programs show the product's name, not the body's inside it.
        assert!(String::from_utf8_lossy(&file).contains("PRODUCT('Pin'"));
        let back = k.step_from(&file).unwrap_or_else(|e| unreachable!("{e}"));
        let solids = back.solids().unwrap_or_else(|e| unreachable!("{e}"));
        assert_eq!(solids.iter().map(|(_, n)| n.as_str()).collect::<Vec<_>>(), ["Base plate", "Pin"]);
        let (lo, hi) = solids[1].0.bounds().unwrap_or_default();
        assert!((lo[2] - 5.0).abs() < 1e-3 && (hi[0] - 13.0).abs() < 1e-3, "{lo:?} {hi:?}");
        assert_eq!(plate.solids().map(|s| s.len()), Ok(1));
        assert!(k.together(&[]).is_err());
    }

    /// Edges and faces are described so a feature can choose them by place; a bevel takes a corner off.
    #[test]
    fn edges_and_faces_by_place_and_a_bevel() {
        let Ok(k) = kernel() else { return };
        let block = k.cuboid(20.0, 20.0, 10.0).unwrap_or_else(|e| unreachable!("{e}"));
        let edges = block.edges().unwrap_or_default();
        assert_eq!(edges.len(), 12);
        assert!(edges.iter().all(|e| e.kind == PieceKind::Straight));
        assert_eq!(edges.iter().filter(|e| (e.middle[2] - 10.0).abs() < 1e-9 && e.way[2].abs() < 1e-9).count(), 4);
        assert_eq!(edges.iter().filter(|e| e.way[2].abs() > 0.999).count(), 4);
        let faces = block.faces().unwrap_or_default();
        assert_eq!(faces.len(), 6);
        let top = faces.iter().position(|f| f.way[2] > 0.999).unwrap_or(usize::MAX);
        assert!((faces[top].middle[2] - 10.0).abs() < 1e-9);
        // Every face's way points out of the solid.
        for f in &faces { assert!(f.way[0] * f.middle[0] + f.way[1] * f.middle[1] + f.way[2] * (f.middle[2] - 5.0) > 0.0, "{f:?}"); }
        let bottom = faces.iter().find(|f| f.way[2] < -0.999).map(|f| f.middle[2]);
        assert_eq!(bottom, Some(0.0));
        let open = block.shell(1.0, &[top as i32]).unwrap_or_else(|e| unreachable!("{e}"));
        assert!((open.volume().unwrap_or_default() - (4000.0 - 18.0 * 18.0 * 9.0)).abs() < 1e-6);
        let bevel = block.chamfer(1.0, &[]).unwrap_or_else(|e| unreachable!("{e}"));
        assert!(bevel.valid());
        let v = bevel.volume().unwrap_or_default();
        assert!(v < 4000.0 - 12.0 && v > 3900.0, "{v}");
        let round = k.cylinder(5.0, 5.0, 4.0).unwrap_or_else(|e| unreachable!("{e}"));
        assert!(round.edges().unwrap_or_default().iter().any(|e| e.kind == PieceKind::Round));
        assert!(round.faces().unwrap_or_default().iter().any(|f| f.kind == PieceKind::Round && f.way == [0.0; 3]));
    }

    /// A drawing of a holed block from the front: its outline seen, the hole behind it hidden.
    #[test]
    fn a_drawing_shows_what_is_seen_and_what_is_hidden() {
        let Ok(k) = kernel() else { return };
        let block = k.cuboid(20.0, 10.0, 5.0).unwrap_or_else(|e| unreachable!("{e}"));
        let hole = k.cylinder(2.0, 2.0, 5.0).unwrap_or_else(|e| unreachable!("{e}"));
        let part = block.cut(&hole).unwrap_or_else(|e| unreachable!("{e}"));
        let front = part.drawing([0.0, 1.0, 0.0], [1.0, 0.0, 0.0], 0.01).unwrap_or_else(|e| unreachable!("{e}"));
        let seen: Vec<_> = front.iter().filter(|(h, _)| !h).flat_map(|(_, p)| p.clone()).collect();
        let (lo, hi) = seen.iter().fold(([f64::MAX; 2], [f64::MIN; 2]), |(lo, hi), p| ([lo[0].min(p[0]), lo[1].min(p[1])], [hi[0].max(p[0]), hi[1].max(p[1])]));
        assert!((lo[0] + 10.0).abs() < 1e-6 && (hi[0] - 10.0).abs() < 1e-6 && lo[1].abs() < 1e-6 && (hi[1] - 5.0).abs() < 1e-6, "{lo:?} {hi:?}");
        // The hole's sides are behind the front face: two upright hidden lines at x = ±2.
        let hidden: Vec<_> = front.iter().filter(|(h, _)| *h).collect();
        assert!(hidden.iter().any(|(_, p)| p.iter().all(|q| (q[0] - 2.0).abs() < 1e-6)), "{hidden:?}");
        assert!(hidden.iter().any(|(_, p)| p.iter().all(|q| (q[0] + 2.0).abs() < 1e-6)));
        // From the top the hole is a circle that is seen.
        let top = part.drawing([0.0, 0.0, -1.0], [1.0, 0.0, 0.0], 0.01).unwrap_or_else(|e| unreachable!("{e}"));
        assert!(top.iter().any(|(h, p)| !h && p.len() > 8 && p.iter().all(|q| (q[0].hypot(q[1]) - 2.0).abs() < 0.02)));
    }

    /// Arcs in outlines are exact: a square with a half circle on one side, and a half disc turned into a ball.
    #[test]
    fn outlines_with_arcs() {
        let Ok(k) = kernel() else { return };
        let pi = std::f64::consts::PI;
        let tab = k.prism(&[[0.0, 0.0], [10.0, 0.0], [10.0, 10.0], [0.0, 10.0]], &[0.0, 1.0, 0.0, 0.0], 2.0).unwrap_or_else(|e| unreachable!("{e}"));
        let v = tab.volume().unwrap_or_default();
        assert!((v - (100.0 + pi * 12.5) * 2.0).abs() < 1e-6, "{v}");
        let (_, hi) = tab.bounds().unwrap_or_default();
        assert!((hi[0] - 15.0).abs() < 1e-3, "{hi:?}");
        // Down the axis and round: anticlockwise, bowing out to +r.
        let ball = k.revolve(&[[0.0, 5.0], [0.0, 0.0], [0.0, -5.0]], &[0.0, 0.0, 1.0]).unwrap_or_else(|e| unreachable!("{e}"));
        let v = ball.volume().unwrap_or_default();
        assert!((v - 4.0 / 3.0 * pi * 125.0).abs() < 1e-3, "{v}");
    }
}
