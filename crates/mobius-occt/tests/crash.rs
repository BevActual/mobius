//! The CAD engine in its own program: what a crash in it costs, and what it does not. The kernel is a stand-in
//! (examples/stand_in_kernel.rs) that crashes when asked for a ball of radius 13.
#![allow(clippy::unwrap_used)]

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use mobius_occt::{Kernel, STOPPED};

const PROGRAM: &str = env!("CARGO_BIN_EXE_mobius-cad");

fn stand_in() -> PathBuf {
    Path::new(PROGRAM).with_file_name("examples").join(format!("{}stand_in_kernel{}", std::env::consts::DLL_PREFIX, std::env::consts::DLL_SUFFIX))
}
fn kernel() -> Kernel { Kernel::new(PROGRAM.into(), stand_in()) }

#[test]
fn a_crash_costs_one_build_and_the_next_one_works() {
    let k = kernel();
    let before = k.cuboid(2.0, 3.0, 4.0).unwrap();
    assert_eq!(before.volume(), Ok(24.0));
    assert_eq!(k.sphere(13.0).err().as_deref(), Some(STOPPED));
    // What it held is gone, and says so rather than standing for something else.
    assert_eq!(before.volume().err().as_deref(), Some(STOPPED));
    assert!(!before.valid());
    let after = k.cuboid(1.0, 1.0, 5.0).unwrap();
    assert_eq!(after.volume(), Ok(5.0));
    assert_eq!(after.join(&before).err().as_deref(), Some(STOPPED));
    drop(before);
    assert_eq!(after.join(&after).unwrap().volume(), Ok(10.0));
}

#[test]
fn a_refusal_is_passed_on_and_the_engine_goes_on() {
    let k = kernel();
    let solid = k.cuboid(1.0, 1.0, 1.0).unwrap();
    assert_eq!(solid.fillet(9.0, &[]).err().as_deref(), Some("the stand-in cannot do that"));
    assert_eq!(k.prism(&[[0.0, 0.0], [1.0, 0.0]], &[1.0], 1.0).err().as_deref(), Some("the outline's arcs do not match its points"));
    assert_eq!(solid.volume(), Ok(1.0));
}

#[test]
fn two_parts_are_built_at_the_same_time_and_a_crash_reaches_both() {
    let k = kernel();
    k.sphere(1.0).unwrap();
    let start = Instant::now();
    std::thread::scope(|s| {
        for _ in 0..4 { s.spawn(|| assert_eq!(k.cuboid(1000.0, 1.0, 1.0).unwrap().volume(), Ok(1000.0))); }
    });
    assert!(start.elapsed() < Duration::from_millis(1200), "four builds of 400 ms took {:?}", start.elapsed());
    std::thread::scope(|s| {
        let slow = s.spawn(|| k.cuboid(1000.0, 1.0, 1.0).err());
        std::thread::sleep(Duration::from_millis(100));
        assert!(k.sphere(13.0).is_err());
        assert_eq!(slow.join().unwrap().as_deref(), Some(STOPPED));
    });
}

#[test]
fn an_engine_that_cannot_start_says_why() {
    let gone = Kernel::new("/nowhere/mobius-cad".into(), stand_in());
    assert!(gone.sphere(1.0).err().unwrap().contains("could not be started"));
    let no_library = Kernel::new(PROGRAM.into(), "/nowhere/kernel.so".into());
    assert!(no_library.sphere(1.0).err().unwrap().contains("/nowhere/kernel.so"));
}
