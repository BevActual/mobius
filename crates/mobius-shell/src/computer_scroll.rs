//! How far a scroll by lines goes, worked out from one step: plain logic, kept apart so it can be tested anywhere (the
//! Scroll pattern calls are Windows' own, in computer_act.rs).

/// Where `lines` steps take a scroll that one step took from `before` to `after_one` (percentages, 0 to 100): the
/// first step's distance times the steps, kept within the ends. `None` when the step did not move (at the end
/// already, or nothing to read).
pub fn target(before: f64, after_one: f64, lines: u32) -> Option<f64> {
    if !(0.0..=100.0).contains(&before) || !(0.0..=100.0).contains(&after_one) {
        return None;
    }
    let step = after_one - before;
    if step.abs() < 1e-6 {
        return None;
    }
    Some((before + step * f64::from(lines.max(1))).clamp(0.0, 100.0))
}

/// The settled place after a step: the newest of the places read, once it has stayed the same for `still` reads in a
/// row (a smooth scroll glides on for a while after its first move).
pub fn settled(reads: &[f64], still: usize) -> Option<f64> {
    let last = *reads.last()?;
    (reads.len() >= still && reads[reads.len() - still..].iter().all(|r| (r - last).abs() < 1e-6)).then_some(last)
}

/// How many wheel notches go about as far as `lines` lines scrolled by a control itself: a notch is about 2.5 of
/// those lines (100 px against 40 on the PC). At least one, at most 20.
pub fn notches(lines: i32) -> u32 {
    ((lines.unsigned_abs() * 2 + 2) / 5).clamp(1, 20)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fifty_lines_go_fifty_times_the_first_step_and_stop_at_the_end() {
        assert_eq!(target(10.0, 12.0, 50), Some(100.0));
        assert_eq!(target(10.0, 12.0, 5), Some(20.0));
        assert_eq!(target(50.0, 47.0, 10), Some(20.0));
        assert_eq!(target(3.0, 1.0, 10), Some(0.0));
        assert_eq!(target(100.0, 100.0, 5), None, "already at the end");
        assert_eq!(target(-1.0, 4.0, 5), None, "nothing to read");
    }

    #[test]
    fn a_glide_has_settled_once_it_stays_put() {
        assert_eq!(settled(&[1.0, 2.0, 3.0, 3.0, 3.0], 3), Some(3.0));
        assert_eq!(settled(&[1.0, 2.0, 3.0, 3.0], 3), None);
        assert_eq!(settled(&[], 3), None);
    }

    #[test]
    fn a_notch_goes_about_two_and_a_half_lines() {
        assert_eq!(super::notches(1), 1);
        assert_eq!(super::notches(-3), 1);
        assert_eq!(super::notches(10), 4);
        assert_eq!(super::notches(50), 20);
    }
}
