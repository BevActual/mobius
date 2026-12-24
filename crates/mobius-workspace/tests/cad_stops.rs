//! A part with a step the exact kernel crashes on is still built, without that step. The kernel is mobius-occt's
//! stand-in, which crashes on a rounding of 13 mm; where only this crate was built it is not there, and nothing runs.
#![allow(clippy::unwrap_used)]

use std::path::PathBuf;
use std::process::Command;

const PART: &str = r#"{"shapes":[{"id":"a","kind":"box","size":[2,3,4]},{"id":"r","kind":"fillet","r":13},{"id":"b","kind":"box","size":[1,1,1]}]}"#;

const MACHINE: &str = r#"{"components":[{"id":"c1"},{"id":"c2"}],"shapes":[{"id":"a","kind":"box","size":[2,2,2],"in":"c1"},{"id":"b","kind":"box","size":[1,1,1],"in":"c2"},{"id":"r","kind":"fillet","r":13,"in":"c2"}]}"#;

/// The other tests pass over what needs the kernel where there is none; where one is named, it must be there.
#[test]
fn the_kernel_that_was_named_answers() {
    if std::env::var_os("MOBIUS_OCCT").is_some() { assert_eq!(mobius_occt::kernel().err(), None) }
}

#[test]
fn the_step_it_stops_on_is_left_out_and_the_rest_is_built() {
    if std::env::var_os("MOBIUS_CAD_STOPS").is_some() {
        let (body, problems) = mobius_workspace::cad::exact_part(mobius_occt::kernel().unwrap(), PART, &|_| None).unwrap();
        assert_eq!(body.volume(), Ok(25.0));
        assert_eq!(problems.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(), ["r"]);
        assert!(problems[0].1.contains("stopped working"), "{problems:?}");
        // In an assembly, the components made before the crash are made again.
        let (both, problems) = mobius_workspace::cad::exact_part(mobius_occt::kernel().unwrap(), MACHINE, &|_| None).unwrap();
        assert_eq!(both.volume(), Ok(9.0));
        assert_eq!(problems.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(), ["r"]);
        return;
    }
    // The kernel is found by the environment, which is this process's alone: so once more, in one of its own.
    let me = std::env::current_exe().unwrap();
    // Under `deps` or `build`, whichever this Cargo uses; the programs are beside that folder.
    let built: PathBuf = me.ancestors().skip(1).find(|dir| dir.file_name().is_some_and(|n| n == "deps" || n == "build")).unwrap().parent().unwrap().into();
    let program = built.join(format!("mobius-cad{}", std::env::consts::EXE_SUFFIX));
    let library = built.join("examples").join(format!("{}stand_in_kernel{}", std::env::consts::DLL_PREFIX, std::env::consts::DLL_SUFFIX));
    if !program.is_file() || !library.is_file() { return }
    let ran = Command::new(me).env("MOBIUS_CAD_STOPS", "1").env("MOBIUS_CAD_PROGRAM", program).env("MOBIUS_OCCT", library).output().unwrap();
    assert!(ran.status.success(), "{}", String::from_utf8_lossy(&ran.stdout));
}
