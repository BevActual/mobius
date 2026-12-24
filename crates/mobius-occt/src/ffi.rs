//! The shim's C calls (shim/mobius_occt.h), opened from its library. The only unsafe code in this crate: each call is
//! made with handles this crate made and still holds, and lengths that match the slices passed.
#![allow(unsafe_code)]

use std::ffi::{CStr, CString, c_char, c_double, c_int, c_uint, c_void};
use std::path::Path;

/// The shim's version of these calls; it must match `MOBIUS_OCCT_ABI`.
pub const ABI: c_int = 2;

#[repr(C)]
pub struct RawMesh {
    pub positions: *mut f32,
    pub indices: *mut c_uint,
    pub faces: *mut c_uint,
    pub corners: c_uint,
    pub triangles: c_uint,
}

#[repr(C)]
pub struct RawLines {
    pub xy: *mut c_double,
    pub starts: *mut c_uint,
    pub hidden: *mut u8,
    pub lines: c_uint,
    pub points: c_uint,
}

type S = *mut c_void;

pub struct Calls {
    _lib: libloading::Library,
    error: unsafe extern "C" fn() -> *const c_char,
    pub(crate) boxed: unsafe extern "C" fn(c_double, c_double, c_double) -> S,
    pub(crate) cylinder: unsafe extern "C" fn(c_double, c_double, c_double) -> S,
    pub(crate) sphere: unsafe extern "C" fn(c_double) -> S,
    pub(crate) torus: unsafe extern "C" fn(c_double, c_double) -> S,
    prism: unsafe extern "C" fn(*const c_double, *const c_double, c_int, c_double) -> S,
    revolve: unsafe extern "C" fn(*const c_double, *const c_double, c_int) -> S,
    transformed: unsafe extern "C" fn(S, *const c_double) -> S,
    boolean: unsafe extern "C" fn(S, S, c_int) -> S,
    fillet: unsafe extern "C" fn(S, c_double, *const c_int, c_int) -> S,
    shell: unsafe extern "C" fn(S, c_double, *const c_int, c_int) -> S,
    chamfer: unsafe extern "C" fn(S, c_double, *const c_int, c_int) -> S,
    edges: unsafe extern "C" fn(S, *mut c_double, c_int) -> c_int,
    faces: unsafe extern "C" fn(S, *mut c_double, c_int) -> c_int,
    volume: unsafe extern "C" fn(S) -> c_double,
    valid: unsafe extern "C" fn(S) -> c_int,
    counts: unsafe extern "C" fn(S, *mut c_int, *mut c_int) -> c_int,
    bounds: unsafe extern "C" fn(S, *mut c_double) -> c_int,
    together: unsafe extern "C" fn(*const S, *const *const c_char, c_int) -> S,
    solids: unsafe extern "C" fn(S) -> c_int,
    solid: unsafe extern "C" fn(S, c_int) -> S,
    solid_name: unsafe extern "C" fn(S, c_int) -> *const c_char,
    write_step: unsafe extern "C" fn(S, *const c_char) -> c_int,
    read_step: unsafe extern "C" fn(*const c_char) -> S,
    mesh_of: unsafe extern "C" fn(S, c_double, *mut RawMesh) -> c_int,
    free_mesh: unsafe extern "C" fn(*mut RawMesh),
    drawing: unsafe extern "C" fn(S, *const c_double, *const c_double, c_double, *mut RawLines) -> c_int,
    free_lines: unsafe extern "C" fn(*mut RawLines),
    free: unsafe extern "C" fn(S),
}

/// A handle the shim made; freed when dropped.
pub struct Handle<'k> { calls: &'k Calls, ptr: S }

// SAFETY: a shape is counted with atomic counts and may be used from any thread, one at a time; the engine's workers use
// one only for the request that names it, and Mobius waits for each answer before it asks about that solid again.
unsafe impl Send for Handle<'_> {}
// SAFETY: as above.
unsafe impl Sync for Handle<'_> {}

impl Drop for Handle<'_> {
    fn drop(&mut self) {
        // SAFETY: the pointer came from the shim and is freed once, here.
        unsafe { (self.calls.free)(self.ptr) }
    }
}

fn path_c(path: &Path) -> Result<CString, String> {
    CString::new(path.to_string_lossy().as_bytes()).map_err(|_| "the path has a nul in it".to_owned())
}

