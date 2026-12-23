//! Temporary: finds the moment the process's heap is spoiled.
use std::sync::Mutex;
use std::time::Instant;

#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetProcessHeap() -> *mut core::ffi::c_void;
    fn HeapValidate(heap: *mut core::ffi::c_void, flags: u32, memory: *const core::ffi::c_void) -> i32;
}

static MARKS: Mutex<Vec<(Instant, String)>> = Mutex::new(Vec::new());

fn on() -> bool {
    std::env::var_os("MOBIUS_HEAP_WATCH").is_some()
}

fn check(by: &str) {
    // SAFETY: only reads the heap, which is this process's own.
    if unsafe { HeapValidate(GetProcessHeap(), 0, std::ptr::null()) } != 0 {
        return;
    }
    let marks = MARKS.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    eprintln!("HEAP SPOILED, seen by {by}; the last steps:");
    for (at, what) in marks.iter().rev().take(60).rev() {
        eprintln!("HEAP   {:>6} ms ago {what}", at.elapsed().as_millis());
    }
    std::process::abort();
}

/// Notes a step and checks the heap at it.
pub fn mark(what: &str) {
    if !on() {
        return;
    }
    check(&format!("before {what}"));
    MARKS.lock().unwrap_or_else(std::sync::PoisonError::into_inner).push((Instant::now(), format!("{:?} {what}", std::thread::current().id())));
}

pub fn start() {
    if !on() {
        return;
    }
    mark("start");
    std::thread::spawn(|| {
        let mut rounds = 0u64;
        let begun = Instant::now();
        loop {
            check("the watcher");
            rounds += 1;
            if rounds == 1000 || rounds == 20000 {
                eprintln!("HEAP {rounds} checks in {} ms", begun.elapsed().as_millis());
            }
            std::thread::sleep(std::time::Duration::from_millis(1));
        }
    });
}
