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
    pub fn read_step(&self, path: &Path) -> Result<Solid<'_>, String> { self.solid(self.calls.read_step(path)) }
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