impl Calls {
    pub fn open(path: &Path) -> Result<Calls, String> {
        // SAFETY: opening a library runs its initialisers; the shim's are OCCT's own, run once.
        let lib = unsafe { open_library(path) }.map_err(|e| format!("{}: {e}", path.display()))?;
        macro_rules! get {
            ($name:literal) => {
                // SAFETY: the type is the one shim/mobius_occt.h declares for this name.
                *unsafe { lib.get(concat!($name, "\0").as_bytes()) }.map_err(|e| format!("the CAD kernel has no {}: {e}", $name))?
            };
        }
        let abi: unsafe extern "C" fn() -> c_int = get!("occt_abi");
        // SAFETY: takes nothing, returns a number.
        let got = unsafe { abi() };
        if got != ABI { return Err(format!("the CAD kernel is version {got}, and this Mobius needs version {ABI}")) }
        Ok(Calls {
            error: get!("occt_error"), boxed: get!("occt_box"), cylinder: get!("occt_cylinder"), sphere: get!("occt_sphere"),
            torus: get!("occt_torus"), prism: get!("occt_prism"), revolve: get!("occt_revolve"), transformed: get!("occt_transformed"),
            boolean: get!("occt_boolean"), fillet: get!("occt_fillet"), shell: get!("occt_shell"), chamfer: get!("occt_chamfer"), edges: get!("occt_edges"), faces: get!("occt_faces"), volume: get!("occt_volume"),
            valid: get!("occt_valid"), counts: get!("occt_counts"), bounds: get!("occt_bounds"), together: get!("occt_together"),
            solids: get!("occt_solids"), solid: get!("occt_solid"), solid_name: get!("occt_solid_name"), write_step: get!("occt_write_step"),
            read_step: get!("occt_read_step"), mesh_of: get!("occt_mesh_of"), free_mesh: get!("occt_free_mesh"), drawing: get!("occt_drawing"), free_lines: get!("occt_free_lines"), free: get!("occt_free"),
            _lib: lib,
        })
    }

    /// Why the last call on this thread failed.
    pub fn error(&self) -> String {
        // SAFETY: the shim returns a nul-ended string it keeps for this thread until its next call.
        let p = unsafe { (self.error)() };
        if p.is_null() { return "the CAD kernel failed".into() }
        // SAFETY: as above.
        let s = unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned();
        if s.is_empty() { "the CAD kernel failed".into() } else { s }
    }

