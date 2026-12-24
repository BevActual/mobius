//! Stands in for the shim library in tests/crash.rs and mobius-workspace's tests/cad_stops.rs: its calls, without Open CASCADE. A solid is only its volume, and
//! a ball or a rounding of radius 13 ends the program, as a fault inside the real kernel would.
#![allow(unsafe_code)]

use std::ffi::{c_char, c_double, c_int, c_void};

type S = *mut c_void;

fn solid(volume: f64) -> S { Box::into_raw(Box::new(volume)).cast() }

macro_rules! calls {
    ($($name:ident($($arg:ident: $kind:ty),*) -> $out:ty = $body:expr;)*) => {
        $(
            // SAFETY: the only library of this name in the process that opens it.
            #[unsafe(no_mangle)]
            extern "C" fn $name($($arg: $kind),*) -> $out { $(let _ = &$arg;)* $body }
        )*
    };
}

calls! {
    occt_abi() -> c_int = 2;
    occt_error() -> *const c_char = c"the stand-in cannot do that".as_ptr();
    occt_box(w: c_double, d: c_double, h: c_double) -> S = {
        // Wide boxes take a while, for the test of two at once.
        if w >= 1000.0 { std::thread::sleep(std::time::Duration::from_millis(400)) }
        solid(w * d * h)
    };
    occt_cylinder(r: c_double, r2: c_double, h: c_double) -> S = std::ptr::null_mut();
    occt_sphere(r: c_double) -> S = if r == 13.0 { std::process::abort() } else { solid(r) };
    occt_torus(r: c_double, t: c_double) -> S = std::ptr::null_mut();
    occt_prism(xy: *const c_double, b: *const c_double, n: c_int, h: c_double) -> S = std::ptr::null_mut();
    occt_revolve(xy: *const c_double, b: *const c_double, n: c_int) -> S = std::ptr::null_mut();
    // SAFETY: a solid this library made and still holds.
    occt_transformed(s: S, m: *const c_double) -> S = solid(unsafe { *s.cast::<f64>() });
    // SAFETY: both are solids this library made and still holds.
    occt_boolean(a: S, b: S, op: c_int) -> S = solid(unsafe { *a.cast::<f64>() + *b.cast::<f64>() });
    occt_fillet(s: S, r: c_double, e: *const c_int, n: c_int) -> S = if r == 13.0 { std::process::abort() } else { std::ptr::null_mut() };
    occt_shell(s: S, t: c_double, e: *const c_int, n: c_int) -> S = std::ptr::null_mut();
    occt_chamfer(s: S, d: c_double, e: *const c_int, n: c_int) -> S = std::ptr::null_mut();
    occt_edges(s: S, out: *mut c_double, max: c_int) -> c_int = -1;
    occt_faces(s: S, out: *mut c_double, max: c_int) -> c_int = -1;
    // SAFETY: a solid this library made and still holds.
    occt_volume(s: S) -> c_double = unsafe { *s.cast::<f64>() };
    occt_valid(s: S) -> c_int = 1;
    occt_counts(s: S, f: *mut c_int, e: *mut c_int) -> c_int = -1;
    occt_bounds(s: S, out: *mut c_double) -> c_int = {
        // SAFETY: the caller has room for six numbers.
        unsafe { std::slice::from_raw_parts_mut(out, 6) }.copy_from_slice(&[0.0, 0.0, 0.0, 1.0, 1.0, 1.0]);
        0
    };
    // SAFETY: as many solids this library made and still holds as the count says.
    occt_together(all: *const S, names: *const *const c_char, n: c_int) -> S = solid(unsafe { std::slice::from_raw_parts(all, n as usize) }.iter().map(|s| unsafe { *s.cast::<f64>() }).sum());
    occt_solids(s: S) -> c_int = 1;
    occt_solid(s: S, i: c_int) -> S = std::ptr::null_mut();
    occt_solid_name(s: S, i: c_int) -> *const c_char = c"".as_ptr();
    occt_write_step(s: S, path: *const c_char) -> c_int = -1;
    occt_read_step(path: *const c_char) -> S = std::ptr::null_mut();
    occt_mesh_of(s: S, t: c_double, out: *mut c_void) -> c_int = -1;
    occt_free_mesh(m: *mut c_void) -> () = ();
    occt_drawing(s: S, l: *const c_double, r: *const c_double, t: c_double, out: *mut c_void) -> c_int = -1;
    occt_free_lines(l: *mut c_void) -> () = ();
    // SAFETY: a solid this library made, given back once.
    occt_free(s: S) -> () = drop(unsafe { Box::from_raw(s.cast::<f64>()) });
}
