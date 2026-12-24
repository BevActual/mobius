//! One save at a time, from the look at whether a file changed since it was read to the new file in its place. Syncing
//! puts files in place under the same turn, so a change from another computer never lands between the two, where one
//! would write over the other unseen.

use std::cell::RefCell;
use std::sync::{Mutex, MutexGuard};

static TURN: Mutex<()> = Mutex::new(());
thread_local! {
    /// How many turns this thread has taken inside each other, and the one that counts.
    static HELD: RefCell<(usize, Option<MutexGuard<'static, ()>>)> = const { RefCell::new((0, None)) };
}

/// Held for as long as a save takes. A save that calls another in the same thread shares its turn.
pub struct Turn(std::marker::PhantomData<*const ()>);

pub fn turn() -> Turn {
    HELD.with_borrow_mut(|(n, guard)| {
        if *n == 0 {
            *guard = Some(TURN.lock().unwrap_or_else(|e| e.into_inner()));
        }
        *n += 1;
    });
    Turn(std::marker::PhantomData)
}

impl Drop for Turn {
    fn drop(&mut self) {
        HELD.with_borrow_mut(|(n, guard)| {
            *n -= 1;
            if *n == 0 {
                *guard = None;
            }
        });
    }
}