    fn made(&self, ptr: S) -> Result<Handle<'_>, String> {
        if ptr.is_null() { Err(self.error()) } else { Ok(Handle { calls: self, ptr }) }
    }

    pub fn call3(&self, f: unsafe extern "C" fn(c_double, c_double, c_double) -> S, a: f64, b: f64, c: f64) -> Result<Handle<'_>, String> {
        // SAFETY: plain numbers in, a handle or null out.
        self.made(unsafe { f(a, b, c) })
    }
    pub fn sphere(&self, r: f64) -> Result<Handle<'_>, String> {
        // SAFETY: as call3.
        self.made(unsafe { (self.sphere)(r) })
    }
    pub fn torus(&self, r: f64, tube: f64) -> Result<Handle<'_>, String> {
        // SAFETY: as call3.
        self.made(unsafe { (self.torus)(r, tube) })
    }
    /// `bulges` is empty (all straight) or holds one a point.
    pub fn prism(&self, xy: &[f64], bulges: &[f64], h: f64) -> Result<Handle<'_>, String> {
        let n = xy.len() / 2;
        if !bulges.is_empty() && bulges.len() != n { return Err("the outline's arcs do not match its points".into()) }
        let b = if bulges.is_empty() { std::ptr::null() } else { bulges.as_ptr() };
        // SAFETY: the slice holds n pairs, as the count says; bulges is null or holds n numbers.
        self.made(unsafe { (self.prism)(xy.as_ptr(), b, n as c_int, h) })
    }
    pub fn revolve(&self, rz: &[f64], bulges: &[f64]) -> Result<Handle<'_>, String> {
        let n = rz.len() / 2;
        if !bulges.is_empty() && bulges.len() != n { return Err("the outline's arcs do not match its points".into()) }
        let b = if bulges.is_empty() { std::ptr::null() } else { bulges.as_ptr() };
        // SAFETY: as prism.
        self.made(unsafe { (self.revolve)(rz.as_ptr(), b, n as c_int) })
    }
    pub fn transformed(&self, s: &Handle<'_>, m: &[f64; 12]) -> Result<Handle<'_>, String> {
        // SAFETY: a live handle and twelve numbers.
        self.made(unsafe { (self.transformed)(s.ptr, m.as_ptr()) })
    }
    pub fn boolean(&self, a: &Handle<'_>, b: &Handle<'_>, op: i32) -> Result<Handle<'_>, String> {
        // SAFETY: two live handles.
        self.made(unsafe { (self.boolean)(a.ptr, b.ptr, op) })
    }
    pub fn fillet(&self, s: &Handle<'_>, r: f64, edges: &[i32]) -> Result<Handle<'_>, String> {
        // SAFETY: a live handle and a slice with its length.
        self.made(unsafe { (self.fillet)(s.ptr, r, edges.as_ptr(), edges.len() as c_int) })
    }
    pub fn shell(&self, s: &Handle<'_>, thickness: f64, faces: &[i32]) -> Result<Handle<'_>, String> {
        // SAFETY: as fillet.
        self.made(unsafe { (self.shell)(s.ptr, thickness, faces.as_ptr(), faces.len() as c_int) })
    }
    pub fn chamfer(&self, s: &Handle<'_>, d: f64, edges: &[i32]) -> Result<Handle<'_>, String> {
        // SAFETY: as fillet.
        self.made(unsafe { (self.chamfer)(s.ptr, d, edges.as_ptr(), edges.len() as c_int) })
    }
    /// Seven numbers an edge (or face), as the shim describes them.
    pub fn described(&self, s: &Handle<'_>, faces: bool) -> Result<Vec<[f64; 7]>, String> {
        let call = if faces { self.faces } else { self.edges };
        // SAFETY: a live handle; with room for none it only counts.
        let n = unsafe { call(s.ptr, std::ptr::null_mut(), 0) };
        if n < 0 { return Err(self.error()) }
        let mut out = vec![0.0f64; n as usize * 7];
        // SAFETY: out has room for n entries of seven, as max says.
        let got = unsafe { call(s.ptr, out.as_mut_ptr(), n) };
        if got < 0 { return Err(self.error()) }
        Ok(out.chunks_exact(7).map(|c| [c[0], c[1], c[2], c[3], c[4], c[5], c[6]]).collect())
    }
    pub fn volume(&self, s: &Handle<'_>) -> Result<f64, String> {
        // SAFETY: a live handle.
        let v = unsafe { (self.volume)(s.ptr) };
        if v < 0.0 { Err(self.error()) } else { Ok(v) }
    }
    pub fn valid(&self, s: &Handle<'_>) -> bool {
        // SAFETY: a live handle.
        unsafe { (self.valid)(s.ptr) == 1 }
    }
    pub fn counts(&self, s: &Handle<'_>) -> Result<(usize, usize), String> {
        let (mut f, mut e) = (0, 0);
        // SAFETY: a live handle and two numbers to write.
        if unsafe { (self.counts)(s.ptr, &mut f, &mut e) } < 0 { return Err(self.error()) }
        Ok((f.max(0) as usize, e.max(0) as usize))
    }
    pub fn bounds(&self, s: &Handle<'_>) -> Result<([f64; 3], [f64; 3]), String> {
        let mut b = [0.0f64; 6];
        // SAFETY: a live handle and room for six numbers.
        if unsafe { (self.bounds)(s.ptr, b.as_mut_ptr()) } < 0 { return Err(self.error()) }
        Ok(([b[0], b[1], b[2]], [b[3], b[4], b[5]]))
    }
    /// Solids kept side by side, not joined, with a name each.
    pub fn together(&self, all: &[(&Handle<'_>, &str)]) -> Result<Handle<'_>, String> {
        let shapes: Vec<S> = all.iter().map(|(h, _)| h.ptr).collect();
        let names: Vec<CString> = all.iter().map(|(_, n)| CString::new(n.replace('\0', "")).unwrap_or_default()).collect();
        let pointers: Vec<*const c_char> = names.iter().map(|n| n.as_ptr()).collect();
        // SAFETY: live handles and nul-ended names, as many of each as the count says, all kept until the call returns.
        self.made(unsafe { (self.together)(shapes.as_ptr(), pointers.as_ptr(), all.len() as c_int) })
    }
    pub fn solids(&self, s: &Handle<'_>) -> Result<usize, String> {
        // SAFETY: a live handle.
        let n = unsafe { (self.solids)(s.ptr) };
        if n < 0 { Err(self.error()) } else { Ok(n as usize) }
    }
    /// One solid of a shape, and its name.
    pub fn solid(&self, s: &Handle<'_>, i: usize) -> Result<(Handle<'_>, String), String> {
        // SAFETY: a live handle and a number the shim checks.
        let one = self.made(unsafe { (self.solid)(s.ptr, i as c_int) })?;
        // SAFETY: as above; the name is the shape's own, copied while it is held.
        let p = unsafe { (self.solid_name)(s.ptr, i as c_int) };
        // SAFETY: the shim answers with a nul-ended string.
        let name = if p.is_null() { String::new() } else { unsafe { CStr::from_ptr(p) }.to_string_lossy().into_owned() };
        Ok((one, name))
    }
    pub fn write_step(&self, s: &Handle<'_>, path: &Path) -> Result<(), String> {
        let p = path_c(path)?;
        // SAFETY: a live handle and a nul-ended path.
        if unsafe { (self.write_step)(s.ptr, p.as_ptr()) } < 0 { Err(self.error()) } else { Ok(()) }
    }
    pub fn read_step(&self, path: &Path) -> Result<Handle<'_>, String> {
        let p = path_c(path)?;
        // SAFETY: a nul-ended path.
        self.made(unsafe { (self.read_step)(p.as_ptr()) })
    }
    /// Corners (x y z), triangles and the face of each triangle.
    pub fn mesh(&self, s: &Handle<'_>, tolerance: f64) -> Result<(Vec<f32>, Vec<u32>, Vec<u32>), String> {
        let mut m = RawMesh { positions: std::ptr::null_mut(), indices: std::ptr::null_mut(), faces: std::ptr::null_mut(), corners: 0, triangles: 0 };
        // SAFETY: a live handle and a mesh for the shim to fill.
        if unsafe { (self.mesh_of)(s.ptr, tolerance, &mut m) } < 0 { return Err(self.error()) }
        // SAFETY: the shim filled the arrays with these many entries; they are copied, then given back to it.
        let out = unsafe {
            (
                std::slice::from_raw_parts(m.positions, m.corners as usize * 3).to_vec(),
                std::slice::from_raw_parts(m.indices, m.triangles as usize * 3).to_vec(),
                std::slice::from_raw_parts(m.faces, m.triangles as usize).to_vec(),
            )
        };
        // SAFETY: the mesh the shim filled, freed once.
        unsafe { (self.free_mesh)(&mut m) };
        Ok(out)
    }
    /// Lines of the part seen looking along `look`, `right` the drawing's x: (hidden, points x y) each.
    pub fn drawing(&self, s: &Handle<'_>, look: [f64; 3], right: [f64; 3], tolerance: f64) -> Result<Vec<(bool, Vec<[f64; 2]>)>, String> {
        let mut l = RawLines { xy: std::ptr::null_mut(), starts: std::ptr::null_mut(), hidden: std::ptr::null_mut(), lines: 0, points: 0 };
        // SAFETY: a live handle, two arrays of three, and lines for the shim to fill.
        if unsafe { (self.drawing)(s.ptr, look.as_ptr(), right.as_ptr(), tolerance, &mut l) } < 0 { return Err(self.error()) }
        // SAFETY: the shim filled xy with `points` pairs, starts with lines + 1 entries and hidden with `lines`.
        let (xy, starts, hidden) = unsafe {
            (
                std::slice::from_raw_parts(l.xy, l.points as usize * 2).to_vec(),
                std::slice::from_raw_parts(l.starts, l.lines as usize + 1).to_vec(),
                std::slice::from_raw_parts(l.hidden, l.lines as usize).to_vec(),
            )
        };
        // SAFETY: the lines the shim filled, freed once.
        unsafe { (self.free_lines)(&mut l) };
        Ok(hidden.iter().enumerate().map(|(i, &h)| {
            let (a, b) = (starts[i] as usize, starts[i + 1] as usize);
            (h != 0, (a..b).map(|k| [xy[k * 2], xy[k * 2 + 1]]).collect())
        }).collect())
    }
}

#[cfg(windows)]
unsafe fn open_library(path: &Path) -> Result<libloading::Library, libloading::Error> {
    // Look for OCCT's own DLLs in the shim's folder too, not only beside Mobius.
    const LOAD_WITH_ALTERED_SEARCH_PATH: u32 = 0x8;
    // SAFETY: as Calls::open.
    unsafe { libloading::os::windows::Library::load_with_flags(path, LOAD_WITH_ALTERED_SEARCH_PATH) }.map(Into::into)
}

#[cfg(not(windows))]
unsafe fn open_library(path: &Path) -> Result<libloading::Library, libloading::Error> {
    // SAFETY: as Calls::open.
    unsafe { libloading::Library::new(path) }
}
