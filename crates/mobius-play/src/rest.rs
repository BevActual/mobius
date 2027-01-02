//! A game whose window is minimized or wholly covered stands still and silent, and leaves the computer alone until it is seen again.
//! In a web page the page itself does the same.
use crate::live::Resting;
use bevy::prelude::*;
use bevy::window::{WindowOccluded, WindowResized};
use bevy::winit::{UpdateMode, WinitSettings};
use std::time::Duration;

/// Coming back wakes the window by itself; this is only for a system that says nothing of it.
const LOOKS_AGAIN: Duration = Duration::from_secs(5);

pub fn plugin(app: &mut App) { app.init_resource::<Resting>().add_systems(First, rest); }

fn rest(mut sizes: MessageReader<WindowResized>, mut covered: MessageReader<WindowOccluded>, mut pace: ResMut<WinitSettings>, mut resting: ResMut<Resting>, mut is: Local<(bool, bool)>) {
    let was = *is;
    // Windows tells of a minimized window as one of no size.
    if let Some(now) = sizes.read().last() { is.0 = now.width < 1.0 || now.height < 1.0 }
    if let Some(now) = covered.read().last() { is.1 = now.occluded }
    if *is == was { return }
    resting.0 = is.0 || is.1;
    *pace = if resting.0 { let slow = UpdateMode::reactive_low_power(LOOKS_AGAIN); WinitSettings { focused_mode: slow, unfocused_mode: slow } } else { WinitSettings::game() };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_out_of_sight_rests() {
        let mut app = App::new();
        app.add_message::<WindowResized>().add_message::<WindowOccluded>().insert_resource(WinitSettings::game()).add_plugins(plugin);
        let window = app.world_mut().spawn_empty().id();
        let goes_on = |app: &mut App| { app.update(); let on = app.world().resource::<WinitSettings>().focused_mode == UpdateMode::Continuous; assert_eq!(on, !app.world().resource::<Resting>().0, "silent just while it rests"); on };
        assert!(goes_on(&mut app));
        app.world_mut().write_message(WindowResized { window, width: 0.0, height: 0.0 });
        assert!(!goes_on(&mut app));
        assert!(!goes_on(&mut app), "it rests until it is back");
        app.world_mut().write_message(WindowResized { window, width: 1280.0, height: 800.0 });
        assert!(goes_on(&mut app));
        app.world_mut().write_message(WindowOccluded { window, occluded: true });
        assert!(!goes_on(&mut app));
        app.world_mut().write_message(WindowOccluded { window, occluded: false });
        assert!(goes_on(&mut app));
    }
}
