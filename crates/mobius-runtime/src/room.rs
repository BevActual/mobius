//! Room on the graphics card: whether a model still runs as well as this computer can run it, and whether another
//! program has come to need the memory. Plain sums, so they can be tested without a graphics card.

use crate::fit::{Assessment, Hardware, assess};

const MIB: u64 = 1024 * 1024;
/// Less than this free and whatever draws on the card (a game, a video) starts to struggle.
const TIGHT: u64 = 1024 * MIB;
/// A change in free memory smaller than this is a window opened or closed, not a program that needs the card.
const NOTICEABLE: u64 = 384 * MIB;
/// How much of a graphics card is usually free for a model: the desktop and open windows hold the rest.
const USUALLY_FREE: f64 = 0.8;

/// How a model of this size runs on this computer on an ordinary day.
#[must_use]
pub fn usual(weights: u64, hardware: &Hardware) -> Assessment {
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss, clippy::cast_precision_loss)]
    let share = |total: u64| (total as f64 * USUALLY_FREE) as u64;
    assess(weights, &Hardware { vram_free: share(hardware.vram_total), ram_free: share(hardware.ram_total), ..hardware.clone() })
}

/// Whether a model of this size would run now about as well as it usually does here.
#[must_use]
pub fn as_usual(weights: u64, hardware: &Hardware) -> bool {
    let (now, usual) = (assess(weights, hardware), usual(weights, hardware));
    now.fit.rank() <= usual.fit.rank() && now.gpu_fraction + 0.05 >= usual.gpu_fraction
}

/// Whether another program has come to need the card: `settled` was free once Mobius's models had loaded, `free` is
/// now. A model that filled the card by itself is no reason: something else must have taken memory since.
#[must_use]
pub fn wanted_by_another(settled: u64, free: u64) -> bool {
    free < TIGHT && settled.saturating_sub(free) >= NOTICEABLE
}

#[cfg(test)]
mod tests {
    use super::*;

    const GIB: u64 = 1024 * MIB;

    fn card(total: u64, free: u64) -> Hardware {
        Hardware { gpu_name: Some("Test".into()), vram_total: total * GIB, vram_free: free * GIB, ram_total: 32 * GIB, ram_free: 20 * GIB }
    }

    #[test]
    fn a_model_that_fits_the_card_waits_for_the_card_and_one_that_never_did_does_not() {
        // 5.5 GB on a 12 GB card: all of it on the card, unless something else holds the memory.
        let weights = 5 * GIB + GIB / 2;
        assert!(as_usual(weights, &card(12, 11)));
        assert!(!as_usual(weights, &card(12, 3)), "a game is open");
        // 14 GB is shared with ordinary memory on a good day too.
        assert!(as_usual(14 * GIB, &card(12, 10)));
        assert!(!as_usual(14 * GIB, &card(12, 2)));
    }

    #[test]
    fn a_computer_with_no_known_card_goes_by_its_ordinary_memory() {
        let none = Hardware { gpu_name: None, vram_total: 0, vram_free: 0, ram_total: 32 * GIB, ram_free: 20 * GIB };
        assert!(as_usual(5 * GIB, &none));
        assert!(!as_usual(5 * GIB, &Hardware { ram_free: 2 * GIB, ..none }));
    }

    #[test]
    fn another_program_is_noticed_only_when_the_card_is_nearly_full_and_it_took_the_memory() {
        assert!(wanted_by_another(4 * GIB, 300 * MIB));
        assert!(!wanted_by_another(8 * GIB, 3 * GIB), "there is room for both");
        assert!(!wanted_by_another(600 * MIB, 500 * MIB), "the model itself filled the card");
        assert!(!wanted_by_another(300 * MIB, 4 * GIB));
    }
}
